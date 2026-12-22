// The pages load in real module order. The other checks load CommonJS, where a circular import reads undefined and
// moves on; a browser stops with "Cannot access 'x' before initialization" and the game never starts.
// (A bundler will not do here: esbuild turns top-level const into var, which hides the same mistake.)
const { execFile } = require('node:child_process'), fs = require('node:fs'), path = require('node:path'), { pathToFileURL } = require('node:url')
const root = path.join(__dirname, '..')
const hooks = `
import fs from 'node:fs'; import { createRequire } from 'node:module'; import { fileURLToPath, pathToFileURL } from 'node:url'
const root = ${JSON.stringify(root.replace(/\\/g, '/'))}, ts = createRequire(root + '/package.json')('typescript')
export async function resolve(spec, ctx, next) {
  if (/\\.(css|webp|png|jpg|svg)$/.test(spec)) return { url: 'data:text/javascript,export default {}', shortCircuit: true }
  if (/^[.@]\\.?\\//.test(spec)) {
    const base = spec.startsWith('@/') ? root + '/src/' + spec.slice(2) : fileURLToPath(new URL(spec, ctx.parentURL))
    const file = ['', '.ts', '.tsx', '/index.ts'].map((x) => base + x).find((f) => /\\.tsx?$/.test(f) && fs.existsSync(f))
    if (file) return { url: pathToFileURL(file).href, shortCircuit: true }
  }
  return next(/^next\\/[a-z/]+$/.test(spec) ? spec + '.js' : spec, ctx)
}
export async function load(url, ctx, next) {
  if (url.startsWith('file:') && url.endsWith('.json')) return { format: 'module', shortCircuit: true, source: 'export default ' + fs.readFileSync(fileURLToPath(url), 'utf8') }
  if (!/\\.tsx?$/.test(url)) return next(url, ctx)
  const o = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
  return { format: 'module', shortCircuit: true, source: ts.transpileModule(fs.readFileSync(fileURLToPath(url), 'utf8'), { compilerOptions: o, fileName: url }).outputText }
}`
const boot = (entry) => `
import { register } from 'node:module'
register('data:text/javascript,' + ${JSON.stringify(encodeURIComponent(hooks))})
globalThis.window ??= globalThis; globalThis.self ??= globalThis
globalThis.document ??= { documentElement: { dataset: {}, getAttribute: () => null, removeAttribute() {} }, createElement: () => ({ style: {} }), addEventListener() {} }
await import(${JSON.stringify(pathToFileURL(path.join(root, entry)).href)})
process.exit(0)`
// one process a page: the order modules load in depends on which one is asked for first
const entries = ['src/app/campaign/page.tsx', 'src/app/play/page.tsx', 'src/app/tide-host/page.tsx', 'src/app/lab/page.tsx', 'src/game/engine.ts', 'src/game/tide-host.ts'].filter((e) => fs.existsSync(path.join(root, e)))
Promise.all(entries.map((e) => new Promise((done) =>
  execFile(process.execPath, ['--no-warnings', '--input-type=module', '-e', boot(e)], { cwd: root, timeout: 60000 }, (err, _, said) => {
    console.log(err ? `FAIL ${e}\n${said.slice(0, 700)}` : `ok   ${e}`)
    done(!err)
  })))).then((all) => {
  console.log(all.every(Boolean) ? 'load-check: every page loads' : `load-check: ${all.filter((x) => !x).length} pages do not load`)
  process.exit(all.every(Boolean) ? 0 : 1)
})
