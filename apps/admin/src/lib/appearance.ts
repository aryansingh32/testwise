import { useSyncExternalStore } from 'react';

export type AppearanceMode = 'light' | 'dark' | 'system';
const KEY = 'testwise-admin-appearance';
const listeners = new Set<() => void>();
let mode: AppearanceMode = readMode();

function readMode(): AppearanceMode {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch { return 'system'; }
}

function apply() {
  const dark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  listeners.forEach((listener) => listener());
}

if (typeof window !== 'undefined') {
  apply();
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', apply);
  window.addEventListener('storage', (event) => { if (event.key === KEY) { mode = readMode(); apply(); } });
}

export function setAppearance(next: AppearanceMode) {
  mode = next;
  try { localStorage.setItem(KEY, next); } catch { /* preference remains active in memory */ }
  apply();
}

export function useAppearance() {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => mode, () => 'system' as AppearanceMode);
}
