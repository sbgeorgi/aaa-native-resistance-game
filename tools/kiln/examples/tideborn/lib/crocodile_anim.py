"""The crocodile's six clips: analytic two-bone IK in armature axes (feet planted in stance), keyed as turns per bone.
A pose is {bone: world turn D from rest} and {bone: posed head}; turns compose down the chain like the file's rotations."""
import math

import numpy as np

from crocodile_model import LEGS, smooth, unit

FPS = 30        # frames are keyed at this rate
PLAY = 24       # and played at this one: the shipped file's clips run at Blender's default, 1.25x as long as keyed
BODY = ('Spine', 'Chest', 'Neck', 'Head', 'Jaw', 'Tail1', 'Tail2', 'Tail3', 'Tail4', 'Tail5')
I3 = np.eye(3)


def E(yaw=0.0, pitch=0.0, roll=0.0):
    """Rz(yaw) Rx(pitch) Ry(roll), radians. +yaw turns the snout to the animal's left, +pitch dips a forward bone."""
    cz, sz, cx, sx, cy, sy = math.cos(yaw), math.sin(yaw), math.cos(pitch), math.sin(pitch), math.cos(roll), math.sin(roll)
    return (np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1.0]]) @ np.array([[1.0, 0, 0], [0, cx, -sx], [0, sx, cx]])
            @ np.array([[cy, 0, sy], [0, 1.0, 0], [-sy, 0, cy]]))


def arc(a, b):
    """The shortest turn taking direction a to direction b."""
    a, b = unit(a), unit(b)
    x, y, z = np.cross(a, b)
    K = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return I3 + K + K @ K / (1 + float(a @ b))


