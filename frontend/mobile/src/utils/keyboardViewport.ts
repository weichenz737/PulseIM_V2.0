/** Native IME height is relative to the closed baseline, not the already
 * resized viewport. Compare visible boundaries instead of subtracting twice. */
export function keyboardVisibleHeight(layout: number, visual: number, base: number, keyboard: number, nativeBoundary = 0): number {
  const limits = [layout, visual].filter(value => Number.isFinite(value) && value > 0)
  if (nativeBoundary > 0) limits.push(nativeBoundary)
  if (keyboard > 0 && base > keyboard) limits.push(base - keyboard)
  return Math.max(1, Math.floor(Math.min(...limits)))
}
