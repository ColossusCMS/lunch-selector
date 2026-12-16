const STALE_LIMIT = 6 * 60 * 60 * 1000;
const RETRY_DELAY = 5 * 60 * 1000;

export function createCache(load, { ttl, now, onRefresh, isCurrent = () => true, staleLimit = STALE_LIMIT }) {
  const entries = new Map();
  const pending = new Map();
  const failures = new Map();
  let generation = 0;

  async function refresh(key, started) {
    try {
      const value = await load(key);
      const fresh = { value, receivedAt: now() };
      if (started === generation) {
        entries.set(key, fresh);
        failures.delete(key);
        onRefresh?.(value);
      }
      return fresh;
    } catch (error) {
      if (started === generation) failures.set(key, { error, retryAt: now() + RETRY_DELAY });
      throw error;
    } finally {
      if (started === generation) pending.delete(key);
    }
  }

  const get = async (key) => {
    const time = now();
    const entry = entries.get(key);
    const age = entry ? time - entry.receivedAt : Infinity;
    const usable = (age < ttl || (staleLimit > ttl && age <= staleLimit)) && isCurrent(entry.receivedAt, time);
    if (usable && age < ttl) return entry;

    const failure = failures.get(key);
    if (failure && time < failure.retryAt) {
      if (usable) return entry;
      throw failure.error;
    }

    if (!pending.has(key)) {
      const started = generation;
      const request = Promise.resolve().then(() => refresh(key, started));
      pending.set(key, request);
      // A stale response can return before the refresh fails.
      void request.catch(() => {});
    }
    return usable ? entry : pending.get(key);
  };
  get.clear = () => {
    generation += 1;
    entries.clear();
    pending.clear();
    failures.clear();
  };
  return get;
}