def quat(m):
    """(x, y, z, w) of a turn matrix."""
    t = m[0, 0] + m[1, 1] + m[2, 2]
    if t > 0:
        s = 2 * math.sqrt(t + 1)
        return ((m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s, s / 4)
    i = max(range(3), key=lambda c: m[c, c])
    j, c = (i + 1) % 3, (i + 2) % 3
    s = 2 * math.sqrt(1 + m[i, i] - m[j, j] - m[c, c])
    q = [0.0] * 3
    q[i], q[j], q[c] = s / 4, (m[j, i] + m[i, j]) / s, (m[c, i] + m[i, c]) / s
    return (q[0], q[1], q[2], (m[c, j] - m[j, c]) / s)


def knots(u, pts):
    """Cosine interpolation through [(u, value), ...]."""
    for (u0, a), (u1, b) in zip(pts, pts[1:]):
        if u <= u1:
            t = 0.0 if u1 == u0 else (u - u0) / (u1 - u0)
            return a + (b - a) * (0.5 - 0.5 * math.cos(math.pi * min(max(t, 0.0), 1.0)))
    return pts[-1][1]


class Clips:
    def __init__(self, bones, J):
        self.J = J
        self.head = {b: v[0] for b, v in bones.items()}
        self.tail = {b: v[1] for b, v in bones.items()}
        self.par = {b: v[2] for b, v in bones.items()}
        self.W0, self.pole, self.lat, self.sh = {}, {}, {}, {}
        for leg in LEGS:
            S, Ej, W = (self.head[leg + s] for s in ('Upper', 'Lower', 'Foot'))
            u = unit(W - S)
            self.W0[leg] = W
            self.pole[leg] = unit((Ej - S) - u * ((Ej - S) @ u))
            self.lat[leg], self.sh[leg] = abs(W[0]), abs(S[0])
        self.walk_narrow = 0.8
        self.walk_raise = 0.2 - J['belly']      # high walk: belly clear of the ground
        self.lie = -(J['belly'] - 0.015)        # body lowered onto the belly (basking)
        self.alpha = math.atan2(J['gtip'], J['yhinge'] - J['ytip'])  # rest gape
        self.idle_droop = [0.08, 0.07, 0.05, 0.03, 0.0]
        self.walk_droop = [0.06, 0.06, 0.05, 0.04, 0.02]
        self.clips, self.stats, self.reach = {}, {}, 0.0

    def solve(self, z=0.0, hyaw=0.0, hpitch=0.0, hroll=0.0, rot=None, feet=None, off=None, body=None, piv=None):
        """(D, p) per bone for one frame. feet = {leg: (ankle, foot turn)}."""
        H, rot = self.head, rot or {}
        off = np.array([0.0, 0.0, z]) if off is None else off
        body = E(hyaw, hpitch, hroll) if body is None else body
        piv = H['Hips'] if piv is None else piv
        D, p = {'Hips': body}, {'Hips': off + piv + body @ (H['Hips'] - piv)}

        def hang(n):
            a = self.par[n]
            return p[a] + D[a] @ (H[n] - H[a])
        for n in BODY:
            p[n] = hang(n)
            D[n] = D[self.par[n]] @ rot.get(n, I3)
        for leg in LEGS:
            U, L, F = leg + 'Upper', leg + 'Lower', leg + 'Foot'
            S, Dp = hang(U), D[self.par[U]]
            W, frot = feet[leg]
            l1, l2 = np.linalg.norm(H[L] - H[U]), np.linalg.norm(H[F] - H[L])
            d = np.linalg.norm(W - S)
            u = (W - S) / d
            self.reach = max(self.reach, float(d / (l1 + l2)))
            d = min(max(d, abs(l1 - l2) * 1.05), (l1 + l2) * 0.999)
            a = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
            v = Dp @ self.pole[leg]
            v = unit(v - u * (v @ u))
            Ej = S + u * a + v * math.sqrt(max(l1 * l1 - a * a, 0.0))
            p[U] = S
            D[U] = arc(Dp @ (H[L] - H[U]), Ej - S) @ Dp
            p[L] = S + D[U] @ (H[L] - H[U])
            D[L] = arc(D[U] @ (H[F] - H[L]), S + u * d - p[L]) @ D[U]
            p[F] = p[L] + D[L] @ (H[F] - H[L])
            D[F] = frot
        return D, p

    def pose(self, D, p):
        """What a kiln clip function returns: each bone's turn under its parent, and the root's offset."""
        out = {}
        for n, a in self.par.items():
            out[n] = {'rot': quat(D[n] if a is None else D[a].T @ D[n])}
        out['Hips']['at'] = tuple(p['Hips'] - self.head['Hips'])
        return out

    def key(self, name, frames):
        k_reach, self.reach = self.reach, 0.0
        if name != 'death' and k_reach > 0.999:
            raise RuntimeError(f'clip {name}: a foot target is out of reach (reach {k_reach:.3f}), the foot would slide')
        self.clips[name] = frames

    # ---------- the clips ----------

    def base_foot(self, leg, narrow):
        """Neutral stance foot: rest height, under the girdle fore-aft, pulled in toward the body by `narrow`."""
        side = 1 if leg.endswith('L') else -1
        y = self.head[leg + 'Upper'][1] + (-0.04 if leg.startswith('Front') else 0.03)
        return np.array([side * (self.sh[leg] + (self.lat[leg] - self.sh[leg]) * narrow), y, self.W0[leg][2]])

    def jaw(self, close):
        """close: 0 = rest gape, 1 = shut. Never fully shut (teeth would cross)."""
        return E(pitch=-min(close, 0.8) * self.alpha)

    def stance(self):
        return {leg: (self.base_foot(leg, self.walk_narrow), I3) for leg in LEGS}

    def gait(self, name, T, duty, speed, lift, raise_, narrow, amp, tail_amp, head_keep, bob):
        """Diagonal-pair walk/trot: FL with HR, FR with HL. In place; stance feet move back at `speed`."""
        n = round(T * FPS)
        S = speed * duty * T
        ph = {'FrontL': 0.0, 'HindR': 0.04, 'FrontR': 0.5, 'HindL': 0.54}
        frames = []
        for f in range(n + 1):
            t = f / n
            c = math.cos(2 * math.pi * (t + 0.5))       # +1 when HindL touches down (left hip forward)
            c2 = math.cos(2 * math.pi * (t + 0.5) - 0.9)
            feet = {}
            for leg in LEGS:
                p = (t + ph[leg]) % 1.0
                if p < duty:
                    y, zz, pit = -S / 2 + S * p / duty, 0.0, 0.0
                else:
                    q = (p - duty) / (1 - duty)
                    y = S / 2 - S * float(smooth(q, 0, 1))
                    zz = lift * math.sin(math.pi * q)
                    pit = 0.35 * math.sin(math.pi * q)
                hind = leg.startswith('Hind')
                yawf = -amp * c if hind else amp * 0.8 * c
                feet[leg] = (self.base_foot(leg, narrow) + np.array([0, y, zz]), E(yaw=yawf * 0.5, pitch=-pit if hind else pit))
            rot = {'Spine': E(yaw=amp * c), 'Chest': E(yaw=amp * 0.8 * c),
                   'Neck': E(yaw=-amp * 0.8 * c * head_keep, pitch=0.03), 'Head': E(yaw=-amp * 0.3 * c * head_keep),
                   'Jaw': self.jaw(0.55)}
            for i in range(5):
                rot[f'Tail{i + 1}'] = E(yaw=tail_amp * (0.6 + 0.25 * i) * math.cos(2 * math.pi * (t + 0.5) - 0.9 - 0.75 * (i + 1)),
                                        pitch=-self.walk_droop[i])
            frames.append(self.solve(z=raise_ + bob * math.cos(4 * math.pi * t), hyaw=-amp * c, hroll=0.025 * c2, rot=rot, feet=feet))
        self.stats[name] = speed
        self.key(name, frames)

    def idle(self):
        n = 4 * FPS
        frames = []
        for f in range(n + 1):
            t = f / n
            br = math.sin(2 * math.pi * t)
            rot = {'Spine': E(pitch=0.006 * br), 'Chest': E(pitch=-0.01 * br),
                   'Neck': E(yaw=0.035 * math.sin(2 * math.pi * t + 1), pitch=-0.03),
                   'Head': E(pitch=0.01 * br), 'Jaw': self.jaw(-0.03 * (1 + math.sin(2 * math.pi * 2 * t)))}
            for i in range(5):
                rot[f'Tail{i + 1}'] = E(yaw=0.02 * (i + 1) * math.sin(2 * math.pi * t - 0.5 * i), pitch=-self.idle_droop[i])
            frames.append(self.solve(z=self.lie + 0.006 * br, rot=rot, feet={leg: (self.W0[leg], I3) for leg in LEGS}))
        self.key('idle', frames)

    def attack(self):
        n = round(1.2 * FPS)
        frames, zs, closes, ffz = [], [], [], []
        for f in range(n + 1):
            u = f / n
            z = self.walk_raise + knots(u, [(0, 0), (0.4, -0.11), (0.62, 0.06), (0.8, 0.0), (1, 0)])
            hp = knots(u, [(0, 0), (0.4, 0.07), (0.62, -0.12), (0.8, 0.05), (1, 0)])
            coil = knots(u, [(0, 0), (0.4, 1), (0.66, -0.8), (0.85, 0.2), (1, 0)])
            neck = knots(u, [(0, 0), (0.4, -0.06), (0.66, -0.26), (0.8, 0.14), (1, 0)])
            shake = 0.22 * math.sin(2 * math.pi * 2.5 * max(u - 0.8, 0) / 0.2) * (u > 0.8) * (1 - u) / 0.2
            close = knots(u, [(0, 0.55), (0.3, 0.1), (0.4, -0.35), (0.74, -0.5), (0.8, 0.8), (0.9, 0.8), (1, 0.55)])
            rot = {'Spine': E(yaw=-0.12 * coil, pitch=-0.3 * hp), 'Chest': E(yaw=-0.08 * coil, pitch=-0.3 * hp),
                   'Neck': E(pitch=neck, yaw=shake), 'Head': E(pitch=0.4 * neck), 'Jaw': self.jaw(close)}
            for i in range(5):
                rot[f'Tail{i + 1}'] = E(yaw=0.16 * coil * (0.6 + 0.3 * i), pitch=-self.walk_droop[i])
            feet = {}
            for leg in LEGS:
                if leg.startswith('Hind'):
                    y = knots(u, [(0, 0), (0.45, 0), (0.66, 0.17), (0.8, 0.17), (1, 0)])
                    zz = knots(u, [(0, 0), (0.55, 0), (0.7, 0.05), (0.8, 0.0), (0.9, 0.06), (1, 0)])
                else:
                    y = knots(u, [(0, 0), (0.45, 0), (0.62, -0.08), (0.8, -0.18), (1, 0)])
                    zz = knots(u, [(0, 0), (0.45, 0), (0.62, 0.11), (0.8, 0.0), (0.9, 0.05), (1, 0)])
                feet[leg] = (self.base_foot(leg, self.walk_narrow) + np.array([0, y, zz]), I3)
            frames.append(self.solve(z=z, hpitch=hp, hyaw=0.1 * coil, rot=rot, feet=feet))
            zs.append(z)
            closes.append(close)
            ffz.append(feet['FrontL'][0][2] - self.W0['FrontL'][2])
        # measured, not assumed: crouch = lowest body before the lunge, land = first front-foot touchdown after it
        crouch = int(np.argmin(zs[:round(0.6 * n)]))
        peak = crouch + int(np.argmax(ffz[crouch:]))
        land = next(f for f in range(peak, n + 1) if ffz[f] < 1e-3)
        hips = np.array([p['Hips'] for _, p in frames])
        self.stats['attack'] = {'crouch': round(crouch / n, 3), 'land': round(land / n, 3),
                                'travel': round(float(np.linalg.norm(hips[-1, :2] - hips[0, :2])), 3),
                                'peak': round(float((hips[:, 2] - hips[0, 2]).max()), 3)}
        self.key('attack', frames)

    def hit(self):
        n = round(0.5 * FPS)
        frames = []
        for f in range(n + 1):
            u = f / n
            i = knots(u, [(0, 0), (0.22, 1), (1, 0)])
            j = knots(u, [(0, 0), (0.35, 1), (1, 0)])
            rot = {'Spine': E(yaw=-0.08 * i), 'Chest': E(yaw=-0.06 * i, pitch=-0.05 * i), 'Neck': E(pitch=-0.24 * i, yaw=0.12 * i),
                   'Head': E(pitch=-0.1 * i, yaw=0.1 * i), 'Jaw': self.jaw(0.55 - 0.9 * i)}
            for t in range(5):
                rot[f'Tail{t + 1}'] = E(yaw=0.12 * j * (1 + 0.4 * t) * math.cos(0.8 * t), pitch=-self.walk_droop[t])
            frames.append(self.solve(z=self.walk_raise - 0.035 * i, hyaw=0.08 * i, hroll=0.1 * i, rot=rot, feet=self.stance()))
        self.key('hit', frames)

    def death(self):
        n = round(1.7 * FPS)
        J = self.J
        a_half = 0.5 * (self.lat['HindL'] + self.sh['HindL']) * 0.55
        b_half = 0.5 * (J['back'] - J['belly'])
        zc0 = 0.5 * (J['back'] + J['belly'])
        piv = np.array([0, 0.5 * (J['ysh'] + J['yhip']), zc0])
        frames = []
        for f in range(n + 1):
            u = f / n
            th = math.pi * float(smooth(u, 0.18, 0.72))
            g = float(smooth(u, 0.1, 0.4))
            sup = math.sqrt((b_half * math.cos(th)) ** 2 + (a_half * math.sin(th)) ** 2) + 0.01
            zcen = (1 - g) * (zc0 + self.walk_raise) + g * sup
            off = np.array([0.3 * float(smooth(u, 0.2, 0.75)), 0, zcen - zc0 + 0.04 * math.sin(math.pi * min(u / 0.2, 1))])
            body = E(roll=th, yaw=0.12 * g)
            thr = knots(u, [(0, 0), (0.12, 1), (0.3, 0.4), (1, 0)])
            limp = float(smooth(u, 0.25, 0.9))
            rot = {'Spine': E(yaw=0.1 * thr), 'Chest': E(yaw=-0.1 * thr), 'Neck': E(pitch=-0.35 * thr - 0.2 * limp, yaw=0.15 * limp),
                   'Head': E(pitch=-0.12 * limp), 'Jaw': self.jaw(0.55 - 1.0 * thr - 0.2 * limp)}
            for i in range(5):
                rot[f'Tail{i + 1}'] = E(yaw=0.25 * thr * math.cos(i) + 0.08 * limp,
                                        pitch=-self.walk_droop[i] * (1 - limp) + 0.07 * limp)
            # legs: from the walk stance to limp, folded toward the belly, carried with the body as it rolls
            feet = {}
            for leg in LEGS:
                st = self.base_foot(leg, self.walk_narrow) - np.array([0, 0, self.walk_raise])
                s = 1 if leg.endswith('L') else -1
                fold = self.W0[leg] + np.array([-s * 0.12, 0.05 if leg.startswith('Front') else -0.05, 0.16])
                feet[leg] = (off + piv + body @ (st + (fold - st) * limp - piv), body)
            frames.append(self.solve(rot=rot, off=off, body=body, piv=piv, feet=feet))
        self.key('death', frames)


def make_clips(bones, J):
    C = Clips(bones, J)
    C.idle()
    C.gait('walk', T=0.56, duty=0.55, speed=1.68, lift=0.07, raise_=C.walk_raise, narrow=C.walk_narrow, amp=0.11,
           tail_amp=0.13, head_keep=0.8, bob=0.008)
    C.gait('run', T=0.4, duty=0.4, speed=3.5, lift=0.1, raise_=C.walk_raise + 0.03, narrow=C.walk_narrow, amp=0.16,
           tail_amp=0.2, head_keep=0.9, bob=0.014)
    C.attack()
    C.hit()
    C.death()
    return C
