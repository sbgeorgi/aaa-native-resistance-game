// useModalFocus: focus goes into the overlay on open, back to the opener on close, and survives overlay-to-overlay hops.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
let effects = []
const fakeReact = { useEffect: (fn) => effects.push(fn) }
class El { // minimal element: a parent chain, a connected flag, focus() that a document can refuse (inert)
  constructor(doc, parent) { this.doc = doc; this.parent = parent; this.isConnected = true; this.inert = false }
  contains(n) { for (let e = n; e; e = e.parent) if (e === this) return true; return false }
  focus() { if (!this.inert && this.isConnected) this.doc.activeElement = this }
}
const doc = { activeElement: null }
doc.body = new El(doc, null); doc.activeElement = doc.body
global.document = doc
global.HTMLElement = El
let micro = []
global.queueMicrotask = (f) => micro.push(f)
const code = ts.transpileModule(fs.readFileSync(__dirname + '/../src/ui/useModalFocus.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const m = { exports: {} }
new Function('require', 'module', 'exports', code)((id) => (id === 'react' ? fakeReact : require(id)), m, m.exports)
const mount = (box) => { effects = []; m.exports.useModalFocus({ current: box }); return effects.pop()() }
const flush = () => { micro.forEach((f) => f()); micro = [] }

const opener = new El(doc, doc.body), a = new El(doc, doc.body), b = new El(doc, doc.body), child = new El(doc, a)
opener.focus()
// open and close
let off = mount(a)
assert.equal(doc.activeElement, a, 'focus moves into the container')
off(); flush()
assert.equal(doc.activeElement, opener, 'close puts focus back on the opener')
// a child that already holds focus keeps it
child.focus(); off = mount(a)
assert.equal(doc.activeElement, child, 'focus already inside is left alone')
off(); flush()
// opener removed from the document: nothing throws, focus is not forced
opener.focus(); off = mount(a); opener.isConnected = false; off(); flush()
assert.notEqual(doc.activeElement, opener, 'a removed opener does not take focus')
// hop: opener is inert while the next overlay opens (title screen behind a panel), the chain still returns to it
opener.isConnected = true; opener.focus(); off = mount(a)
opener.inert = true
const offA = off; a.isConnected = false; offA() // old container leaves, focus cannot return (inert)
doc.activeElement = doc.body
const offB = mount(b)
assert.equal(doc.activeElement, b, 'the next overlay takes focus')
opener.inert = false; offB(); flush()
assert.equal(doc.activeElement, opener, 'after the last overlay closes focus returns to the first opener')
// the carried opener does not leak into an unrelated later open
doc.activeElement = doc.body
const c = new El(doc, doc.body); off = mount(c); off(); flush()
assert.notEqual(doc.activeElement, opener, 'no stale opener after the flush')
console.log('modal-focus-check ok')
