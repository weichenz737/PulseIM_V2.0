import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import * as vue from 'vue'
import ts from 'typescript'

const code=ts.transpile(fs.readFileSync(new URL('../src/composables/useCallAudioRoute.ts',import.meta.url),'utf8'),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS})
async function settle(){for(let i=0;i<8;i++){await vue.nextTick();await Promise.resolve()}}
function setup(plugin={}){
  const calls=[]
  const voice=vue.reactive({uiState:'idle',isVideo:false,speakerOn:false})
  const group=vue.reactive({state:'idle'})
  const callAudio={setRoute:async options=>{calls.push(['route',options.speaker]);await plugin.setRoute?.(options)},endCall:async()=>{calls.push(['end']);await plugin.endCall?.()}}
  const context={exports:{},window:new EventTarget(),console,require(name){
    if(name==='vue')return vue
    if(name==='vant')return {showToast:message=>calls.push(['error',message])}
    if(name==='@/stores/voiceCall')return {useVoiceCallStore:()=>voice}
    if(name==='@/stores/groupCall')return {useGroupCallStore:()=>group}
    if(name==='@/native/callAudio')return {callAudio}
    if(name==='@/native/platform')return {isAndroid:true}
    throw new Error(name)
  }}
  vm.runInNewContext(code,context)
  const scope=vue.effectScope();scope.run(()=>context.exports.useCallAudioRoute())
  return {calls,voice,group,scope}
}

test('video forces speaker during media setup and connected phases, releases on hangup',async()=>{
  const s=setup();await settle();assert.deepEqual(s.calls,[])
  s.voice.isVideo=true;s.voice.uiState='incoming';await settle();assert.deepEqual(s.calls,[])
  for(const phase of ['connecting','connected']){s.voice.uiState=phase;await settle();assert.deepEqual(s.calls.at(-1),['route',true])}
  s.voice.uiState='idle';await settle();assert.deepEqual(s.calls.at(-1),['end']);s.scope.stop()
})

test('voice uses earpiece and speaker toggle changes the actual native route',async()=>{
  const s=setup();s.voice.uiState='outgoing';await settle();assert.deepEqual(s.calls.at(-1),['route',false])
  s.voice.speakerOn=true;await settle();assert.deepEqual(s.calls.at(-1),['route',true])
  s.voice.speakerOn=false;await settle();assert.deepEqual(s.calls.at(-1),['route',false])
  s.voice.uiState='idle';await settle();assert.deepEqual(s.calls.at(-1),['end']);s.scope.stop()
})

test('late route completion cannot retain communication mode after hangup',async()=>{
  let finish
  const s=setup({setRoute:()=>new Promise(resolve=>{finish=resolve})})
  s.voice.uiState='connecting';await settle();assert.equal(s.calls.length,1)
  s.voice.uiState='idle';await settle();finish();await settle()
  assert.deepEqual(s.calls,[['route',false],['end']]);s.scope.stop()
})

test('group calls share the route owner and dispose releases active routing',async()=>{
  const s=setup();s.group.state='connected';await settle();assert.deepEqual(s.calls.at(-1),['route',true])
  s.scope.stop();await settle();assert.deepEqual(s.calls.at(-1),['end'])
})

test('group ringback follows the media type until the first participant answers', async () => {
  const s = setup()
  Object.assign(s.group, { state: 'connecting', isVideo: false, waitingForAnswer: true })
  await settle()
  assert.deepEqual(s.calls.at(-1), ['route', false])
  s.group.isVideo = true
  await settle()
  assert.deepEqual(s.calls.at(-1), ['route', true])
  s.group.isVideo = false
  s.group.waitingForAnswer = false
  await settle()
  assert.deepEqual(s.calls.at(-1), ['route', true])
  s.scope.stop()
})
