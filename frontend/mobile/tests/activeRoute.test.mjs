import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'

function setup(pages) {
  const document = { querySelectorAll: () => pages }, api = {}
  vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/utils/activeRoute.ts', import.meta.url), 'utf8'), {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  }), { exports: api, document })
  return { api, document }
}
const page = (inert, tabs = []) => ({ inert, querySelectorAll: () => tabs })
test('native chrome ignores the departing page for both forward and back layer order', () => {
  const outgoing = page(true), incoming = page(false)
  for (const pages of [[outgoing, incoming], [incoming, outgoing]]) {
    assert.equal(setup(pages).api.activeRouteRoot(), incoming)
  }
})
test('native chrome follows the active tab and safely falls back before initial mount', () => {
  const outgoing = page(true), incoming = page(false)
  assert.equal(setup([page(false, [outgoing, incoming])]).api.activeRouteRoot(), incoming)
  const s = setup([]); assert.equal(s.api.activeRouteRoot(), s.document)
})
