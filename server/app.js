import { createCache } from './cache.js';
import { buildRecommendation, readPick, readRegions, seoulDate } from './reco.js';
import { STORE_KINDS, dbRowsToStores } from './stores.js';
import { dbRowsToNotices, publicNotices } from './notices.js';

const STORE_TTL = 5 * 60 * 1000;
const NOTICE_TTL = 5 * 60 * 1000;
const RECO_TTL = 5 * 60 * 1000;
const REGION_WARNING_LIMIT = 200;

function send(response, status, body) {
  response.writeHead(status);
  response.end(body === undefined ? undefined : JSON.stringify(body));
}

const failure = (reason) => ({ ok: false, reason });

function dbErrorLabel(error, fallback) {
  return typeof error?.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.code)
    ? error.code : fallback;
}

export function createApp({
  config, now = Date.now, fetchFn = fetch, logger = console, readStoreRows, readNoticeRows, recoTimeout = 3000,
}) {
  const { allowedOrigins } = config;
  let getStores = null;
  let storeHealth;
  if (typeof readStoreRows === 'function') {
    storeHealth = {
      lunch: { count: null, loadedAt: null, error: null },
      cafe: { count: null, loadedAt: null, error: null },
    };
    getStores = createCache(async (mode) => {
      try {
        const stores = dbRowsToStores(await readStoreRows(STORE_KINDS[mode]));
        storeHealth[mode] = { count: stores.length, loadedAt: new Date(now()).toISOString(), error: null };
        return stores;
      } catch (error) {
        const label = dbErrorLabel(error, 'store-read-failed');
        storeHealth[mode].error = label;
        let message = String(error?.message ?? error);
        const password = config.db?.password;
        if (typeof password === 'string' && password !== '') message = message.replaceAll(password, '***');
        message = message.replace(/\p{Cc}/gu, ' ').slice(0, 200);
        const line = `[stores] ${mode} 읽기 실패: ${label} ${message}`;
        try { logger.error?.(line); } catch { /* 로그 실패는 무시한다. */ }
        throw error;
      }
    }, { ttl: STORE_TTL, now });
  }
  let getNotices = null;
  let noticeHealth;
  if (typeof readNoticeRows === 'function') {
    noticeHealth = { count: null, loadedAt: null, error: null };
    getNotices = createCache(async () => {
      try {
        const notices = publicNotices(dbRowsToNotices(await readNoticeRows()), seoulDate(now()));
        Object.assign(noticeHealth, { count: notices.length, loadedAt: new Date(now()).toISOString(), error: null });
        return notices;
      } catch (error) {
        const label = dbErrorLabel(error, 'notice-read-failed');
        noticeHealth.error = label;
        let message = String(error?.message ?? error);
        const password = config.db?.password;
        if (typeof password === 'string' && password !== '') message = message.replaceAll(password, '***');
        message = message.replace(/\p{Cc}/gu, ' ').slice(0, 200);
        const line = `[notices] 읽기 실패: ${label} ${message}`;
        try { logger.error?.(line); } catch { /* 로그 실패는 무시한다. */ }
        throw error;
      }
    }, {
      ttl: NOTICE_TTL, now,
      isCurrent: (receivedAt, time) => seoulDate(receivedAt) === seoulDate(time),
    });
  }
  let reco = null;
  if (config.recoApi != null) {
    const apiBase = String(config.recoApi.url).replace(/\/+$/, '');
    const token = String(config.recoApi.token);
    const recoError = (label, cause) => Object.assign(new Error(label), { label, cause });
    const recoLabel = (error) => typeof error?.label === 'string' ? error.label : 'internal';

    function logRecoFailure(subject, error) {
      try {
        const label = recoLabel(error);
        let detail = error.cause ? String(error.cause?.message ?? error.cause) : '';
        if (token !== '') detail = detail.replaceAll(token, '***');
        detail = detail.replace(/\p{Cc}/gu, ' ').slice(0, 200);
        const line = `[recommend] ${subject} 실패: ${label}${detail ? ` ${detail}` : ''}`;
        logger.error?.(line);
      } catch { /* 로그 실패는 무시한다. */ }
    }

    async function requestApi(path, params) {
      const query = params ? `?${new URLSearchParams(params)}` : '';
      const controller = new AbortController();
      let timer;
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(recoError('timeout')); }, recoTimeout);
      });
      const request = (async () => {
        let response;
        try {
          response = await fetchFn(`${apiBase}${path}${query}`, {
            headers: { Authorization: `Bearer ${token}` }, signal: controller.signal,
          });
        } catch (error) { throw recoError('network', error); }
        if (!response.ok) throw recoError(`http-${response.status}`);
        try { return await response.json(); } catch (error) { throw recoError('shape', error); }
      })();
      try { return await Promise.race([request, deadline]); } finally { clearTimeout(timer); }
    }

    const regionHealth = { count: null, loadedAt: null, error: null };
    // R-4: 그쪽 API가 실패하면 5분이 지난 값을 내보내지 않는다.
    const getRegions = createCache(async () => {
      try {
        const regions = readRegions(await requestApi('/v1/regions'));
        if (!regions) throw recoError('shape');
        Object.assign(regionHealth, { count: regions.size, loadedAt: new Date(now()).toISOString(), error: null });
        return regions;
      } catch (error) {
        regionHealth.error = recoLabel(error);
        logRecoFailure('지역 목록', error);
        throw error;
      }
    }, { ttl: RECO_TTL, now, staleLimit: RECO_TTL });

    let picksDate;
    let picks = new Map();
    function picksToday() {
      const date = seoulDate(now());
      if (picksDate !== date) { picksDate = date; picks = new Map(); }
      return picks;
    }
    function recordPick(region, patch) {
      const today = picksToday();
      const previous = today.get(region) ?? { state: null, weatherClass: null, baseAt: null, hours: [], count: null, receivedAt: null, error: null };
      today.set(region, { ...previous, ...patch });
    }

    // R-4: 그쪽 API가 실패하면 5분이 지난 값을 내보내지 않는다.
    const getPick = createCache(async (region) => {
      let value;
      try {
        const result = readPick(await requestApi('/v1/pick', { region }), { region, today: seoulDate(now()) });
        if (!result.ok) throw recoError(result.reason);
        value = result.value;
      } catch (error) {
        recordPick(region, { error: recoLabel(error) });
        logRecoFailure(`${region} 추천`, error);
        throw error;
      }
      recordPick(region, {
        state: value.state, weatherClass: value.weatherClass, baseAt: value.baseAt, hours: [...value.hours], count: value.categories.length,
        receivedAt: new Date(now()).toISOString(), error: null,
      });
      return value;
    }, {
      ttl: RECO_TTL, now, staleLimit: RECO_TTL,
      isCurrent: (receivedAt, time) => seoulDate(receivedAt) === seoulDate(time),
    });

    reco = {
      getRegions, getPick,
      health: () => ({
        regions: { ...regionHealth },
        picks: Object.fromEntries([...picksToday()].map(([name, item]) => [name, { ...item, hours: [...item.hours] }])),
      }),
    };
  }
  const regionWarnings = new Map();

  function warnUnknownRegion(region) {
    const time = now();
    const limit = 10 * 60 * 1000;
    for (const [name, loggedAt] of regionWarnings) {
      if (time - loggedAt < limit) break;
      regionWarnings.delete(name);
    }
    const name = [...region.replace(/\p{Cc}/gu, ' ')].slice(0, 40).join('');
    if (regionWarnings.has(name)) return;
    if (regionWarnings.size >= REGION_WARNING_LIMIT) {
      regionWarnings.delete(regionWarnings.keys().next().value);
    }
    regionWarnings.set(name, time);
    try { logger.warn?.(`등록되지 않은 지역: ${name}`); } catch { /* 로그 실패는 무시한다. */ }
  }

  async function handler(request, response) {
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    const origin = request.headers.origin;
    if (allowedOrigins.includes(origin)) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Vary', 'Origin');
    }

    if (request.method === 'OPTIONS') {
      response.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      return send(response, 204);
    }
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET, OPTIONS');
      return send(response, 405, failure('method-not-allowed'));
    }

    try {
      const url = new URL(request.url, 'http://localhost');
      if (url.pathname === '/health') {
        return send(response, 200, {
          ok: true,
          ...(getStores ? { stores: { lunch: { ...storeHealth.lunch }, cafe: { ...storeHealth.cafe } } } : {}),
          ...(getNotices ? { notices: { ...noticeHealth } } : {}),
          ...(reco ? { recommend: reco.health() } : {}),
        });
      }
      if (url.pathname === '/stores') {
        if (!getStores) return send(response, 404, failure('not-found'));
        const mode = url.searchParams.get('mode') ?? '';
        if (!Object.hasOwn(STORE_KINDS, mode)) return send(response, 400, failure('bad-request'));
        let entry;
        try {
          entry = await getStores(mode);
        } catch {
          return send(response, 503, failure('stores-unavailable'));
        }
        return send(response, 200, {
          ok: true, mode, stores: entry.value, updatedAt: new Date(entry.receivedAt).toISOString(),
        });
      }
      if (url.pathname === '/notices') {
        if (!getNotices) return send(response, 404, failure('not-found'));
        let entry;
        try {
          entry = await getNotices('all');
        } catch {
          return send(response, 503, failure('notices-unavailable'));
        }
        return send(response, 200, {
          ok: true, notices: entry.value, updatedAt: new Date(entry.receivedAt).toISOString(),
        });
      }
      if (url.pathname !== '/recommend') return send(response, 404, failure('not-found'));
      if (!reco) return send(response, 404, failure('not-found'));
      const region = url.searchParams.get('region');
      if (!region) return send(response, 400, failure('bad-request'));
      let regions;
      try {
        regions = (await reco.getRegions('all')).value;
      } catch {
        return send(response, 503, failure('recommend-unavailable'));
      }
      if (!regions.has(region)) {
        warnUnknownRegion(region);
        return send(response, 404, failure('unknown-region'));
      }
      let entry;
      try {
        entry = await reco.getPick(region);
      } catch {
        return send(response, 503, failure('recommend-unavailable'));
      }
      const value = entry.value;
      if (value.date !== seoulDate(now()) || !value.categories.length) {
        return send(response, 503, failure('recommend-unavailable'));
      }
      return send(response, 200, buildRecommendation({
        region, value, updatedAt: new Date(entry.receivedAt).toISOString(),
      }));
    } catch (error) {
      logger.error(error);
      return send(response, 500, failure('internal-error'));
    }
  }

  const clearNoticeCache = () => { getNotices?.clear(); };
  return { handler, clearNoticeCache };
}
