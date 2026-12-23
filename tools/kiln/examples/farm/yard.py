"""Proof that the kit snaps: a run assembled from the finished files, each piece placed on the socket of the one before."""
import kiln as k
import numpy as np


@k.asset('yard', cls='prop', tris=20000, size=1024)
def yard():
    nodes, at, turn = {}, np.zeros(3), 0.0
    for i, name in enumerate(['straight', 'gate', 'corner', 'straight', 'post']):
        s = k.load(f'build/fence-{name}.glb')
        a = np.radians(turn)
        R = np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]])
        nxt = None
        for n in s.nodes:
            if n.name == 'snap_b':
                nxt = (at + R @ n.at, turn + (90 if name == 'corner' else 0))
            elif n.mesh is not None:
                nodes[f'{i}-{n.name}'] = k.Part(n.mesh, at=tuple(at + R @ n.at), rot=(0, 0, turn), low='same')
        k.log(name, 'at', at.round(3), 'turn', turn, 'snap', None if nxt is None else nxt[0].round(3))
        if nxt:
            at, turn = nxt
    return nodes
