import { useSyncExternalStore } from 'react'

const cache = new Map<string, string>()
const memoryOnly = new Set<string>()
function read(key: string) {
  try {
    if (!memoryOnly.has(key)) return localStorage.getItem(key)
  } catch { /* Storage can be disabled in private browsing. */ }
  return cache.get(key) ?? null
}

function subscribe(notify: () => void) {
  window.addEventListener('storage', notify)
  window.addEventListener('appsbases-change', notify)
  return () => {
    window.removeEventListener('storage', notify)
    window.removeEventListener('appsbases-change', notify)
  }
}

export function useSaved<T>(name: string, initial: T) {
  const key = 'appsbases.v1.' + name
  const raw = useSyncExternalStore(subscribe, () => read(key))
  function decode(value: string | null): T {
    if (value !== null) {
      try { return JSON.parse(value) as T } catch { /* Recover from incomplete data. */ }
    }
    return initial
  }
  function save(update: (previous: T) => T) {
    const next = JSON.stringify(update(decode(read(key))))
    cache.set(key, next)
    try { localStorage.setItem(key, next); memoryOnly.delete(key) }
    catch { memoryOnly.add(key) }
    window.dispatchEvent(new Event('appsbases-change'))
  }
  return [decode(raw), save] as const
}

export function useTemporaryStorage() {
  return useSyncExternalStore(subscribe, () => memoryOnly.size > 0)
}
