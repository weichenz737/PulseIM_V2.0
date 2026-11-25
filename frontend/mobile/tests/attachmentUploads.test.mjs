import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

function compile(source) { return ts.transpile(source, {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}) }
function setup() {
  const exports = {}, revoked = [], window = new EventTarget()
  vm.runInNewContext(compile(fs.readFileSync(new URL('../src/stores/attachmentUploads.ts', import.meta.url), 'utf8')), {
    exports, window, CustomEvent, URL: {revokeObjectURL: url => revoked.push(url)}, require: () => ({reactive: x => x}),
  })
  const message = {id:'upload_test', clientMsgId:'upload_test', conversationId:'A', fromUserId:'owner', toUserId:'peer-A', content:'local-video', msgType:2, deliveryState:'queued', mine:true}
  exports.attachmentUploads.upload_test = {file:{name:'video.mp4'},kind:'video',ownerId:'owner',message,progress:35,phase:'uploading',previewUrl:'blob:local'}
  return {...exports,window,revoked,message}
}

test('remount restores the same upload and progress after an empty server refresh', () => {
  const s=setup()
  const first=s.mergeAttachmentMessages([], 'owner', 'A')
  s.attachmentUploads.upload_test.progress=78
  const restored=s.mergeAttachmentMessages([], 'owner', 'A')
  assert.equal(first[0], restored[0])
  assert.equal(s.attachmentUploads.upload_test.progress,78)
  assert.equal(s.revoked.length,0)
  assert.equal(s.mergeAttachmentMessages([], 'owner', 'B').length,0)
  assert.equal(s.mergeAttachmentMessages([], 'other-owner', 'A').length,0)
})

test('failed uploads remain retryable and an acknowledgement replaces the placeholder once', () => {
  const s=setup(),task=s.attachmentUploads.upload_test
  task.phase='failed';task.message.deliveryState='failed'
  assert.equal(s.mergeAttachmentMessages([], 'owner','A')[0].deliveryState,'failed')
  const saved={...task.message,id:'server-1',deliveryState:'sent'}
  s.completeAttachmentUpload('upload_test',saved);s.releaseAttachmentUpload('upload_test')
  const restored=s.mergeAttachmentMessages([task.message], 'owner','A')
  assert.equal(restored.length,1);assert.equal(restored[0].id,'server-1')
  assert.equal(s.mergeAttachmentMessages([saved], 'owner','A').length,1)
  assert.deepEqual(s.revoked,['blob:local'])
})

test('outbox completion while the page is absent preserves the delivered message', () => {
  const s=setup()
  s.window.dispatchEvent(new CustomEvent('pulse:message-sent',{detail:{clientMsgId:'upload_test',message:{...s.message,id:'server-2',deliveryState:'sent'}}}))
  assert.equal(s.attachmentUploads.upload_test,undefined)
  assert.equal(s.mergeAttachmentMessages([], 'owner','A')[0].id,'server-2')
})

test('upload finishing after navigation sends to its original conversation and recipient', async () => {
  const s=setup(),requests=[],snapshots=new Map()
  const source=fs.readFileSync(new URL('../src/views/ChatView.vue',import.meta.url),'utf8')
  const fn=source.slice(source.indexOf('async function sendTypedMessage('),source.indexOf('\nfunction imageUrlOf('))
  const exports={}
  vm.runInNewContext(compile(fn+'\nexport {sendTypedMessage}'),{
    exports, uploadStates:s.attachmentUploads, myUserId:{value:'owner'},conversationId:{value:'B'},peerUserId:{value:'peer-B'},
    userStore:{userId:'owner'},chatViewMounted:false,
    sendTextMessage:async payload=>{requests.push(payload);return {...s.message,...payload,id:'server-3',deliveryState:'sent'}},
    outgoingRetention:()=>({}),deliverAttachmentUpload:s.deliverAttachmentUpload,finishUploadMessage:s.releaseAttachmentUpload,
    getCachedChatMessages:cid=>snapshots.get(cid),setCachedChatMessages:(cid,list)=>snapshots.set(cid,list),
    inbox:{notifyLocalMessage:cid=>assert.equal(cid,'A')},msgLabel:()=> '[视频]',
  })
  await exports.sendTypedMessage('uploaded-video',2,'file-1','upload_test')
  assert.equal(requests.length,1);assert.equal(requests[0].conversationId,'A');assert.equal(requests[0].toUserId,'peer-A')
  assert.equal(snapshots.get('A')[0].id,'server-3');assert.equal(snapshots.has('B'),false)
  assert.equal(s.mergeAttachmentMessages([], 'owner','A')[0].id,'server-3')
})

