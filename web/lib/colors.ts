// One color per launchpad, the same in every view. Colors follow the ENTITY, never its rank or the set on screen.
// Palette: dataviz reference categorical slots 1–8 (validated: slots 1–6 pass light and dark; light-mode contrast relief =
// legend + table with swatches). CSS variables --lp-1 … --lp-8 hold the light/dark steps (app/globals.css).
export const LAUNCHPAD_ORDER = ["pump-fun", "meteora-dbc", "raydium-launchlab", "letsbonk-fun", "stonkfun", "bags-fm"] as const;
const SLOTS = 8;

/** Slot 1..8. Known launchpads get fixed slots 1..6; any other name gets a slot derived from the name alone. */
export function slotOf(launchpad: string): number {
  const i = (LAUNCHPAD_ORDER as readonly string[]).indexOf(launchpad);
  if (i >= 0) return i + 1;
  let h = 0;
  for (const ch of launchpad) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return 7 + (h % (SLOTS - 6)); // unknown names: slots 7–8
}

export const colorOf = (launchpad: string): string => `var(--lp-${slotOf(launchpad)})`;
