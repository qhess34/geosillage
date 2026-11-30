import { useSyncExternalStore } from 'react'

// Requests that are not jobs (sync, GPX…) but must show in the status bar (JobBar): counter + label
let count = 0
let label = ''
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

export function setBusy(on: boolean, text = '') {
  count = Math.max(0, count + (on ? 1 : -1))
  if (on) label = text
  emit()
}
export function useBusy(): string | null {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => (count > 0 ? label || ' ' : null),
  )
}
