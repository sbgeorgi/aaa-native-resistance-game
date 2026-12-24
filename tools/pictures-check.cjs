// Picture picks of 0.31: ground colour and anisotropy on Balanced, temple paving without ruled lines, sharp hut pictures.
const fs = require('node:fs'), assert = require('node:assert/strict'), path = require('node:path')
const root = process.argv[2] || path.join(__dirname, '..') // another checkout can be named, to see the check fail there
const read = (f) => fs.readFileSync(path.join(root, 'src/game', f), 'utf8')
let checks = 0
const ok = (pass, what) => { assert.ok(pass, what); checks++ }
const land = read('land-scans.ts'), paving = read('temple-approach.ts'), huts = read('props-village.ts'), flora = read('flora-runtime.ts')

ok(/const size = 1536,/.test(land), 'the ground colour is 1536 px whenever scans load (Balanced and Cinematic)')
ok(/Math\.min\(fine \? 16 : 8,/.test(land), 'ground anisotropy: 16 on Cinematic, 8 on Balanced')
ok(/map\.anisotropy = compact \? 4 : 8/.test(flora) && /trunk\.anisotropy = compact \? 6 : 8/.test(flora), 'leaves and trunks: 8 on a desktop')
ok(/uv\.setXY\(k, v\.getX\(k\) \/ 2, v\.getZ\(k\) \/ 2\)/.test(paving), 'slabs are laid by world position: the stone runs on across them')
ok(/g\.setIndex\(Array\.from\(g\.index!\.array\.slice\(top\.start/.test(paving), 'flagstones keep their top face alone')
ok(/at\(x, side \? z : z \+ 0\.59\)/.test(paving), 'the middle row breaks joint')
ok(/if \(t instanceof T\.Texture\) t\.anisotropy = compact \? 2 : 8/.test(read('assets.ts')), 'glTF pictures are filtered at a slant')
// the side slabs' inner edge stays under the middle row (half width 0.64, jitter 0.03), so no ground shows through
const inner = /inner = ([\d.]+) - ([\d.]+) \*/.exec(paving)
ok(inner && +inner[1] <= 0.57 && +inner[2] > 0.1, 'the side slabs reach in by their own amounts, never short of the middle row')
ok(/t\.anisotropy = assets\.compact \? 2 : 8; t\.needsUpdate/.test(huts) && !/if \(kind === 'cane'\) for/.test(huts), 'every hut picture is filtered at a slant')
ok(/strands: !assets\.compact/.test(huts), 'thatch gets its finer strands, not on phones')
console.log(`pictures-check: ${checks} checks passed`)
