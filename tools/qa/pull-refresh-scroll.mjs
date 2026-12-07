/** Native vertical-scroll regression across the app's list pages.
 * Run with Node 22 from the repo root after forwarding PORT to the running
 * WebView's webview_devtools_remote_PID socket. Requires a logged-in, unlocked
 * test phone and at least one contact. Short lists get a temporary DOM spacer;
 * the spacer is removed after each check, with no server fixtures created.
 * Usage: node tools/qa/pull-refresh-scroll.mjs PORT SERIAL [before|after]
 */
/** Native gesture regression. Run with Node 22 from the repo root after forwarding
 * PORT to the running app's webview_devtools_remote_PID socket with adb.
 * Usage: node tools/qa/shipments-scroll.mjs PORT SERIAL
 * Requires an unlocked phone, an existing app login, a fresh app session,
 * and at least 20 published posts.
 * Reads posts only; resets the visible list using its normal pull-to-refresh gesture.
 */
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
const port=Number(process.argv[2]||19223),serial=process.argv[3]||'a596ca8b'
const adb=process.env.HOME+'/Library/Android/sdk/platform-tools/adb',pause=ms=>new Promise(r=>setTimeout(r,ms))
const pages=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json(),ws=new WebSocket(pages[0].webSocketDebuggerUrl)
await new Promise(r=>ws.addEventListener('open',r,{once:true}));let id=0
const call=(method,params)=>new Promise((resolve,reject)=>{const n=++id,t=setTimeout(()=>reject(Error('timeout')),15000);const listener=e=>{const m=JSON.parse(e.data);if(m.id===n){clearTimeout(t);ws.removeEventListener('message',listener);resolve(m.result)}};ws.addEventListener('message',listener);ws.send(JSON.stringify({id:n,method,params}))})
const run=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result?.value}
const state=()=>run(`(()=>{const el=document.querySelector('.shipments-page');if(!el)return {path:location.pathname,visible:document.visibilityState};return {path:location.pathname,visible:document.visibilityState,count:el.querySelectorAll('.feed > .post').length,parents:[el,...(()=>{let p=el.parentElement,a=[];while(p){a.push(p);p=p.parentElement}return a})()].map(e=>({cls:e.className,top:e.scrollTop,height:e.clientHeight,total:e.scrollHeight,overflow:getComputedStyle(e).overflowY})),track:el.querySelector('.van-pull-refresh__track').style.cssText}})()`)

mkdirSync('.local/qa',{recursive:true})
const mode=process.argv[4]||'after',results=[]
const size=execFileSync(adb,['-s',serial,'shell','wm','size'],{encoding:'utf8'}).match(/(\d+)x(\d+)/)
const peer=await run(`(async()=>{const headers={Authorization:'Bearer '+localStorage.getItem('pulse_token')};const r=await(await fetch('http://127.0.0.1:28082/api/v1/contacts',{headers})).json();return String(r.data.list.find(c=>!c.fileTransferAssistant)?.userId||'')})()`)
const cases=[['群聊','/contacts/groups','.groups-page'],['共同群聊','/contacts/'+peer+'/common-groups','.common-groups-page'],['群通知','/contacts/group-notifications','.group-invites-page'],['新的朋友','/contacts/new-friends','.new-friends-page'],['黑名单','/contacts/blocked','.blocked-page'],['收藏','/favorites','.favorites-page'],['联系人','/app/contacts','.contacts-page'],['消息','/app/messages','.messages-page'],['我的','/app/me','.me-page'],['出货','/app/discover','.shipments-page']]
async function gesture(){
 const p=await run(`(()=>{const q=window.__pullAudit,o=q.owner.getBoundingClientRect(),p=q.pull.getBoundingClientRect(),h=q.root.querySelector('header')?.getBoundingClientRect();const min=Math.max(o.top+25,p.top+15,h&&h.bottom>0&&h.top>=-1?h.bottom+15:0),max=Math.min(o.bottom-20,innerHeight-20);return {x:innerWidth/2,y1:min+Math.min(30,(max-min)*.12),y2:Math.min(max,min+280),scale:${Number(size[1])}/innerWidth}})()`)
 assert.ok(p.y2-p.y1>70,'Enough room for a vertical gesture')
 execFileSync(adb,['-s',serial,'shell','input','swipe',String(Math.round(p.x*p.scale)),String(Math.round(p.y1*p.scale)),String(Math.round(p.x*p.scale)),String(Math.round(p.y2*p.scale)),'550']);await pause(650)
}
async function cleanup(){await run(`(()=>{const q=window.__pullAudit;if(q){q.observer.disconnect();q.fixture?.remove();q.owner.scrollTop=0;delete window.__pullAudit}return true})()`)}
try{
 for(const [label,path,selector] of cases){
  try{
   await run(`(async()=>{const r=document.querySelector('#app').__vue_app__.config.globalProperties.$router;await r.push(${JSON.stringify(path)});await new Promise(r=>setTimeout(r,550));for(let i=0;i<40&&!document.querySelector(${JSON.stringify(selector+' .van-pull-refresh')});i++)await new Promise(r=>setTimeout(r,100));return true})()`)
   const setup=await run(`(()=>{const root=document.querySelector(${JSON.stringify(selector)}),pull=root?.querySelector('.van-pull-refresh');if(!pull)throw Error('Refresh surface missing');const find=()=>{let p=pull;while(p&&(p.scrollHeight<=p.clientHeight+2||!/(auto|scroll|overlay)/.test(getComputedStyle(p).overflowY)))p=p.parentElement;return p};let owner=find(),fixture=null;if(!owner||owner.scrollHeight-owner.clientHeight<1000){fixture=document.createElement('div');fixture.dataset.qaScrollFixture='true';fixture.style.cssText='height:2600px;pointer-events:none';fixture.textContent='滚动回归测试';pull.querySelector('.van-pull-refresh__track').append(fixture);owner=find()}if(!owner)throw Error('No scroller');const q=window.__pullAudit={root,pull,owner,fixture,refreshSeen:false};q.observer=new MutationObserver(()=>{if(pull.querySelector('.van-pull-refresh__loading'))q.refreshSeen=true});q.observer.observe(pull,{childList:true,subtree:true});owner.scrollTop=owner.scrollHeight;return {fixture:!!fixture,owner:owner.className}})()`);await pause(250)
   const bottom=await run(`window.__pullAudit.owner.scrollTop`);await gesture()
   const back=await run(`({top:window.__pullAudit.owner.scrollTop,refresh:window.__pullAudit.refreshSeen})`)
   await run(`(()=>{const q=window.__pullAudit;q.owner.scrollTop=0;q.refreshSeen=false;return true})()`);await pause(250);await gesture()
   const refreshed=await run(`window.__pullAudit.refreshSeen`)
   const result={label,...setup,backscroll:Math.round(bottom-back.top),bottomRefreshed:back.refresh,topRefresh:refreshed};results.push(result);console.log(JSON.stringify(result))
   if(mode==='after'){assert.ok(result.backscroll>40,label+' must scroll back from the bottom');assert.equal(result.bottomRefreshed,false,label+' must not refresh at the bottom');assert.equal(result.topRefresh,true,label+' must refresh at the real top')}
  }finally{await cleanup()}
 }
 writeFileSync(`.local/qa/pull-refresh-audit-${mode}-${serial}.json`,JSON.stringify(results,null,2))
}finally{await cleanup().catch(()=>{});ws.close()}
