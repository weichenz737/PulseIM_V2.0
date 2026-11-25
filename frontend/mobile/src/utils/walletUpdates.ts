export const WALLET_CHANGED_EVENT = 'pulse:wallet-changed'

export function notifyWalletChanged() {
  window.dispatchEvent(new Event(WALLET_CHANGED_EVENT))
}
