import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
const exports = {}
vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/utils/conversationNames.ts', import.meta.url), 'utf8'), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), { exports })
test('generated group names include suffix within the twelve-character limit', () => {
  assert.equal(exports.defaultGroupName('一二三四五六七八九十一二三'), '一二三四五六七八九...')
  assert.equal(exports.defaultGroupName('  测试群  '), '测试群')
  assert.equal(exports.defaultGroupName(''), '新建群聊')
})
test('name validation accepts twelve Unicode characters and rejects thirteen', () => {
  assert.equal(exports.conversationNameTooLong('一二三四五六七八九十一二'), false)
  assert.equal(exports.conversationNameTooLong('一二三四五六七八九十一二三'), true)
  assert.equal(exports.conversationNameTooLong('😀'.repeat(12)), false)
  assert.equal(exports.conversationNameTooLong('😀'.repeat(13)), true)
})
