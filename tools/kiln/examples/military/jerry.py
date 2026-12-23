import kiln as k
from mats import paint, steel


def body_mesh():
    p = k.P - (0, 0, .205)
    d = k.sd_box(p, (.172, .08, .205), .028)
    s = .7071
    d = k.both(d, (k.P.x * s + k.P.z * s) - .365, .008)                          # spout corner
    d = k.union(d, k.both(k.sd_box(p, (.178, .007, .211), .005),                 # welded seam flange
                          (k.P.x * s + k.P.z * s) - .371, .003), .002)
    q = k.mirror(k.P, 'y')
    for a, b in (((-.105, .097, .075), (.105, .097, .3)), ((-.105, .097, .3), (.105, .097, .075))):
        d = k.cut(d, k.sd_capsule(q, a, b, .027), .006)                          # pressed X on both faces
    frame = k.sd_box(q - (0, .083, .19), (.148, .008, .165), .006)
    frame = k.cut(frame, k.sd_box(q - (0, .083, .19), (.136, .03, .153), .004))
    d = k.cut(d, frame, .003)                                                    # pressed border
    return k.solid(d, ((-.19, -.1, -.01), (.19, .1, .43)), .0022)


@k.asset('jerrycan', cls='prop')
def jerrycan(col='#4b5128'):
    skin = paint(col=col, chips=.55, dirt=.55, foot=.14, rust=.6)
    bars = []
    for y in (-.048, 0, .048):
        path = [(-.125, y, .395), (-.122, y, .442), (-.108, y, .457), (.038, y, .457), (.052, y, .442), (.055, y, .395)]
        bars.append(k.tube(path, .0095, sides=8))
    handles = k.join(bars).smooth_shaded(50)
    tilt = (0, 45, 0)
    c, n = (.131, 0, .385), (.7071, 0, .7071)
    at = lambda h: tuple(c[i] + n[i] * h for i in range(3))
    neck = k.cyl(.029, .03, sides=20).at(at(.005), tilt)
    cap = k.bevel(k.cyl(.036, .02, sides=20), .003, 1).at(at(.028), tilt)
    ears = k.bevel(k.box((.018, .092, .01)), .002, 1).at(at(.03), tilt)
    lever = k.tube([at(.043), (.13, 0, .452), (.085, 0, .462)], .005, sides=6).smooth_shaded(50)
    return {'body': k.Part(body_mesh(), mat=skin, weight=1),
            'handles': k.Part(handles, mat=paint(col=col, chips=.22, dirt=.55, rust=.35, seed=4), low='same', weight=3),
            'spout': k.Part(k.join([neck, cap, ears]).smooth_shaded(40), mat=steel(col='#4a4c3a', rust=.5), low='same', density=1.4, uv='new', weight=3),
            'lever': k.Part(lever, mat=paint(col=col, chips=.25, rust=.3, seed=2), low='same', weight=3)}
