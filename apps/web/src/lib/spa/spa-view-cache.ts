'use client';

/**
 * Lightweight in-memory stale-while-revalidate cache for Spa views.
 * Makes repeat tab/route switches render real data at 0ms with zero spinner
 * while background revalidation keeps numbers fresh.
 */
type CacheEntry<T> = {
  data: T;
  updatedAt: number;
};

const store = new Map<string, CacheEntry<unknown>>();
const MAX_ENTRIES = 60;

export function getSpaViewCache<T>(key: string, maxAgeMs = 5 * 60_000): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() - entry.updatedAt > maxAgeMs) {
    store.delete(key);
    return null;
  }
  return entry.data as T;
}

export function setSpaViewCache<T>(key: string, data: T): void {
  if (store.size >= MAX_ENTRIES && !store.has(key)) {
    const oldestKey = store.keys().next().value;
    if (oldestKey !== undefined) store.delete(oldestKey);
  }
  store.set(key, { data, updatedAt: Date.now() });
}

export function clearSpaViewCache(prefix?: string): void {
  if (!prefix) {
    store.clear();
    return;
  }
  for (const key of Array.from(store.keys())) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}
