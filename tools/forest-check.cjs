// 0.20 forest sight lines: the rules that keep the hero in view under the trees. Usage: node tools/forest-check.cjs
// The fade is checked on the shader text clearLens really emits (its coverage line is run as arithmetic); the wiring by source rules.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { clearLens } = require('../src/game/materials.ts')
const read = (file) => fs.readFileSync(`${__dirname}/../src/game/${file}`, 'utf8')
let checks = 0
const ok = (pass, what) => { assert.ok(pass, what); checks++ }

// How much of a leaf pixel survives at a view depth, from the emitted GLSL
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const coverage = (range, depth) => {
  const glsl = clearLens('#include <alphatest_fragment>', range), line = /float coverage = (.*);/.exec(glsl)
  ok(line && /if \(coverage < lensPixel\) discard;/.test(glsl), 'clearLens dithers the covered pixels away')
  const body = line[1].replace('gl_FragCoord.w > 0.0 ? 1.0 / gl_FragCoord.w : 32.0', 'depth')
  return new Function('smoothstep', 'max', 'depth', 'plateNear', `return ${body}`)(smoothstep, Math.max, depth, range)
}

const flora = read('flora-runtime.ts'), village = read('village.ts'), engine = read('engine.ts'), foliage = read('foliage.ts')
const near = +/PLATE_NEAR = ([\d.]+)/.exec(flora)?.[1], crown = +/CROWN_BASE = ([\d.]+)/.exec(flora)?.[1]
ok(near >= 20, `tree plates give way at least 20 m round the camera (PLATE_NEAR ${near})`)
ok(crown >= 3.5, `a forest tree starts its leaves above the hero and the camera (CROWN_BASE ${crown})`)

// With the forest standing: a plate between the camera and the hero is gone, one at the fade's end is whole
// The fade band is 2.5 m (0.30): over 10 m the dither lay across whole mid-distance crowns and read as nets of dots
ok(coverage(near, 6) === 0 && coverage(near, near - 10) === 0 && coverage(near, near - 2.5) === 0, 'a tree plate nearer than the fade band is cut whole')
ok(coverage(near, near - 1.25) > 0.3 && coverage(near, near - 1.25) < 0.7, 'half way through the fade a plate is half there')
ok(coverage(near, near + 1) === 1, 'a tree plate past the fade is whole, so the far forest stays dense')
// Without it (the flora pack failed to load): plates stay, only the lens is kept clear
ok(coverage(1.58, 3) === 1 && coverage(1.58, 0.2) === 0, 'with no forest trees the plates only clear the lens')
ok(/clearLens\(shader\.fragmentShader, near \? 'plateNear' : 1\.58\)/.test(foliage), 'the plate shader takes its fade from the plateNear uniform')

// Wiring
ok(/const plateNear = \{ value: 1\.58 \}/.test(village), 'the fade starts at the lens')
ok(/if \(rooted\.size && wood\) wood\.plateNear\.value = PLATE_NEAR/.test(flora), 'the fade widens only once the real trees stand')
ok(/nativeGrove\([^\n]*\{ spots: forest, plateNear, bark: tx\.bark \}\)/.test(village), 'the island hands its forest spots to the flora pack')
ok(/tree\.bar = Object\.assign\(mark\(p, 0, 0, undefined, true\), \{ tree: true \}\)/.test(village), 'a forest trunk is a solid, marked barrier')
ok(/p\.bar\.r = Math\.max\(\.34, entry\.model\.trunk \* scale\)/.test(flora), 'the barrier takes the trunk radius of the tree that grew there')
ok(/w\.tree && !kept\(w\)/.test(read('lens.ts')) && /gather\(this\.things, s\.barriers, [^\n]*approachCuts\(s\.islandId\)\)\.some\(\(c\) => dist\(w, c\) < c\.r\)\)/.test(engine), 'the camera boom passes forest trunks (they fade at the lens instead) and stops only at the posts of a temple approach')
ok(/entry\.model\.trunk < \.8\b/.test(flora), 'buttress and stilt roots stay out of the walkable forest')
for (const [name, source] of [['foliage.ts', foliage], ['flora-runtime.ts', flora], ['village.ts', village]])
  ok(!/\btune\b|location\.search/.test(source), `${name}: the tuning knob is gone`)

console.log(`forest-check: ${checks} checks passed (plates fade within ${near} m, crowns from ${crown} m).`)
