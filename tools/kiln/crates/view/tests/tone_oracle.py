"""Prints the reference values in src/tests.rs: the tone curves of three.js in double precision, matrices read from its shader chunk.
python tone_oracle.py .../three/src/renderers/shaders/ShaderChunk/tonemapping_pars_fragment.glsl.js"""
import math, re, sys

text = open(sys.argv[1], encoding='utf8').read().replace('- ', '-')
def mats(part): return [[[float(x) for x in re.findall(r'-?\d+\.\d+', v)] for v in re.findall(r'vec3\(([^)]*)\)', m)] for m in re.findall(r'mat3\((.*?)\n\s*\);', part, re.S)]
def after(name): return text[text.index(name):]
def mul(m, c): return [sum(m[j][i] * c[j] for j in range(3)) for i in range(3)]
def clamp(c): return [min(max(x, 0), 1) for x in c]
aces_in, aces_out = mats(after('vec3 ACESFilmicToneMapping'))[:2]
to_srgb, to_2020 = mats(after('LINEAR_REC2020_TO_LINEAR_SRGB'))[:2]
inset, outset = mats(after('vec3 AgXToneMapping'))[:2]
def aces(c): return clamp(mul(aces_out, [(v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081) for v in mul(aces_in, [x / 0.6 for x in c])]))
def agx(c):
    x = clamp([(math.log2(max(v, 1e-10)) + 12.47393) / (4.026069 + 12.47393) for v in mul(inset, mul(to_2020, c))])
    x = [15.5 * v**6 - 40.14 * v**5 + 31.96 * v**4 - 6.868 * v**3 + 0.4298 * v**2 + 0.1191 * v - 0.00232 for v in x]
    return clamp(mul(to_srgb, [max(v, 0) ** 2.2 for v in mul(outset, x)]))
for name, f in ('Aces', aces), ('Agx', agx):
    for c in (0.18, 0.18, 0.18), (1.0, 0.4, 0.1), (0.02, 0.3, 4.0): print(f"    (Tone::{name}, {list(c)}, [{', '.join('%.6f' % v for v in f(c))}]),")
