// The per-surface direction switch of COMMON.md section 0: `data-ui-<surface>="a|b"` on a surface's root. Mockup A is the all-"a" preset, so this
// branch only ever answers "a"; the Wire phase adds the `?ui=hud:a,inventory:b` override. Lanes spread uiAttr('inventory') on their root and scope
// direction-only CSS as `[data-ui-inventory='a'] ...`.
export const SURFACES = ['title', 'hud', 'inventory', 'character', 'tooltip', 'compare', 'forge', 'vendor', 'skills', 'loot', 'stash'] as const
export type Surface = (typeof SURFACES)[number]
export const uiAttr = (surface: Surface) => ({ [`data-ui-${surface}`]: 'a' }) as Record<`data-ui-${Surface}`, 'a'>
