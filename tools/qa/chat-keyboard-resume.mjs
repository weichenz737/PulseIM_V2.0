/** Regression for backgrounding a chat with the real Android IME open.
 * Run with Node 22 from the repository root after forwarding PORT to the
 * running app's webview_devtools_remote_PID socket. Requires a logged-in,
 * unlocked test phone with at least one conversation. Does not send messages.
 * Usage: node tools/qa/chat-keyboard-resume.mjs PORT SERIAL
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
import {writeFileSync} from 'node:fs'
const port=Number(process.argv[2]||19223),serial=process.argv[3]||'a596ca8b'
const adb=process.env.HOME+'/Library/Android/sdk/platform-tools/adb',pause=ms=>new Promise(r=>setTimeout(r,ms))
const pages=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json(),ws=new WebSocket(pages[0].webSocketDebuggerUrl)
await new Promise(r=>ws.addEventListener('open',r,{once:true}));let id=0
const call=(method,params)=>new Promise((resolve,reject)=>{const n=++id,t=setTimeout(()=>reject(Error('timeout')),15000);const listener=e=>{const m=JSON.parse(e.data);if(m.id===n){clearTimeout(t);ws.removeEventListener('message',listener);resolve(m.result)}};ws.addEventListener('message',listener);ws.send(JSON.stringify({id:n,method,params}))})
const run=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result?.value}

const size=execFileSync(adb,['-s',serial,'shell','wm','size'],{encoding:'utf8'}).match(/(\d+)x(\d+)/)
const rect=s=>`(()=>{const e=document.querySelector(${JSON.stringify(s)});if(!e)return null;const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height}})()`
const stateNow=()=>run(`({path:location.pathname,visible:document.visibilityState,height:innerHeight,clientHeight:document.documentElement.clientHeight,visual:window.visualViewport?{height:visualViewport.height,top:visualViewport.offsetTop}:null,classes:[...document.documentElement.classList].filter(c=>c.includes('keyboard')),vars:Object.fromEntries(['--pulse-keyboard-height','--pulse-keyboard-offset','--pulse-keyboard-base-height','--pulse-viewport-height','--pulse-native-visible-height'].map(k=>[k,getComputedStyle(document.documentElement).getPropertyValue(k)])),chat:${rect('.chat-page')},composer:${rect('.msg-input')},shell:${rect('.app-root')},tabbar:${rect('.pulse-tabbar')},focus:document.activeElement?.tagName})`)
const imeShown=()=>{const out=execFileSync(adb,['-s',serial,'shell','dumpsys','input_method'],{encoding:'utf8',maxBuffer:3*1024*1024});const current=out.match(/\bmInputShown=(true|false)/);return current?current[1]==='true':/mIsInputViewShown=true/.test(out)}
try {
 await run(`(async()=>{const router=document.querySelector('#app').__vue_app__.config.globalProperties.$router;await router.push('/app/messages');for(let i=0;i<60&&!document.querySelector('.conversation-item');i++)await new Promise(r=>setTimeout(r,100));document.querySelector('.conversation-item').click();for(let i=0;i<60&&(!document.querySelector('.msg-input')||document.querySelector('.msg-input').disabled);i++)await new Promise(r=>setTimeout(r,100));return true})()`)
 await pause(400);await run(`window.__chatResumeDraft=document.querySelector('.msg-input').value`);const before=await stateNow();assert.ok(before.composer)
 const point=await run(`(()=>{const r=document.querySelector('.msg-input').getBoundingClientRect();return {x:(r.left+r.right)/2,y:(r.top+r.bottom)/2,width:innerWidth}})()`),scale=+size[1]/point.width
 execFileSync(adb,['-s',serial,'shell','input','tap',String(Math.round(point.x*scale)),String(Math.round(point.y*scale))]);await pause(1100)
 const keyboard=await stateNow();keyboard.ime=imeShown();assert.equal(keyboard.ime,true)
 execFileSync(adb,['-s',serial,'shell','input','keyevent','3']);await pause(1300)
 execFileSync(adb,['-s',serial,'shell','am','start','-n','com.echo.im.debug/com.echo.im.MainActivity'],{stdio:'ignore'});await pause(1400)
 const resumed=await stateNow();resumed.ime=imeShown();resumed.draftPreserved=await run(`document.querySelector('.msg-input').value===window.__chatResumeDraft`);
 {
  assert.equal(resumed.ime,false,'Resume must not retain a detached keyboard session');assert.equal(resumed.classes.length,0);assert.equal(resumed.vars['--pulse-keyboard-height'],'0px');assert.equal(resumed.vars['--pulse-keyboard-offset'],'0px');assert.equal(resumed.vars['--pulse-native-visible-height'],'');assert.equal(resumed.vars['--pulse-viewport-height'],'');assert.ok(Math.abs(resumed.chat.height-before.height)<3,'Chat must reclaim full height');assert.equal(resumed.draftPreserved,true)
  const again=await run(`(()=>{const r=document.querySelector('.msg-input').getBoundingClientRect();return {x:(r.left+r.right)/2,y:(r.top+r.bottom)/2}})()`)
  execFileSync(adb,['-s',serial,'shell','input','tap',String(Math.round(again.x*scale)),String(Math.round(again.y*scale))]);await pause(900)
  assert.equal(imeShown(),true,'A new input session must still open the keyboard')
  execFileSync(adb,['-s',serial,'shell','input','keyevent','4']);await pause(800)
 }
 await run(`document.querySelector('.chat-header .back-btn').click()`);await pause(700)
 const list=await stateNow();list.ime=imeShown()
 const other=[]
 {
  assert.equal(list.path,'/app/messages');assert.equal(list.classes.length,0);assert.ok(list.tabbar.bottom>=before.height-3&&list.tabbar.bottom<=before.height+3)
  for(const label of ['发现','我的']){await run(`([...document.querySelectorAll('.tab-item')].find(b=>b.textContent.trim()===${JSON.stringify(label)})).click()`);await pause(600);const current=await stateNow();assert.equal(current.classes.length,0);assert.ok(current.tabbar.bottom>=before.height-3&&current.tabbar.bottom<=before.height+3);other.push(current)}
 }
 const result={serial,before,keyboard,resumed,list,other};writeFileSync(`.local/qa/chat-keyboard-resume-${serial}.json`,JSON.stringify(result,null,2));console.log(JSON.stringify({serial,keyboardBeforeHome:keyboard.ime,keyboardOnResume:resumed.ime,resumedChatHeight:resumed.chat.height,fullHeight:before.height,draftPreserved:resumed.draftPreserved,listRestored:list.path==='/app/messages',otherPagesRestored:other.length===2}))
}finally{await run(`delete window.__chatResumeDraft`).catch(()=>{});ws.close()}
