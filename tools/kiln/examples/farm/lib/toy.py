"""The one palette and the chunky shape helpers every asset of this game shares."""
import kiln as k

PALETTE = {
    'cream': '#f3e2b6', 'white': '#fbf6ea', 'red': '#d9463a', 'red_dark': '#a8322c',
    'wood': '#b9773f', 'wood_light': '#d39a58', 'wood_dark': '#7a4a2a', 'stone': '#9aa0a6',
    'stone_dark': '#767c84', 'metal': '#5b6370', 'yellow': '#f6c343', 'orange': '#ee8a2c',
    'blue': '#4aa3df', 'green': '#6cb445', 'black': '#24211f',
}


@k.material
def paint(colour, rough=.75):
    return k.Mat(base=k.hex(PALETTE[colour]), rough=rough, name=colour)


def soft(mesh, width=.02):
    """A chunky toy edge: one bevel, flat sides, the bevel takes the turn."""
    return k.smooth_shaded(k.bevel(mesh, width, 1), 60, weight='side')


def block(size, at=(0, 0, 0), rot=(0, 0, 0), bevel=.02, colour=None):
    m = soft(k.box(size), bevel).at(at, rot)
    if colour:
        m.mat = paint(colour)
    return m


def coloured(mesh, colour):
    mesh.mat = paint(colour)
    return mesh
