import kiln as k


def painted(col, seed=0, chips=.5, dirt=.5, dust=.35, foot=.15, rust=.5, scale=1):
    """Field-painted steel: chips on edges and in patches down to steel and rust, grime in hollows, mud at the foot.
    Returns the four values of a k.Mat so that a caller can lay decals on top."""
    p = k.P * scale
    n1 = k.fbm(p * 7, detail=4, rough=.6, warp=.5, seed=seed)
    n2 = k.fbm(p * 55, detail=3, rough=.65, seed=seed + 1)
    n3 = k.fbm(p * 18, detail=5, rough=.65, warp=.3, seed=seed + 2)
    edge = k.smoothstep(.55, .68, k.curvature(.018) + (n2 - .5) * .35)
    patch = k.smoothstep(.735 - .07 * chips, .75 - .07 * chips, n3 + (n2 - .5) * .18)
    chip = k.clip(edge * k.smoothstep(.38, .56, n3) * (chips * 2) + patch, 0, 1)
    halo = k.smoothstep(.69 - .07 * chips, .75 - .07 * chips, n3 + (n2 - .5) * .18)
    coat = k.mix(k.hex(col) * .72, k.hex(col) * 1.25, n1)
    coat = k.mix(coat, k.hex('#8a8667'), halo * .35)                      # faded paint around a flake
    steel = k.mix(k.hex('#55524e'), k.hex('#8b8780'), k.smoothstep(.4, .65, n2))
    brown = k.mix(k.hex('#4a2817'), k.hex('#8a4a22'), n2)
    rusty = k.smoothstep(.45, .6, k.fbm(p * 30, detail=3, seed=seed + 3) + (rust - .5))
    under = k.mix(steel, brown, rusty)
    base = k.mix(coat, under, chip)
    metal = chip * (1 - rusty)
    rough = k.mix(.52 + .18 * n1, k.mix(.34, .8, rusty), chip)

    streak = k.smoothstep(.56, .74, k.fbm(p * (38, 38, 2.5), detail=3, seed=seed + 4))
    base = k.mix(base, k.hex('#4d3320'), streak * rust * .45 * k.smoothstep(.3, .6, n1))
    hollow = 1 - k.ao(.035)
    grime = k.clip(k.smoothstep(.12, .55, hollow + (n3 - .5) * .5) * dirt * 1.4, 0, 1)
    base = k.mix(base, k.hex('#2a2116'), grime * .75)
    mud = k.smoothstep(.45, .62, (1 - k.height(0, foot)) * .55 + (n3 - .5) * .9 + (n2 - .5) * .3 + .2) \
        * (1 - k.height(foot * .6, foot * 1.6)) * dirt
    up = k.smoothstep(.55, .98, k.N.z) * k.smoothstep(.38, .68, n1 + (n2 - .5) * .5) * dust
    soil = k.clip(mud * 1.3 + up, 0, 1)
    base = k.mix(base, k.mix(k.hex('#6e5c40'), k.hex('#97845f'), n2), soil * .85)
    rough = k.mix(rough, .93, k.clip(soil + grime * .6, 0, 1))
    metal = metal * (1 - soil) * (1 - grime * .7)
    height = -.0005 * chip + .00012 * n2 + .0007 * soil * n2
    return base, rough, metal, height


@k.material
def paint(col='#4b5128', seed=0, chips=.5, dirt=.5, dust=.35, foot=.15, rust=.5):
    base, rough, metal, height = painted(col, seed, chips, dirt, dust, foot, rust)
    return k.Mat(base=base, rough=rough, metal=metal, height=height)


@k.material
def steel(col='#3c3b38', seed=0, rust=.35, dirt=.5):
    """Dark parkerised steel, bright on the edges."""
    p = k.P
    n1 = k.fbm(p * 20, detail=4, rough=.6, warp=.4, seed=seed)
    n2 = k.fbm(p * 90, detail=2, seed=seed + 1)
    edge = k.smoothstep(.55, .75, k.curvature(.006) + (n2 - .5) * .5)
    rusty = k.smoothstep(.56, .68, n1 + (rust - .4) * .3 + (n2 - .5) * .25)
    base = k.mix(k.hex(col) * .75, k.hex(col) * 1.3, n1)
    base = k.mix(base, k.mix(k.hex('#4a2a18'), k.hex('#7d4523'), n2), rusty)
    base = k.mix(base, k.hex('#a5a29a'), edge * .85)
    hollow = k.smoothstep(.15, .6, 1 - k.ao(.02)) * dirt
    base = k.mix(base, k.hex('#241d15'), hollow * .7)
    metal = k.clip(1 - rusty * .9 - hollow * .6, 0, 1)
    rough = k.mix(.42 + .2 * n1 - .15 * edge, .82, k.clip(rusty + hollow, 0, 1))
    return k.Mat(base=base, rough=rough, metal=metal, height=.0001 * n2 - .0002 * rusty)


@k.material
def rubber(col='#181816', dirt=.5, seed=0):
    n = k.fbm(k.P * 60, detail=3, seed=seed)
    dust = k.smoothstep(.45, .8, k.fbm(k.P * 12, detail=4, seed=seed + 1) + (1 - k.ao(.015)) * .35) * dirt
    return k.Mat(base=k.mix(k.hex(col), k.hex('#5e5340'), dust * .55),
                 rough=.55 + .35 * dust + .1 * n, height=.00012 * n)
