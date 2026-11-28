/** Native UI stress probe for the disposable com.pulse.im.v3load package only.
 * Seed a fresh device-local database from an authorized fixture, then run
 * PulseLoad.start({ startAt: <shared server epoch milliseconds> }).
 * Backend test-account creation/traffic and cleanup are managed separately.
 * This probe does not send chat messages. CACHE output contains QA record IDs;
 * publish aggregate metrics only. See the 2026-11-29 benchmark report.
 */
(() => {
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const router=()=>document.querySelector('#app').__vue_app__.config.globalProperties.$router;
 const store=()=>document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('conversationInbox');
 const write=(name,value)=>Capacitor.Plugins.Filesystem.writeFile({directory:'CACHE',encoding:'utf8',path:'load-'+localStorage.getItem('pulse_load_platform')+'-'+name+'.json',data:JSON.stringify(value)});
 async function db(){const uid=JSON.parse(localStorage.getItem('pulse_user_profile')).userId;const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('https://117.72.220.127:'+uid));return 'pulse_messages_'+[...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,'0')).join('').slice(0,24)}
 const query=async(statement,values=[])=>{const r=await Capacitor.Plugins.CapacitorSQLite.query({database:await db(),statement,values});return {...r,values:(r.values||[]).filter(x=>!Object.hasOwn(x,'ios_columns'))}};
 const home=()=>[...document.querySelectorAll('.messages-page')].find(n=>!n.closest('[inert]'));
 const moving=()=>!!document.querySelector('.page-forward-enter-active,.page-forward-leave-active,.page-back-enter-active,.page-back-leave-active,.tab-page-enter-active,.tab-page-leave-active');
 const raf=()=>new Promise((ok,no)=>{const timer=setTimeout(()=>no(Error('rAF paused')),2000);requestAnimationFrame(t=>{clearTimeout(timer);ok(t)})});
 async function settled(path){const end=performance.now()+8000;while(performance.now()<end){await raf();if(router().currentRoute.value.path===path&&!moving())return}throw Error('Navigation did not settle')}
 function mapConversation(c){const avatar=c.fileTransferAssistant?new URL('pulse-flow-logo.png',location.origin+'/').href:c.avatarUrl?new URL(c.avatarUrl,'https://117.72.220.127').href:'';return {id:String(c.id),name:c.title||'会话',avatar,avatarName:c.peerNickname,preview:'',time:'',unread:0,online:!!c.online,type:Number(c.type)===2?'group':'personal',peerUserId:c.peerUserId==null?undefined:String(c.peerUserId),pinned:!!c.pinned,mute:!!c.mute,mentionUnread:!!c.mentionUnread,tag:c.tag||undefined,fileTransferAssistant:!!c.fileTransferAssistant,visible:true}}
 window.PulseLoad={
  async seed(fixture){
   const app=await Capacitor.Plugins.App.getInfo();if(app.id!=='com.pulse.im.v3load')throw Error('Independent stress app required');
   if(localStorage.getItem('pulse_custom_server_origin')!=='https://117.72.220.127')throw Error('Production origin not configured');
   const database=await db();const meta=await query("SELECT key FROM meta WHERE key='onboarding-v1'");if(!meta.values.length)throw Error('Initial sync not ready');
   const sets=[{statement:'DELETE FROM conversation',values:[]},{statement:'DELETE FROM message',values:[]}];
   const put=(table,key,cid,at,body,unread=0,expires=0,client='',sender='')=>sets.push({statement:'INSERT OR REPLACE INTO '+table+'(key,cid,at,body,unread,expires,client,sender) VALUES(?,?,?,?,?,?,?,?)',values:[key,cid,at,JSON.stringify(body),unread,expires,client,sender]});
   const me=String(fixture.target);
   for(const row of fixture.seed){const c=mapConversation(row.conversation);put('conversation',c.id,'',0,c);let unread=Number(row.conversation.unreadCount||0);
    for(const raw of row.messages){const m={...raw,id:String(raw.id),conversationId:String(raw.conversationId),fromUserId:String(raw.fromUserId),toUserId:String(raw.toUserId),mine:String(raw.fromUserId)===me};const deadline=[m.burnExpiresAt,m.autoDeleteExpiresAt].map(x=>Date.parse(x||'')).filter(Number.isFinite);const u=!m.mine&&!m.recalled&&unread>0?1:0;if(u)unread--;put('message',m.id,c.id,Date.parse(m.createdAt)||0,m,u,deadline.length?Math.min(...deadline):0,m.clientMsgId||'',m.fromUserId)}
   }
   await Capacitor.Plugins.CapacitorSQLite.executeSet({database,set:sets,transaction:true});
   localStorage.setItem('pulse_load_chat',fixture.controlId);localStorage.setItem('pulse_load_seeded','1');
   return {seeded:(await query('SELECT count(*) n FROM conversation')).values[0].n,messages:(await query('SELECT count(*) n FROM message')).values[0].n};
  },
  async start(config){
   if((await Capacitor.Plugins.App.getInfo()).id!=='com.pulse.im.v3load')throw Error('Independent stress app required');if(window.__loadRunning)throw Error('Already running');window.__loadRunning=true;
   const platform=localStorage.getItem('pulse_load_platform'),run=localStorage.getItem('pulse_load_run');
   const out={platform,run,version:'3.0.1',build:30013,startAt:config.startAt,loadAt:config.startAt+45000,loadEnd:config.startAt+165000,endAt:config.startAt+180000,frames:[],rows:[],arrivals:[],navigation:[],longTasks:[],errors:[],phase:'preparing',viewport:{w:innerWidth,h:innerHeight},userAgent:navigator.userAgent};
   window.__loadResult=out;let active=true,lastFrame=null,navBusy=false,nextNav=0;let observer;
   await router().replace('/app/messages');await settled('/app/messages');
   const initial=(await query('SELECT count(*) n FROM conversation')).values[0].n;if(initial!==100)throw Error('Expected exactly 100 initial rows, got '+initial);out.initialCount=initial;
   const sync=[];
   for(let i=0;i<5;i++){const a=Date.now();const response=await fetch('https://117.72.220.127/api/v1/local-sync/start',{method:'POST',headers:{Authorization:'Bearer '+localStorage.getItem('pulse_token'),'Content-Type':'application/json'},body:'{}'});const body=await response.json(),b=Date.now();if(body.code!==0)throw Error('Clock sample failed');sync.push({rtt:b-a,offset:(a+b)/2-Date.parse(body.data.since)})}
   sync.sort((a,b)=>a.rtt-b.rtt);out.clock=sync[0];
   try{if(PerformanceObserver.supportedEntryTypes?.includes('longtask')){observer=new PerformanceObserver(list=>{for(const e of list.getEntries())out.longTasks.push({at:e.startTime,duration:e.duration})});observer.observe({type:'longtask',buffered:false});out.longTasksSupported=true}else out.longTasksSupported=false}catch{out.longTasksSupported=false}
   const arrived=e=>{for(const cid of e.detail?.conversationIds||[]){const p=store()?.patches?.[cid];if(!p?.preview?.includes('QA_LOAD_'+run+'_'))continue;if(out.arrivals.some(x=>x.cid===cid))continue;const h=home(),sc=h?.querySelector('.scroll-body');out.arrivals.push({cid,serverSendAt:p.at,savedAt:Date.now(),savedPerf:performance.now(),atTop:!!h&&sc?.scrollTop<5,phase:out.phase})}};
   window.addEventListener('pulse:local-messages-changed',arrived);
   const phase=now=>{const t=now-config.startAt;if(t<0)return 'waiting';if(t<15000)return 'baseline-idle';if(t<30000)return 'baseline-scroll';if(t<45000)return 'baseline-navigation';if(t<75000)return 'load-idle';if(t<105000)return 'load-scroll';if(t<135000)return 'load-navigation';if(t<165000)return 'load-idle-late';return 'recovery'};
   async function navigate(){navBusy=true;try{const cid=localStorage.getItem('pulse_load_chat');const measure=async(path,back)=>{const start=performance.now();if(back)router().back();else await router().push(path);let first=null;while(performance.now()-start<8000){await raf();const page=back?home():document.querySelector('.chat-page');if(first===null&&page&&!page.closest('[inert]')){const box=page.getBoundingClientRect();if(box.left<innerWidth-3&&box.right>3&&box.height>2)first=performance.now()-start;}if(first!==null&&!moving()){out.navigation.push({phase:out.phase,back,firstMs:first,doneMs:performance.now()-start});return}}throw Error('Timed out navigating')};await measure('/chat/'+cid,false);await sleep(200);await measure('/app/messages',true);await sleep(200)}catch(e){out.errors.push(String(e.message||e))}finally{navBusy=false}}
   let scrollPosition=0,scrollDirection=1,previousPhase='';
   const frame=t=>{if(!active)return;const now=Date.now()-out.clock.offset;out.phase=phase(now);if(lastFrame!==null&&now>=config.startAt)out.frames.push({phase:out.phase,gap:t-lastFrame});lastFrame=t;
    if(previousPhase!==out.phase){previousPhase=out.phase;scrollPosition=0;scrollDirection=1;const sc=home()?.querySelector('.scroll-body');if(sc)sc.scrollTop=0;nextNav=now;}
    if(out.phase.endsWith('scroll')){const sc=home()?.querySelector('.scroll-body');if(sc){const delta=Math.min(50,out.frames.at(-1)?.gap||16.7);scrollPosition+=scrollDirection*delta*.55;const max=Math.max(0,sc.scrollHeight-sc.clientHeight);if(scrollPosition>max){scrollPosition=max;scrollDirection=-1}if(scrollPosition<0){scrollPosition=0;scrollDirection=1}sc.scrollTop=scrollPosition;}}
    if(out.phase.endsWith('navigation')&&!navBusy&&now>=nextNav){nextNav=now+2600;void navigate()}
    if(home()){for(const x of out.arrivals){if(!x.atTop||x.visibleAt)continue;const n=[...document.querySelectorAll('.virtual-row')].find(n=>n.dataset.virtualRowKey===x.cid);if(n){x.visibleAt=Date.now();x.visiblePerf=performance.now();}}}
    requestAnimationFrame(frame)};
   requestAnimationFrame(frame);
   const heartbeat=setInterval(()=>{const plan=performance.now();setTimeout(()=>{out.rows.push({kind:'responsiveness',phase:out.phase,delay:performance.now()-plan})},0)},250);
   const snapshots=setInterval(()=>{out.rows.push({kind:'dom',phase:out.phase,at:Date.now(),virtualRows:document.querySelectorAll('.virtual-row').length,domNodes:document.getElementsByTagName('*').length,heap:performance.memory?.usedJSHeapSize||null,hidden:document.hidden});void write('progress',{platform,phase:out.phase,arrivals:out.arrivals.length,frames:out.frames.length,errors:out.errors.length})},1000);
   try{while(Date.now()-out.clock.offset<out.endAt){await sleep(300);if(document.hidden)throw Error('Stress app left foreground')}while(navBusy)await sleep(100);out.finalCount=(await query('SELECT count(*) n FROM conversation')).values[0].n;out.loadMessages=(await query("SELECT count(*) n FROM message WHERE instr(body,?)>0",['"content":"QA_LOAD_'+run+'_'])).values[0].n;out.status='complete';}
   catch(e){out.status='failed';out.errors.push(String(e.message||e))}
   finally{active=false;clearInterval(heartbeat);clearInterval(snapshots);observer?.disconnect();window.removeEventListener('pulse:local-messages-changed',arrived);await router().replace('/app/messages');await sleep(400);out.finishedAt=Date.now();window.__loadRunning=false;await write('result',out)}
   return {status:out.status,initial:out.initialCount,final:out.finalCount,arrivals:out.arrivals.length,errors:out.errors};
  }
 };
})();
