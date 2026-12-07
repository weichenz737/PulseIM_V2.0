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
const state=()=>run(`(()=>{const el=document.querySelector('.shipments-page');if(!el)return {path:location.pathname,visible:document.visibilityState};return {path:location.pathname,visible:document.visibilityState,count:el.querySelectorAll('.feed > .post').length,parents:[el,...(()=>{let p=el.parentElement,a=[];while(p){a.push(p);p=p.parentElement}return a})()].map(e=>({cls:e.className,top:e.scrollTop,height:e.clientHeight,total:e.scrollHeight,overflow:getComputedStyle(e).overflowY})),track:el.querySelector('.van-pull-refresh__track').style.cssText}})()`)
const size=execFileSync(adb,['-s',serial,'shell','wm','size'],{encoding:'utf8'}).match(/(\d+)x(\d+)/);assert.ok(size);const swipe=['-s',serial,'shell','input','swipe',String(Math.round(+size[1]/2)),String(Math.round(+size[2]*.28)),String(Math.round(+size[1]/2)),String(Math.round(+size[2]*.7)),'550']
try{
 await run(`(async()=>{if(location.pathname!=='/app/discover'){document.querySelector('button[aria-label="返回"]')?.click();await new Promise(r=>setTimeout(r,350));[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='发现')?.click()}for(let i=0;i<60&&document.querySelectorAll('.feed>.post').length!==10;i++)await new Promise(r=>setTimeout(r,100));return location.pathname})()`)
 const direct=await run(`({tabLabel:document.querySelector('.tab-item.active .tab-label')?.innerText,title:document.querySelector('.shipments-page h1')?.innerText,scan:!!document.querySelector('.shipments-page button[aria-label="扫一扫"]'),intermediateEntry:!!document.querySelector('.shipment-entry'),backButton:!!document.querySelector('.shipments-page header button[aria-label="返回"]')})`)
 assert.equal(direct.tabLabel,'发现');assert.equal(direct.title,'发现');assert.equal(direct.scan,true);assert.equal(direct.intermediateEntry,false);assert.equal(direct.backButton,false);assert.equal(await run(`document.querySelector('.feed-tools button[aria-label="刷新出货列表"]')!==null`),false)

 const initial=await state();assert.equal(initial.visible,'visible');assert.equal(initial.path,'/app/discover');assert.equal(initial.count,10,'Start with a fresh app session / 10 posts')
 await run(`(()=>{const p=document.querySelector('.shipments-page');window.__scrollQA=p;p.scrollTop=p.scrollHeight-p.clientHeight-600;return true})()`);await pause(400)
 assert.equal((await state()).count,10,'Do not fetch before nearing the bottom')
 const upSwipe=[...swipe];[upSwipe[6],upSwipe[8]]=[upSwipe[8],upSwipe[6]]
 execFileSync(adb,upSwipe);await pause(1800)
 const appended=await state();assert.equal(appended.count,20,'A physical bottom swipe must append 10 without clicking')
 execFileSync(adb,swipe);await pause(600)
 const back=await state();assert.equal(back.count,20,'Backscroll must retain appended records');assert.ok(back.parents[0].top<appended.parents[0].top-50)
 const toolbar=await run(`(()=>{const r=document.querySelector('.feed-tools').getBoundingClientRect();return {top:r.top,bottom:r.bottom,right:r.right,height:innerHeight,width:innerWidth,tabbarTop:document.querySelector('.pulse-tabbar').getBoundingClientRect().top}})()`)
 assert.ok(toolbar.top>0&&toolbar.bottom<=toolbar.height&&toolbar.right<=toolbar.width,'Floating tools must stay in the viewport');assert.ok(toolbar.bottom<=toolbar.tabbarTop,'Floating tools must stay above the bottom tabs')
 await run(`(async()=>{[...document.querySelectorAll('.tab-item')].find(b=>b.textContent.trim()==='我的').click();await new Promise(r=>setTimeout(r,350));[...document.querySelectorAll('.tab-item')].find(b=>b.textContent.trim()==='发现').click();await new Promise(r=>setTimeout(r,500));return true})()`)
 const cached=await state();assert.equal(cached.count,20);assert.ok(Math.abs(cached.parents[0].top-back.parents[0].top)<2,'Switching tabs preserves feed position')
 const legacy=await run(`(async()=>{const r=document.querySelector('#app').__vue_app__.config.globalProperties.$router;await r.push('/shipments');return r.currentRoute.value.path})()`);assert.equal(legacy,'/app/discover')
 await run(`document.querySelector('.feed-tools button[aria-label="返回顶部"]').click()`);await pause(1500)
 const top=await state();assert.equal(top.parents[0].top,0);assert.equal(top.count,20,'Returning to the top must not reload')
 execFileSync(adb,swipe);await pause(1800)
 const refreshed=await state();assert.equal(refreshed.count,10);assert.equal(refreshed.parents[0].top,0)
 const result={serial,direct,initial,appended,back,toolbar,cached,top,refreshed};writeFileSync(`.local/qa/shipment-scroll-regression-${serial}.json`,JSON.stringify(result,null,2));console.log(JSON.stringify({serial,autoLoadedPosts:appended.count,backscroll:appended.parents[0].top-back.parents[0].top,returnedTop:top.parents[0].top,refreshedPosts:refreshed.count,toolbarInViewport:true,directDiscover:true,cachedTabPosts:cached.count}));

}finally{await run(`delete window.__scrollQA`).catch(()=>{});ws.close()}
