/** QA-only route timing probe. Inject into a signed-in native QA WebView, then
 * await PulseLatencyBench.run({ platform: 'vivo' | 'ios-sim' }).
 * Persists only timing/count data to native CACHE; no credentials/message text.
 * It navigates read-only pages, excludes permission/stateful workflows, and
 * restores the original route. Do not inject into production user sessions.
 * See docs/mobile/v3-page-latency-20261128.md for the measurement limits.
 */
(() => {
  const raf = () => new Promise((resolve,reject) => {const timer=setTimeout(()=>reject(Error('Foreground animation frame timed out')),2000);requestAnimationFrame(t=>{clearTimeout(timer);resolve(t)})});
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const moving = () => !!document.querySelector('.page-forward-enter-active,.page-forward-leave-active,.page-back-enter-active,.page-back-leave-active,.tab-page-enter-active,.tab-page-leave-active');
  const root = () => {const pages=[...document.querySelectorAll('.app-root > .route-page')].filter(n=>!n.inert);const page=pages[pages.length-1];if(!page)return null;const tabs=[...page.querySelectorAll('.page-slot > .tab-page')].filter(n=>!n.inert);return tabs[tabs.length-1]||page};
  const visible = n => {if(!n)return false;const r=n.getBoundingClientRect(),s=getComputedStyle(n);return r.width>2&&r.height>2&&r.right>3&&r.left<innerWidth-3&&s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)>0};
  const labels={WalletTransactionDetail:"账单详情",WalletRechargeDetail:"充值详情",WalletQrPay:"扫码付款",CommunityFavoriteDetail:"社区收藏详情",HelpQuestionDetail:"帮助问题详情",MyMomentDetail:"个人动态详情",RegisterCode:"注册验证码",RegisterProfile:"注册资料",WalletReceive:"收款码",CommunityManageData:"社区管理数据",CommunityPostDetail:"社区动态详情",LocationPicker:"位置选择",LiveLocation:"实时位置",CommunityCompose:"社区发布",CommunityManage:"社区管理",FavoriteDetail:"收藏详情",CommunityDetail:"社区详情",Login:"登录",ForgotPassword:"找回密码",Register:"注册",Scan:"扫一扫",Messages:'消息主页',Contacts:'联系人',Discover:'发现',Me:'我的',Chat:'会话详情',ChatSettings:'聊天设置',Search:'全局搜索',AddFriend:'添加好友',AddGroup:'添加群聊',NewFriends:'新的朋友',GroupNotifications:'群通知',BlockedList:'黑名单',GroupsList:'群聊列表',CommonGroups:'共同群聊',UserMoments:'好友朋友圈',CreateGroup:'创建群聊',GroupProfile:'群资料',GroupInfo:'群信息',GroupManage:'群管理',GroupJoinRequests:'入群申请',ImportantMessageSettings:'重点消息设置',ForwardDetail:'转发详情',Favorites:'收藏',Wallet:'钱包',WalletSecurity:'支付安全',WalletWithdrawalAccounts:'提现账户',WalletPaymentPassword:'支付密码',WalletRecharge:'充值页面',WalletRechargeRecords:'充值记录',WalletWithdraw:'提现页面',WalletWithdrawals:'提现记录',WalletBills:'账单列表',SendRedPacket:'发红包表单',SendTransfer:'转账表单',ChatHistorySearch:'聊天记录搜索',Communities:'社区列表',CommunityNotifications:'社区通知',CommunityCreate:'创建社区',ContactDetail:'好友资料',UserDetail:'用户资料',Moments:'朋友圈',MomentsNotifications:'朋友圈通知',MomentsCompose:'发朋友圈',EditProfile:'编辑资料',AccountSwitch:'切换账号',Settings:'设置主页',GeneralSettings:'通用设置',NotificationSettings:'通知设置',FontSizeSettings:'字体设置',RingtoneSettings:'铃声设置',StorageManagement:'存储管理',StorageChatFiles:'聊天文件入口',StorageChatRecords:'聊天记录存储',StorageConversationFiles:'会话文件',StorageAllFiles:'全部文件',StorageOtherData:'其他数据',AccountSecurity:'账号安全',ChangePhone:'修改手机号',ChangePassword:'修改密码',FriendPermission:'好友权限',HelpFeedback:'帮助与反馈',AboutPulse:'关于',MyMoments:'我的朋友圈',MomentsHideList:'不让他看朋友圈',MomentsRejectList:'不看他的朋友圈'};
  const excluded={MomentsCompose:'编辑器可能存在用户草稿，未自动进入',Login:'已登录状态：登录流程单独测量',ForgotPassword:'已登录状态：找回密码流程未进入',Register:'注册流程未进入',RegisterCode:'缺少注册验证码上下文',RegisterProfile:'缺少注册资料上下文',Scan:'需启用相机，未自动触发权限',LocationPicker:'需定位权限，未自动触发',LiveLocation:'涉及实时位置分享，未自动触发',WalletReceive:'会创建收款会话，本轮不自动创建',WalletQrPay:'需付款二维码上下文，未进行支付',GroupManage:'未验证群管理身份',GroupProfile:'未验证群管理身份',GroupJoinRequests:'未验证群管理身份',CommunityManage:'未验证社区管理身份',CommunityManageData:'未验证社区管理身份'};
  const chatNames=new Set(['Chat','ChatSettings','ImportantMessageSettings','ChatHistorySearch','SendRedPacket','SendTransfer','StorageConversationFiles']);
  const high=new Set(['Messages','Contacts','Discover','Me','Chat','ChatSettings','Search','ChatHistorySearch']);
  function contentReady(name,scope){
    if(!scope||!visible(scope))return false;
    const loaders=[...scope.querySelectorAll('.loading-state,.loading,.skeleton,.skeleton-list,.van-loading,.state.loading')];
    if(loaders.some(n=>visible(n)&&!/^暂无|^没有|^还没有|^未找到/.test(n.textContent.trim())))return false;
    if([...scope.querySelectorAll('.state,.empty,.hint,.phone,.wd-empty,.loading-text,.ring-center strong,.card-size')].some(n=>visible(n)&&/加载中|正在加载|计算中/.test(n.textContent)))return false;
    if([...scope.querySelectorAll('.error-state,.load-error,.state.error,.wd-error')].some(visible))throw Error('页面出现加载错误，未纳入成功平均值');
    if(name==='Messages')return !!scope.querySelector('.conversation-item,.empty-wrap,.empty-state');
    if(name==='Contacts')return !!scope.querySelector('.contact-sections');
    if(name==='Chat')return !!scope.querySelector('.chat-header')&&!scope.querySelector('.loading-state');
    if(name==='ChatSettings')return !!scope.querySelector('.hero,.settings-page .card')&&!scope.querySelector('.loading-state');
    if(name==='Wallet')return ![...scope.querySelectorAll('.wd-balance strong')].some(n=>n.textContent.trim()==='—');
    if(name==='StorageOtherData')return ![...scope.querySelectorAll('.summary strong')].some(n=>n.textContent.includes('计算中'));
    return !!scope.firstElementChild;
  }
  async function context(config){
    const app=await window.Capacitor.Plugins.App.getInfo();
    if(app.id!=='com.pulse.im.v3qa')throw Error('Only the independent native QA package may be measured');
    const profile=JSON.parse(localStorage.getItem('pulse_user_profile')||'null');if(!profile?.userId)throw Error('Benchmark requires the existing signed-in QA session');
    const origin=localStorage.getItem('pulse_custom_server_origin')||localStorage.getItem('pulse_server_origin')||(config.platform==='vivo'?'http://127.0.0.1:5173':'http://127.0.0.1:15173');
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(origin+':'+profile.userId));
    const database='pulse_messages_'+[...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,'0')).join('').slice(0,24);
    const res=await window.Capacitor.Plugins.CapacitorSQLite.query({database,statement:"SELECT c.body,(SELECT count(*) FROM message m WHERE m.cid=c.key AND m.unread=1 AND (m.expires=0 OR m.expires>?)) AS unread,(SELECT count(*) FROM message m WHERE m.cid=c.key) AS messages FROM conversation c",values:[Date.now()]});
    const conversations=(res.values||[]).filter(n=>n.body).map(n=>({...JSON.parse(n.body),localUnread:Number(n.unread||0),messageCount:Number(n.messages||0)})).filter(n=>n.visible!==false);
    const privateChats=conversations.filter(n=>n.type==='personal'&&!n.fileTransferAssistant&&n.localUnread===0).sort((a,b)=>b.messageCount-a.messageCount);
    const chat=privateChats[0]||conversations.find(n=>n.fileTransferAssistant);
    const group=conversations.find(n=>n.type==='group'&&n.localUnread===0);
    if(!chat)throw Error('No read conversation available for the chat benchmark');
    return {allowAuth:config.allowAuth,origin,chatId:chat.id,peerId:chat.peerUserId,groupId:group?.id,stats:{conversationCount:conversations.length,selectedChatMessages:chat.messageCount,selectedChatIsAssistant:!!chat.fileTransferAssistant,groupAvailable:!!group}};
  }
  function target(record,ctx){
    if(ctx.allowAuth&&['Login','Register','ForgotPassword'].includes(record.name))return {path:record.path,query:{addAccount:'1'},base:'/app/me',context:'添加账号入口，仅表单展示，不提交'};
    if(excluded[record.name])return {skip:excluded[record.name]};
    let path=record.path;
    if(chatNames.has(record.name))path=path.replace(':id',ctx.chatId);
    else if(['ContactDetail','UserDetail','CommonGroups','UserMoments'].includes(record.name))path=path.replace(':userId',ctx.peerId||'');
    else if(record.name==='GroupInfo'&&ctx.groupId)path=path.replace(':id',ctx.groupId);
    if(/:/.test(path))return {skip:'缺少该详情/流程的有效样本'};
    if(path.endsWith('/'))path=path.slice(0,-1);
    const base=path.startsWith('/app/')?(record.name==='Messages'?'/app/me':'/app/messages'):path.startsWith('/chat/')?(record.name==='Chat'?'/app/messages':'/chat/'+ctx.chatId):path.startsWith('/contacts/')?'/app/contacts':path.startsWith('/settings/')?'/settings':path==='/settings'?'/app/me':path.startsWith('/wallet/')?'/wallet':path==='/wallet'?'/app/me':path.startsWith('/communities/')?'/communities':path.startsWith('/moments')?'/app/discover':'/app/me';
    return {path,base};
  }
  async function waitSettled(router,path){
    const start=performance.now();while(performance.now()-start<7000){await raf();if(router.currentRoute.value.path===path&&!moving())return;}throw Error('Preparation route did not settle');
  }
  async function sample(router,page,action){
    const gaps=[],start=performance.now();let previous=start,resolved=false,resolveMs=null,first=null,ready=null,readyCandidate=null,readyFrames=0,done=null,error=null;
    const nav=action==='back'?new Promise(ok=>{const remove=router.afterEach((to,_from,failure)=>{remove();if(failure)error='导航取消';resolved=true;resolveMs=performance.now()-start;ok()});router.back()}):router.push(page.query?{path:page.path,query:page.query}:page.path).then(failure=>{if(failure)error='导航取消';resolved=true;resolveMs=performance.now()-start});
    let expired=false;const timer=setTimeout(()=>expired=true,7500);
    try{
      while(!expired){
        await raf();const now=performance.now();gaps.push(now-previous);previous=now;
        if(document.hidden)throw Error('App entered background during measurement');
        if(error)throw Error(error);
        if(resolved&&router.currentRoute.value.path!==page.path)throw Error('页面被重定向');
        const scope=root();
        if(resolved&&visible(scope)){
          if(first===null)first=now-start;
          if(contentReady(page.name,scope)){if(readyCandidate===null)readyCandidate=now-start;if(++readyFrames>=2&&ready===null)ready=readyCandidate;}else{readyCandidate=null;readyFrames=0;}
          if(!moving()&&done===null)done=now-start;
          if(first!==null&&ready!==null&&done!==null)break;
        }
      }
      if(first===null||ready===null||done===null)throw Error('7500ms 内未取得完整就绪指标');
      await nav;
      return {routeMs:resolveMs,firstFrameMs:first,contentReadyMs:ready,transitionDoneMs:done,readyAndSettledMs:Math.max(ready,done),maxFrameGapMs:Math.max(...gaps),slowFrames:gaps.filter(x=>x>50).length,frameSamples:gaps.length,renderedMessages:document.querySelectorAll('.chat-page .message-row').length};
    }finally{clearTimeout(timer)}
  }
  const mean = list => list.reduce((a,b)=>a+b,0)/list.length;
  function summarize(samples){const out={n:samples.length};for(const field of ['routeMs','firstFrameMs','contentReadyMs','transitionDoneMs','readyAndSettledMs','maxFrameGapMs']){const values=samples.map(s=>s[field]).sort((a,b)=>a-b);out[field]={mean:mean(values),median:values[Math.floor(values.length/2)],p95:values[Math.ceil(values.length*.95)-1],max:values[values.length-1]};}return out;}
  window.PulseLatencyBench={
    async run(config={}){
      if(window.__pulseLatencyRunning)throw Error('Benchmark already running');window.__pulseLatencyRunning=true;
      window.__record=false;
      const router=document.querySelector('#app')?.__vue_app__?.config.globalProperties.$router;if(!router)throw Error('Router unavailable');
      const original=router.currentRoute.value.fullPath;
      const results={runId:config.runId||Date.now(),platform:config.platform,version:'3.0.1',build:30013,startedAt:new Date().toISOString(),userAgent:navigator.userAgent,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,viewport:{width:innerWidth,height:innerHeight},rows:[],status:'running'};
      const prefix='pulse-latency-'+config.platform;
      const write=async(name,value)=>window.Capacitor.Plugins.Filesystem.writeFile({path:prefix+'-'+name+'.json',directory:'CACHE',encoding:'utf8',data:JSON.stringify(value)});
      try{
        const ctx=await context(config);results.server=ctx.origin;results.data=ctx.stats;
        const routes=router.getRoutes().filter(r=>r.name&&!r.aliasOf).map(r=>({name:String(r.name),path:r.path}));
        const priority=['Messages','Chat','ChatSettings','Contacts','Discover','Me','Search','ChatHistorySearch','Settings','GeneralSettings'];
        routes.sort((a,b)=>(priority.includes(a.name)?priority.indexOf(a.name):100)-(priority.includes(b.name)?priority.indexOf(b.name):100));
        let entries=routes.map(record=>({...record,label:labels[record.name]||record.name,...target(record,ctx)}));
        entries.splice(2,0,{name:'MessagesReturn',label:'返回消息主页',path:'/app/messages',base:'/app/messages',chatPath:'/chat/'+ctx.chatId,high:true,back:true});
        if(config.includeNames)entries=entries.filter(e=>config.includeNames.includes(e.name));
        results.total=entries.length;
        for(const entry of entries){
          const row={name:entry.name,label:entry.label,templatePath:routes.find(r=>r.name===entry.name)?.path||'/app/messages（返回）',context:entry.context,samples:[],status:entry.skip?'skipped':'pending',reason:entry.skip};results.rows.push(row);
          if(!entry.skip){
            const count=(high.has(entry.name)||entry.high)?(config.highRepeats||11):(config.otherRepeats||5);
            for(let iteration=0;iteration<count;iteration++){
              try{
                await router.replace(entry.base);await waitSettled(router,entry.base);await pause(180);
                if(entry.back){await router.push(entry.chatPath);await waitSettled(router,entry.chatPath);await pause(150);}
                const value=await sample(router,entry,entry.back?'back':'forward');value.iteration=iteration+1;row.samples.push(value);
                await pause(120);
              }catch(error){row.reason=String(error.message||error);row.status=row.samples.length?'partial':'unavailable';break;}
            }
            if(row.samples.length){row.first=row.samples[0];row.warm=row.samples.length>1?summarize(row.samples.slice(1)):null;if(row.status==='pending')row.status='measured';}
          }
          await write('progress',{...results,completed:results.rows.length});
        }
        results.status='complete';
      }catch(error){results.status='failed';results.error=String(error.message||error);}
      finally{
        try{await router.replace(original);await pause(400)}catch{}
        results.finishedAt=new Date().toISOString();window.__pulseLatencyResult=results;window.__pulseLatencyRunning=false;
        await write('result',results);
      }
      return results;
    }
  };
})();
