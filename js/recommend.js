export const RECOMMEND_LABEL = '🤖 AI 메뉴 추천';
export const RECOMMEND_ERROR_LABEL = '⚠️ AI 추천 오류';
export const RECOMMEND_ERROR_MESSAGE = '지금은 AI 추천을 불러올 수 없어요. 업종을 직접 골라 주세요';
export const RECOMMEND_ERROR_ANNOUNCEMENT = 'AI 메뉴 추천을 불러오지 못했어요. 업종을 직접 골라 주세요';
export const RECOMMEND_MAX_AGE = 10 * 60 * 1000;

export function readHours(value) {
  return Array.isArray(value) ? value.filter((h) => Number.isInteger(h) && h >= 0 && h <= 23) : [];
}

export function hoursLabel(hours) {
  const list = readHours(hours);
  if (list.length === 0) return '';
  return list.length === 1 ? `${list[0]}시` : `${list[0]}~${list.at(-1)}시`;
}

export function formatRecommendationDetails(region, hours) {
  const label = hoursLabel(hours);
  return label ? `🤖 AI 추천 · ${region} ${label} 날씨 기준` : `🤖 AI 추천 · ${region} 날씨 기준`;
}

export function buildRecommendUrl(base, region) {
  return `${base}/recommend?region=${encodeURIComponent(region)}`;
}

export function parseRecommendation(json) {
  if (json?.ok !== true) return null;
  const { region, categories, weather, message, updatedAt, source } = json;
  if (typeof region !== 'string'
    || !Array.isArray(categories) || !categories.every((category) => typeof category === 'string')
    || typeof weather?.badge !== 'string' || typeof message !== 'string'
    || typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt))) return null;
  return {
    region, categories: [...categories], badge: weather.badge, message, updatedAt,
    baseAt: typeof json.baseAt === 'string' && json.baseAt !== '' ? json.baseAt : null,
    source: source === 'ai' ? 'ai' : 'rule',
    weather: {
      badge: weather.badge,
      hours: readHours(weather.hours),
      conditions: Array.isArray(weather.conditions) ? weather.conditions.filter(
        (condition) => ['rain', 'hot', 'cold'].includes(condition)) : [],
      apparentMin: Number.isFinite(weather.apparentMin) ? weather.apparentMin : null,
      apparentMax: Number.isFinite(weather.apparentMax) ? weather.apparentMax : null,
      precipitationProbabilityMax: Number.isFinite(weather.precipitationProbabilityMax)
        ? weather.precipitationProbabilityMax : null,
    },
  };
}

/** @returns {Promise<{ outcome: 'ok' | 'unknown' | 'unavailable', recommendation: object | null }>} */
export async function requestRecommendation(url, fetchFn = fetch, { timeout = 3000 } = {}) {
  const controller = new AbortController();
  let timer;
  try {
    const deadline = new Promise((resolve) => {
      timer = setTimeout(() => {
        resolve({ outcome: 'unavailable', recommendation: null });
        controller.abort();
      }, timeout);
    });
    const request = (async () => {
      const response = await fetchFn(url, { signal: controller.signal });
      if (response.status === 404) {
        let body;
        try { body = await response.json(); } catch { body = null; }
        const unknown = body?.reason === 'unknown-region' || body?.reason === 'not-found';
        return { outcome: unknown ? 'unknown' : 'unavailable', recommendation: null };
      }
      if (!response.ok) return { outcome: 'unavailable', recommendation: null };
      const recommendation = parseRecommendation(await response.json());
      return { outcome: recommendation ? 'ok' : 'unavailable', recommendation };
    })();
    void request.catch(() => {});
    return await Promise.race([request, deadline]);
  } catch {
    return { outcome: 'unavailable', recommendation: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchRecommendation(url, fetchFn, options) {
  return (await requestRecommendation(url, fetchFn, options)).recommendation;
}

export function recommendationView({ outcome, enabled, pending = false, result }) {
  if (outcome === 'ok' && !result) outcome = 'none';
  const ok = outcome === 'ok';
  const warning = outcome === 'unavailable' && enabled;
  const showMessage = (ok && enabled) || warning;
  return {
    rowHidden: !ok && outcome !== 'unavailable',
    togglePressed: enabled,
    toggleLabel: warning ? RECOMMEND_ERROR_LABEL : RECOMMEND_LABEL,
    toggleWarning: warning,
    badge: ok && !enabled ? result.badge : '',
    messageHidden: !showMessage,
    summary: warning ? RECOMMEND_ERROR_MESSAGE : ok && enabled ? result.message : '',
    details: ok && enabled ? formatRecommendationDetails(result.region, result.weather.hours) : '',
    hideGuide: !(enabled && (ok || (outcome !== 'unavailable' && pending))),
  };
}

export function shouldRefetchRecommendation(fetchedAt, now, maxAge = RECOMMEND_MAX_AGE) {
  return !Number.isFinite(fetchedAt) || now < fetchedAt || now - fetchedAt > maxAge;
}

export function decideRecommendationApply({ outcome, enabled, manualSelection, busy }) {
  return outcome === 'ok' && enabled && !manualSelection && !busy ? 'apply' : 'keep';
}

export function recommendationAnnouncement({
  source, enabled, outcome, result, previousOutcome, previousMessage, appliedCount,
}) {
  if (!enabled) return '';
  if (outcome === 'ok' && result) {
    if (source === 'select' || source === 'retry'
      || (source === 'return' && (previousOutcome !== 'ok' || previousMessage !== result.message))) {
      return formatRecommendationAnnouncement(result.message, appliedCount);
    }
  }
  if (outcome === 'unavailable' && (source === 'retry' || previousOutcome !== 'unavailable')) {
    return RECOMMEND_ERROR_ANNOUNCEMENT;
  }
  return '';
}

export function pickVisibleCategories(recommended, visible) {
  const categories = new Set(recommended);
  return visible.filter((category) => categories.has(category));
}

export function formatRecommendationAnnouncement(message, appliedCount) {
  const summary = `AI 메뉴 추천: ${message}`;
  if (appliedCount === 0) return `${summary} 추천 업종이 지금 화면에 없어요`;
  return appliedCount === null ? summary : `${summary} 업종 ${appliedCount}개를 켰어요`;
}
