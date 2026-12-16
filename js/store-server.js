export function buildStoresUrl(base, modeId) {
  return `${base}/stores?mode=${encodeURIComponent(modeId)}`;
}

/** @returns {import('./stores.js?v=93d6ff6556d2').Store[] | null} */
export function parseStoresResponse(json) {
  if (json?.ok !== true || !Array.isArray(json.stores)) return null;
  const stores = [];
  for (const store of json.stores) {
    if (store === null || typeof store !== 'object' || Array.isArray(store)
      || typeof store.name !== 'string' || typeof store.region !== 'string'
      || !Array.isArray(store.categories) || !store.categories.every((value) => typeof value === 'string')
      || !Array.isArray(store.groups) || !store.groups.every((value) => typeof value === 'string')
      || !Array.isArray(store.closedDays)
      || !store.closedDays.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)
      || (store.crowd !== null && !['여유', '보통', '혼잡'].includes(store.crowd))) return null;
    stores.push({
      name: store.name,
      categories: [...store.categories],
      groups: [...store.groups],
      closedDays: [...store.closedDays],
      region: store.region,
      crowd: store.crowd,
      memo: typeof store.memo === 'string' ? store.memo : '',
      address: typeof store.address === 'string' ? store.address : '',
    });
  }
  return stores;
}

export async function fetchServerStores(url, fetchFn = fetch, { timeout = 3000 } = {}) {
  const controller = new AbortController();
  let timer;
  try {
    const deadline = new Promise((resolve) => {
      timer = setTimeout(() => {
        resolve({ ok: false, reason: 'timeout' });
        controller.abort();
      }, timeout);
    });
    const request = (async () => {
      const response = await fetchFn(url, { signal: controller.signal });
      if (response.status !== 200) return { ok: false, reason: `http-${response.status}` };
      let stores;
      try {
        stores = parseStoresResponse(await response.json());
      } catch {
        return { ok: false, reason: 'shape' };
      }
      if (stores === null) return { ok: false, reason: 'shape' };
      if (stores.length === 0) return { ok: false, reason: 'empty' };
      return { ok: true, stores };
    })();
    return await Promise.race([request, deadline]);
  } catch {
    return { ok: false, reason: 'network' };
  } finally {
    clearTimeout(timer);
  }
}
