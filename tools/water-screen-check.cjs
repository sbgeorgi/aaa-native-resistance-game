// The water's screens, rendered without a browser: the harbour board offers everything, the play HUD knows what to put away, the journal
// lists open side quests.  node tools/water-screen-check.cjs
const fs = require('fs'), path = require('path'), ts = require('typescript'), Module = require('module')
const src = path.join(__dirname, '..', 'src')
const load = (jsx) => (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2022', esModuleInterop: true, resolveJsonModule: true, ...(jsx ? { jsx: ts.JsxEmit.ReactJSX } : {}) }, fileName: file }).outputText, file)
require.extensions['.ts'] = load(false)
require.extensions['.tsx'] = load(true)
require.extensions['.css'] = () => {}
const resolve = Module._resolveFilename
Module._resolveFilename = function (id, ...rest) { return resolve.call(this, id.startsWith('@/') ? path.join(src, id.slice(2)) : id, ...rest) }
const store = new Map()
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
const { createElement: h } = require('react'), { renderToStaticMarkup } = require('react-dom/server')
const g = (n) => require(path.join(src, 'game', n)), u = (n) => require(path.join(src, 'ui', n))
const { Simulation } = g('simulation.ts'), { fresh } = g('journey.ts'), { defaults } = g('catalog.ts'), W = g('world.ts'), { jobsOf } = g('water/jobs.ts')
const { trialsOf } = g('water/regatta.ts'), { HarbourBoard, Seamanship } = u('water/Harbour.tsx'), { seaClass } = u('water/WaterHud.tsx')
const fails = [], say = (ok, name, note = '') => { console.log((ok ? 'ok    ' : 'FAIL  ') + name + (note ? '  ' + note : '')); if (!ok) fails.push(name) }
const j = fresh({ ...defaults })
Object.assign(j, W.place(0, 0, -6)); j.mission = 3
const s = new Simulation(j, { holding: () => false, hit: () => false, lifted: () => false, press: new Set(), release: new Set(), x: 0, z: 0 }, () => {})

const short = []
for (let site = 0; site < 8; site++) {
  const html = renderToStaticMarkup(h(HarbourBoard, { game: { sim: s }, site, close() {} }))
  const cards = html.match(/class="trial"/g)?.length ?? 0, asks = jobsOf(site).filter((job) => html.includes(job.giver)).length
  // Ceniza has no grand tour: two cards beside the trials are the fisher's ask and the hunt
  if (cards !== trialsOf(site).length + 2 || cards < 5 || asks !== 4) short.push(`harbour ${site}: ${cards} cards, ${asks} asks`)
}
say(!short.length, 'every harbour board offers the six activities and its four side quests', short.join('; '))

const dry = seaClass(s)
s.water.regatta.begin('sail:0')
const race = seaClass(s)
s.water.regatta.quit()
s.water.angling.start()
const fish = seaClass(s)
s.water.angling.stop()
say(dry === '' && race.includes('at-sea sea-race') && fish.includes('at-sea sea-fish') && seaClass(s) === '', 'the play HUD steps back for a race and a line, not on dry land', JSON.stringify([dry, race, fish]))

s.water.readBoard(0)
s.water.saveNow.jobs['angling:0'] = 2
s.water.saveNow.jobs['dive:0'] = -1
const log = renderToStaticMarkup(h(Seamanship, { j })), [fishing, , deep] = jobsOf(0)
say(log.includes(fishing.name) && log.includes('2/3') && !log.includes(deep.name) && log.includes('1 done'), 'the journal lists the side quests still open and counts the done')

const { FISHES } = g('water/species.ts'), { Board } = u('hud/Notices.tsx')
say(log.includes('night') && log.includes('live shrimp') && log.includes(`${FISHES[1].depth[0]}-${FISHES[1].depth[1]} m`), 'the log says where, when and on what an unmet fish bites')
s.location = 0
const lines = () => renderToStaticMarkup(h(Board, { sim: s })).match(/class="board-quest"/g)?.length ?? 0
const two = lines(), hud = renderToStaticMarkup(h(Board, { sim: s }))
say(two === 2 && hud.includes(fishing.name) && !hud.includes(deep.name), 'the HUD names two open sea jobs of the harbour, the started one among them', `${two}`)

console.log(fails.length ? `${fails.length} FAILED` : 'all passed')
process.exit(fails.length ? 1 : 0)
