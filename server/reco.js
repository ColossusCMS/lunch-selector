const dateFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
});

/** 한국 날짜 'YYYY-MM-DD'. 인자는 밀리초 숫자나 Date. */
export const seoulDate = dateFormat.format;

export const RECO_BADGES = Object.freeze({
  rain: '☔ 오늘 비', snow: '❄️ 오늘 눈', hot: '🥵 오늘 더움', cold: '🥶 오늘 쌀쌀',
});

export function classifyWeather(weatherClass) {
  if (typeof weatherClass !== 'string') return { conditions: [], badge: '' };
  const parts = new Set(weatherClass.split('+'));
  const conditions = [];
  if (parts.has('rain') || parts.has('snow')) conditions.push('rain');
  if (parts.has('hot')) conditions.push('hot');
  if (parts.has('cold')) conditions.push('cold');
  const primary = ['snow', 'rain', 'hot', 'cold'].find((part) => parts.has(part));
  return { conditions, badge: RECO_BADGES[primary] ?? '' };
}

export function readRegions(json) {
  if (json === null || typeof json !== 'object' || Array.isArray(json)
    || !Array.isArray(json.regions)) return null;
  return new Set(json.regions
    .filter((item) => item !== null && typeof item === 'object'
      && typeof item.name === 'string' && item.name !== '')
    .map((item) => item.name));
}

export function readPick(json, { region, today }) {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    return { ok: false, reason: 'shape' };
  }
  if (typeof json.region !== 'string' || typeof json.meal !== 'string'
    || typeof json.date !== 'string' || typeof json.state !== 'string'
    || !Array.isArray(json.categories)
    || (typeof json.message !== 'string' && json.message !== null)
    || (typeof json.weather_class !== 'string' && json.weather_class !== null)) {
    return { ok: false, reason: 'shape' };
  }
  if (json.region !== region) return { ok: false, reason: 'region-mismatch' };
  if (json.meal !== 'lunch') return { ok: false, reason: 'meal-mismatch' };
  if (json.date !== today) return { ok: false, reason: 'date-mismatch' };
  const categories = [...new Set(json.categories
    .filter((name) => typeof name === 'string' && [...name].length <= 20))]
    .sort((a, b) => a.localeCompare(b, 'ko'));
  return {
    ok: true,
    value: {
      state: json.state, date: json.date, weatherClass: json.weather_class,
      message: json.message, categories,
    },
  };
}

export function buildRecommendation({ region, value, updatedAt }) {
  const { conditions, badge } = classifyWeather(value.weatherClass);
  return {
    ok: true, region, basis: ['weather'], source: 'ai',
    weather: { conditions, badge, apparentMin: null, apparentMax: null, precipitationProbabilityMax: null },
    message: value.message ?? '', categories: [...value.categories], updatedAt,
  };
}
