import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
test('QR confirmation opens the shared keypad and closes it before explicit submission',async()=>{
  const source=fs.readFileSync(new URL('../src/views/WalletOperationsView.vue',import.meta.url),'utf8')
  const functions=source.slice(source.indexOf('function prepareQrPayment()'),source.indexOf('async function manageAccount()'))
  const confirmVisible={value:false},requests=[],exports={}
  vm.runInNewContext(ts.transpile(functions+'\nexport {prepareQrPayment,confirmPayment}',{module:ts.ModuleKind.CommonJS}),{
    exports,confirmVisible,busy:{value:false},recipient:{value:{id:1}},cents:{value:2200},balance:{value:10000},mode:{value:'pay'},
    showToast:()=>{},submit:async code=>{assert.equal(confirmVisible.value,false);requests.push(code)},
  })
  exports.prepareQrPayment();assert.equal(confirmVisible.value,true);assert.equal(requests.length,0)
  await exports.confirmPayment('123456');assert.equal(confirmVisible.value,false);assert.deepEqual(requests,['123456'])
})
test('six digits alone do not submit a payment',()=>{
  const source=fs.readFileSync(new URL('../src/components/PaymentConfirmDialog.vue',import.meta.url),'utf8')
  const functions=source.slice(source.indexOf('function appendPassword('),source.indexOf('function openPasswordSettings('))
  const password={value:''},calls=[],exports={}
  vm.runInNewContext(ts.transpile(functions+'\nexport {appendPassword,confirm}',{module:ts.ModuleKind.CommonJS}),{exports,password,props:{submitting:false},emit:(...args)=>calls.push(args)})
  for(const d of '123456')exports.appendPassword(d)
  assert.equal(calls.length,0);exports.confirm();assert.equal(calls.length,1);assert.equal(calls[0][0],'confirm')
})
