// Per-surface a/b switch (COMMON.md section 0): spread on the .campaign-theme root. Mockup B defaults every surface to "b".
// Lane CSS is scoped `.campaign-theme[data-ui-<surface>='b'] ...` so any a/b mix stays legal. The ?ui= query and the dev switch come in Wire.
export const UI_SURFACES = ['title', 'hud', 'inventory', 'character', 'tooltip', 'compare', 'forge', 'vendor', 'skills', 'loot', 'stash'] as const
export type UiSurface = (typeof UI_SURFACES)[number]
export type UiChoice = 'a' | 'b'
export const UI_ATTRS_B = Object.fromEntries(UI_SURFACES.map((s) => [`data-ui-${s}`, 'b'])) as Record<`data-ui-${UiSurface}`, UiChoice>
