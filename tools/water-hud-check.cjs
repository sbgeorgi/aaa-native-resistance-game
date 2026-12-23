// The sea HUD's rules without a browser: touch never names a key, and the orbs step aside only when nothing can hurt.
// node tools/water-hud-check.cjs
const fs = require('fs'), path = require('path'), ts = require('typescript'), Module = require('module')
const src = path.join(__dirname, '..', 'src')
const load = (jsx) => (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2022', esModuleInterop: true, resolveJsonModule: true, ...(jsx ? { jsx: ts.JsxEmit.ReactJSX } : {}) }, fileName: file }).outputText, file)
require.extensions['.ts'] = load(false)
require.extensions['.tsx'] = load(true)
require.extensions['.css'] = () => {}
const resolve = Module._resolveFilename
Module._resolveFilename = function (id, ...rest) { return resolve.call(this, id.startsWith('@/') ? path.join(src, id.slice(2)) : id, ...rest) }
globalThis.localStorage = { getItem: () => null, setItem() {} }
const g = (n) => require(path.join(src, 'game', n))
const { Simulation } = g('simulation.ts'), { fresh } = g('journey.ts'), { defaults } = g('catalog.ts')
const { plain, seaClass } = require(path.join(src, 'ui', 'water', 'WaterHud.tsx'))
const fails = [], say = (ok, name, note = '') => { console.log((ok ? 'ok    ' : 'FAIL  ') + name + (note ? '  ' + note : '')); if (!ok) fails.push(name) }
const j = fresh({ ...defaults })
const s = new Simulation(j, { holding: () => false, hit: () => false, lifted: () => false, press: new Set(), release: new Set(), x: 0, z: 0 }, () => {})

const lines = [
  `Sea encounter · hold ${s.key('sunburst')} port  /  ${s.key('call')} starboard to lay the guns`,
  `Rest to fill your lungs · ${s.key('dive')} to go · hold ${s.key('forward')} to fin · ${s.key('tidecall')} clears your ears`,
  `Your ears · ${s.key('tidecall')} to clear them`,
  `Holed below the waterline · ${s.key('eat')} to patch`,
  `The line parts · give line (${s.key('back')}) when it pulls`,
  'A gust · hunt the dark water',
]
say(lines.every((l) => plain(s, l) === l), 'with a keyboard the lines keep their keys')
globalThis.matchMedia = () => ({ matches: true })
const touch = lines.map((l) => plain(s, l))
say(touch.every((l) => !/(^|[\s(])(Q|R|F|G|W|H|S|Shift|Space)([\s).]|$)/.test(l)) && touch[0].includes('Port or Stbd') && touch[5] === lines[5], 'on touch no line names a key, and "A gust" stays', touch.join(' / '))

s.water.angling.phase = 'wait'
const rod = seaClass(s)
s.combat.mobs.push({ hp: 1 })
say(rod.includes('sea-calm') && !seaClass(s).includes('sea-calm'), 'the orbs step aside for a rod, and come back in a fight', `${rod} / ${seaClass(s)}`)
if (fails.length) process.exit(1)
console.log('\nall passed')
