import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
const exports={}
vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/utils/keyboardViewport.ts',import.meta.url),'utf8'),{module:ts.ModuleKind.CommonJS}),{exports})
const height=exports.keyboardVisibleHeight
test('a smaller visual viewport takes precedence over stale layout height',()=>assert.equal(height(620,585,872,250),585))
test('native IME toolbar boundary caps an unchanged WebView',()=>assert.equal(height(872,872,872,250,590),590))
test('a resized WebView does not subtract the keyboard twice',()=>assert.equal(height(575,575,872,297),575))
test('late native height corrects a taller keyboard without a layout resize',()=>{assert.equal(height(872,872,872,250),622);assert.equal(height(872,872,872,290),582)})
