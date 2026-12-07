/** Native IME height is relative to the closed baseline, not the already
 * resized viewport. Compare visible boundaries instead of subtracting twice. */
export function keyboardVisibleHeight(layout: number, visual: number, base: number, keyboard: number, nativeBoundary = 0): number {
  const limits = [layout, visual].filter(value => Number.isFinite(value) && value > 0)
  if (nativeBoundary > 0) limits.push(nativeBoundary)
  if (keyboard > 0 && base > keyboard) limits.push(base - keyboard)
  return Math.max(1, Math.floor(Math.min(...limits)))
}

/** IME hide callbacks can be lost while Android detaches the app window. */
export function clearKeyboardViewport(root: HTMLElement): void {
  root.classList.remove('native-keyboard-open', 'pulse-keyboard-open')
  root.style.setProperty('--pulse-keyboard-height', '0px')
  root.style.setProperty('--pulse-keyboard-offset', '0px')
  root.style.removeProperty('--pulse-native-visible-height')
  root.style.removeProperty('--pulse-viewport-height')
  // Keep the closed-keyboard baseline until the real window bounds return.
}
