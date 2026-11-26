import { registerPlugin } from '@capacitor/core'
import { isAndroid } from './platform'

const formInput = registerPlugin<{ setCredentialAutofill(options: { enabled: boolean }): Promise<void> }>('PulseFormInput')
type Field = Pick<HTMLElement, 'tagName' | 'getAttribute'>
export function allowsCredentialAutofill(field: Field | null): boolean {
  if (field?.tagName !== 'INPUT') return false
  const autocomplete = (field.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/)
  if (autocomplete.includes('off')) return false
  return field.getAttribute('type')?.toLowerCase() === 'password'
    || autocomplete.some(value => ['username', 'current-password', 'new-password', 'one-time-code'].includes(value))
}

/** Ordinary editors must not inherit the password manager context from a previous login page. */
export function installCredentialAutofillPolicy() {
  if (!isAndroid) return () => {}
  let previous: boolean | undefined
  const update = (target: EventTarget | null) => {
    const field = target instanceof HTMLElement ? target : null
    const enabled = allowsCredentialAutofill(field)
    if (previous === enabled) return
    previous = enabled
    void formInput.setCredentialAutofill({ enabled }).catch(() => {})
  }
  const onFocus = (event: Event) => update(event.target)
  const onBlur = () => queueMicrotask(() => update(document.activeElement))
  update(document.activeElement)
  document.addEventListener('focusin', onFocus, true)
  document.addEventListener('focusout', onBlur, true)
  return () => { document.removeEventListener('focusin', onFocus, true); document.removeEventListener('focusout', onBlur, true) }
}