test('deleting or clearing attachments suppresses a late completion and consumes cached previews',()=>{
  const s=setup(),saved={...s.message,id:'server-9',deliveryState:'sent'}
  s.completeAttachmentUpload('upload_test',saved);s.releaseAttachmentUpload('upload_test')
  s.window.dispatchEvent(new CustomEvent('pulse:attachment-invalidate',{detail:{userId:'owner',ids:['server-9']}}))
  assert.equal(s.mergeAttachmentMessages([],'owner','A').length,0)
  assert.equal(s.completeAttachmentUpload('upload_test',saved),false)
  const other=setup()
  other.window.dispatchEvent(new CustomEvent('pulse:attachment-invalidate',{detail:{userId:'owner',conversationId:'A'}}))
  assert.equal(other.completeAttachmentUpload('upload_test',saved),false)
  assert.equal(other.mergeAttachmentMessages([],'owner','A').length,0)
})
test('persisted attachments are consumed from the completion cache after authoritative merge',()=>{
  const s=setup(),saved={...s.message,id:'server-10',deliveryState:'sent'}
  s.completeAttachmentUpload('upload_test',saved);s.releaseAttachmentUpload('upload_test')
  assert.equal(s.mergeAttachmentMessages([saved],'owner','A').length,1)
  assert.equal(s.mergeAttachmentMessages([],'owner','A').length,0)
})

test('the same user ID on another server cannot inherit upload previews or invalidation',()=>{
  const s=setup();s.attachmentUploads.upload_test.identity={server:'one',userId:'owner',generation:0}
  assert.equal(s.mergeAttachmentMessages([],'owner','A','two').length,0)
  s.window.dispatchEvent(new CustomEvent('pulse:attachment-invalidate',{detail:{server:'two',userId:'owner',conversationId:'A'}}))
  assert.ok(s.attachmentUploads.upload_test)
  assert.equal(s.mergeAttachmentMessages([],'owner','A','one').length,1)
})

test('clearing an upload during its delivery suppresses its late acknowledgement',async()=>{
  const s=setup();let finish
  const sending=s.deliverAttachmentUpload('upload_test','owner',{content:'file:one',msgType:2,fileId:'one'},()=>new Promise(resolve=>{finish=resolve}),()=>({}))
  s.window.dispatchEvent(new CustomEvent('pulse:attachment-invalidate',{detail:{userId:'owner',conversationId:'A'}}))
  finish({...s.message,id:'late-id',deliveryState:'sent'})
  assert.equal(await sending,null)
  assert.equal(s.mergeAttachmentMessages([],'owner','A').length,0)
})


test('burn countdown updates cached attachment handoff and a late send completion',()=>{
  const s=setup(),expires=new Date(Date.now()-1000).toISOString()
  s.attachmentUploads.upload_test.identity={server:'one',userId:'owner',generation:0}
  s.window.dispatchEvent(new CustomEvent('pulse:attachment-invalidate',{detail:{server:'one',userId:'owner',ids:['server-burn','upload_test'],persisted:true,retention:{burnAfterRead:true,burnExpiresAt:expires}}}))
  assert.equal(s.completeAttachmentUpload('upload_test',{...s.message,id:'server-burn'}),false)
  assert.equal(s.mergeAttachmentMessages([],'owner','A','one').length,0)
})
test('a burn event cannot change the same attachment identity on another server',()=>{
  const s=setup()
  s.attachmentUploads.upload_test.identity={server:'two',userId:'owner',generation:0}
  s.window.dispatchEvent(new CustomEvent('pulse:attachment-invalidate',{detail:{server:'one',userId:'owner',ids:['server-burn','upload_test'],persisted:true,retention:{burnAfterRead:true,burnExpiresAt:'2020-01-01T00:00:00Z'}}}))
  assert.equal(s.completeAttachmentUpload('upload_test',{...s.message,id:'server-burn'}),true)
  assert.equal(s.mergeAttachmentMessages([],'owner','A','two').length,1)
})
