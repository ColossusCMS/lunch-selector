import { hoursLabel, readHours } from '../js/recommend.js';

const dateFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
});

/** 한국 날짜 'YYYY-MM-DD'. 인자는 밀리초 숫자나 Date. */
export const seoulDate = dateFormat.format;

export const RECO_BADGES = Object.freeze({
  rain: Object.freeze(['☔', '비']), snow: Object.freeze(['❄️', '눈']),
  hot: Object.freeze(['🥵', '더움']), cold: Object.freeze(['🥶', '쌀쌀']),
});

export function classifyWeather(weatherClass, hours = []) {
  if (typeof weatherClass !== 'string') return { conditions: [], badge: '' };
  const parts = new Set(weatherClass.split('+'));
  const conditions = [];
  if (parts.has('rain') || parts.has('snow')) conditions.push('rain');
  if (parts.has('hot')) conditions.push('hot');
  if (parts.has('cold')) conditions.push('cold');
  const primary = ['snow', 'rain', 'hot', 'cold'].find((part) => parts.has(part));
  const pair = RECO_BADGES[primary];
  const label = hoursLabel(hours);
  return { conditions, badge: pair ? (label ? `${pair[0]} ${label} ${pair[1]}` : `${pair[0]} ${pair[1]}`) : '' };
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
  if (typeof json.region !== 'string'
    || typeof json.date !== 'string' || typeof json.state !== 'string'
    || !Array.isArray(json.categories)
    || (typeof json.message !== 'string' && json.message !== null)
    || (typeof json.weather_class !== 'string' && json.weather_class !== null)) {
    return { ok: false, reason: 'shape' };
  }
  if (json.region !== region) return { ok: false, reason: 'region-mismatch' };
  if (json.date !== today) return { ok: false, reason: 'date-mismatch' };
  const categories = [...new Set(json.categories
    .filter((name) => typeof name === 'string' && [...name].length <= 20))]
    .sort((a, b) => a.localeCompare(b, 'ko'));
  return {
    ok: true,
    value: {
      state: json.state, date: json.date, weatherClass: json.weather_class,
      message: json.message, categories,
      baseAt: typeof json.base_at === 'string' && json.base_at !== '' ? json.base_at : null,
      hours: readHours(json.hours),
    },
  };
}

export function buildRecommendation({ region, value, updatedAt }) {
  const hours = readHours(value.hours);
  const { conditions, badge } = classifyWeather(value.weatherClass, hours);
  return {
    ok: true, region, basis: ['weather'], source: 'ai',
    weather: { conditions, badge, hours, apparentMin: null, apparentMax: null, precipitationProbabilityMax: null },
    message: value.message ?? '', categories: [...value.categories], updatedAt, baseAt: value.baseAt ?? null,
  };
}
