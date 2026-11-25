// Development-only harness: isolated HTTP fixtures, real components and native gallery.
// Imported explicitly over USB by the QA script; never part of the app entry/build.
import { createApp, h, ref } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import http from '../src/api/http'
import { useUserStore } from '../src/stores/user'
import { userQrPayload } from '../src/utils/qrcode'
import WalletOperationsView from '../src/views/WalletOperationsView.vue'
import WalletView from '../src/views/WalletView.vue'
import QrPreviewModal from '../src/components/QrPreviewModal.vue'
import AppButton from '../src/components/AppButton.vue'
import AppBottomSheet from '../src/components/AppBottomSheet.vue'
import IconBack from '../src/components/IconBack.vue'

export async function mountQrQa() {
  const pinia=createPinia()
  const user=useUserStore(pinia)
  const q:any={feed:[],saved:[],apiReads:0,forceSaveFailure:false,original:(window as any).Capacitor.nativePromise}
  http.defaults.adapter=async config=>{
    let data:any={}
    if(config.url?.endsWith('/receive-session')) data={cursor:q.feed.at(-1)?.id||'100'}
    else if(config.url?.endsWith('/receive-payments')) {
      const after=BigInt(config.params.afterId),items=q.feed.filter((r:any)=>BigInt(r.id)>after)
      data={items,cursor:items.at(-1)?.id||String(after),hasMore:false}
    }else if(config.url==='/v1/wallet')data={balance:10000,hasPaymentPassword:true}
    else if(config.url?.endsWith('/operations-summary'))data={frozenBalance:0}
    else data=[]
    q.apiReads++
    return {data:{code:0,data},status:200,statusText:'OK',headers:{},config}
  }
  const Personal={setup(){const show=ref(false);return()=>h('div',[
    h('button',{class:'profile-qr-btn',onClick:()=>show.value=true},'我的二维码'),
    h(QrPreviewModal,{show:show.value,payload:userQrPayload(user.pulseId),title:'我的二维码',posterIdentity:{userId:user.userId,nickname:user.nickname,pulseId:user.pulseId,avatar:user.avatar},filename:`pulse-${user.pulseId}.png`,onClose:()=>show.value=false}),
  ])}}
  const router=createRouter({history:createMemoryHistory(),routes:[{path:'/wallet/receive',component:WalletOperationsView},{path:'/wallet',component:WalletView},{path:'/app/me',component:Personal}]})
  const root=document.createElement('div');root.id='qr-qa-root';root.style.cssText='position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#edf5ff'
  document.body.append(root)
  const app=createApp({render:()=>h(RouterView)})
  app.use(pinia);app.use(router);app.component('AppButton',AppButton);app.component('AppBottomSheet',AppBottomSheet);app.component('IconBack',IconBack)
  q.router=router;q.teardown=()=>{app.unmount();root.remove()}
  ;(window as any).__qrQa=q
  ;(window as any).Capacitor.nativePromise=async function(plugin:string,method:string,options:any){
    if(plugin==='MediaGallery'&&method==='ensurePermissions'&&q.forceSaveFailure){q.forceSaveFailure=false;throw Error('测试：保存权限被拒绝')}
    if(plugin==='MediaGallery'&&method==='save'){
      const record:any={data:options.data,filename:options.filename};q.saved.push(record)
      const result=await q.original.call(this,plugin,method,options);record.uri=result.uri;return result
    }
    return q.original.call(this,plugin,method,options)
  }
  await router.replace('/wallet/receive');app.mount(root)
}
