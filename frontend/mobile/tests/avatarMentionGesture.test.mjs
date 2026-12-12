import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import { ref } from 'vue'
import { parse } from '@vue/compiler-sfc'

const script = parse(fs.readFileSync(new URL('../src/views/ChatView.vue', import.meta.url), 'utf8')).descriptor.scriptSetup.content
const ast = ts.createSourceFile('chat.ts', script, ts.ScriptTarget.Latest, true)
const names = new Set(['mentionAvatarTimer', 'avatarMentionTriggered', 'suppressAvatarClick',
  'beginAvatarMention', 'cancelAvatarMention', 'onSenderAvatarClick', 'onSenderAvatarContextMenu',
  'insertMentionToken', 'pickMentionMember'])
const snippet = ast.statements.filter(node => ts.isFunctionDeclaration(node) ? names.has(node.name?.text)
  : ts.isVariableStatement(node) && node.declarationList.declarations.some(d => names.has(d.name.getText(ast))))
  .map(node => node.getText(ast)).join('\n')

function setup() {
  const exports = {}, timers = new Map(), inputText = ref(''), pendingMentions = ref([])
  let sequence = 0, profiles = 0, focuses = 0
  vm.runInNewContext(ts.transpile(snippet + '\nexport { beginAvatarMention, cancelAvatarMention, onSenderAvatarClick, onSenderAvatarContextMenu }', {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  }), {
    exports, inputText, pendingMentions, pendingAtAll: ref(false), showMentionPopup: ref(false),
    isGroup: ref(true), multiMode: ref(false), isMine: msg => msg.fromUserId === 'me',
    groupMembers: ref([{ userId: 'friend', nickname: '朋友' }]),
    composerRef: ref({ focus: () => { focuses++ } }), nextTick: callback => callback(),
    setTimeout: callback => { timers.set(++sequence, callback); return sequence },
    clearTimeout: id => timers.delete(id), openSenderProfile: () => { profiles++ },
  })
  return { ...exports, inputText, pendingMentions, profiles: () => profiles, focuses: () => focuses,
    fire: () => { for (const [id, callback] of [...timers]) { timers.delete(id); callback() } } }
}
const message = { fromUserId: 'friend' }
test('timer followed by native contextmenu inserts one mention and consumes the synthetic click', () => {
  const env = setup()
  env.beginAvatarMention(message); env.fire()
  env.onSenderAvatarContextMenu(message); env.cancelAvatarMention(); env.onSenderAvatarClick(message)
  assert.equal(env.inputText.value, '@朋友 ')
  assert.equal(env.pendingMentions.value.length, 1)
  assert.equal(env.focuses(), 1)
  assert.equal(env.profiles(), 0)
})
test('contextmenu arriving before the timer cancels its second insertion', () => {
  const env = setup()
  env.beginAvatarMention(message); env.onSenderAvatarContextMenu(message); env.fire()
  assert.equal(env.inputText.value, '@朋友 ')
  assert.equal(env.focuses(), 1)
})
test('a new pointer gesture may mention the same friend again', () => {
  const env = setup()
  for (let i = 0; i < 2; i++) {
    env.beginAvatarMention(message); env.fire(); env.onSenderAvatarContextMenu(message); env.cancelAvatarMention()
  }
  assert.equal(env.inputText.value, '@朋友 @朋友 ')
  assert.equal(env.pendingMentions.value.length, 1)
})
test('scrolling cancels the timer, and a fresh tap after a long press can open the profile', () => {
  const env = setup()
  env.beginAvatarMention(message); env.cancelAvatarMention(); env.fire()
  assert.equal(env.inputText.value, '')
  env.beginAvatarMention(message); env.fire(); env.cancelAvatarMention()
  env.beginAvatarMention(message); env.cancelAvatarMention(); env.onSenderAvatarClick(message)
  assert.equal(env.profiles(), 1)
})
