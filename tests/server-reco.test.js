import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRecommendation, classifyWeather, readPick, readRegions, seoulDate } from '../server/reco.js';

const PICK = {
  region: '검암', date: '2026-12-15', meal: 'lunch', state: 'ready',
  categories: ['동태탕', '뼈해장국', '우동', '마라'],
  message: '바람은 잔잔하지만 공기가 차네요, 얼큰하게 속을 채우는 점심 어떠세요?',
  weather_class: 'cold',
};
const CONTEXT = { region: '검암', today: '2026-12-15' };
const VALUE = {
  state: 'ready', date: '2026-12-15', weatherClass: 'cold', message: PICK.message,
  categories: ['동태탕', '마라', '뼈해장국', '우동'], baseAt: null, hours: [],
};

for (const [input, conditions, badge] of [
  ['cold', ['cold'], '🥶 쌀쌀'],
  ['hot', ['hot'], '🥵 더움'],
  ['rain', ['rain'], '☔ 비'],
  ['snow', ['rain'], '❄️ 눈'],
  ['mild', [], ''],
  ['cold+rain', ['rain', 'cold'], '☔ 비'],
  ['cold+snow', ['rain', 'cold'], '❄️ 눈'],
  ['hot+rain', ['rain', 'hot'], '☔ 비'],
  ['cold+hot', ['hot', 'cold'], '🥵 더움'],
  ['snow+cold', ['rain', 'cold'], '❄️ 눈'],
  ['fog', [], ''],
  ['cold+fog', ['cold'], '🥶 쌀쌀'],
  ['Cold', [], ''],
  ['', [], ''],
  [null, [], ''],
  [undefined, [], ''],
  [1, [], ''],
  [['cold'], [], ''],
]) {
  test(`날씨 분류 ${JSON.stringify(input)}를 조건과 배지로 바꾼다`, () => {
    assert.deepEqual(classifyWeather(input), { conditions, badge });
  });
}

test('눈과 비 배지의 코드포인트를 보존하고 조건 배열은 매번 새로 만든다', () => {
  assert.deepEqual([...classifyWeather('snow').badge].map((char) => char.codePointAt(0)),
    [0x2744, 0xfe0f, 0x20, 0xb208]);
  assert.deepEqual([...classifyWeather('rain').badge].map((char) => char.codePointAt(0)),
    [0x2614, 0x20, 0xbe44]);
  for (const input of ['cold', 'mild', null]) {
    assert.notEqual(classifyWeather(input).conditions, classifyWeather(input).conditions);
  }
});

test('서울 자정을 기준으로 밀리초 숫자와 Date의 날짜를 구한다', () => {
  for (const [instant, date] of [
    ['2026-12-15T14:59:59.999Z', '2026-12-15'],
    ['2026-12-15T15:00:00.000Z', '2026-12-16'],
  ]) {
    assert.equal(seoulDate(Date.parse(instant)), date);
    assert.equal(seoulDate(new Date(instant)), date);
  }
});

test('지역 목록은 격자가 없는 이름도 포함하고 중복을 없앤다', () => {
  assert.deepEqual(readRegions({ regions: [
    { name: '검암', nx: 55, ny: 127, categories: 26 },
    { name: '서울역', nx: 60, ny: 126, categories: 20 },
    { name: '격자없음', nx: null, ny: null, categories: 0 },
    { name: '검암' },
  ] }), new Set(['검암', '서울역', '격자없음']));
});

test('지역 항목에서 잘못된 이름만 건너뛰고 빈 목록도 허용한다', () => {
  assert.deepEqual(readRegions({ regions: [
    {}, { name: null }, { name: 1 }, { name: '' }, null, '검암', { name: '서울역' },
  ] }), new Set(['서울역']));
  assert.deepEqual(readRegions({ regions: [] }), new Set());
});

for (const input of [null, [], 'x', {}, { regions: 'x' }, { regions: null }]) {
  test(`모양이 다른 지역 목록 ${JSON.stringify(input)}은 거부한다`, () => {
    assert.equal(readRegions(input), null);
  });
}

test('정상 추천은 가나다순의 새 업종 배열로 읽고 모르는 필드는 무시한다', () => {
  const input = { ...PICK, categories: Object.freeze([...PICK.categories]), extra: 1 };
  Object.freeze(input);
  const result = readPick(input, CONTEXT);
  assert.deepEqual(result, { ok: true, value: VALUE });
  assert.deepEqual(input.categories, ['동태탕', '뼈해장국', '우동', '마라']);
  assert.notEqual(result.value.categories, input.categories);
});

test('업종은 글자와 코드포인트 길이로 거르고 중복만 없애며 빈 글자는 남긴다', () => {
  const noodles = '🍜'.repeat(20);
  const input = { ...PICK, categories: [1, null, '우동', '우동', '가'.repeat(21), noodles, ''] };
  const result = readPick(input, CONTEXT);
  assert.equal(noodles.length, 40);
  assert.deepEqual(result, { ok: true, value: {
    ...VALUE, categories: ['', noodles, '우동'],
  } });
  assert.deepEqual(readPick({ ...PICK, categories: [1, null, '가'.repeat(21)] }, CONTEXT),
    { ok: true, value: { ...VALUE, categories: [] } });
});

test('문구와 날씨 분류가 null이면 그대로 허용한다', () => {
  assert.deepEqual(readPick({ ...PICK, message: null, weather_class: null }, CONTEXT),
    { ok: true, value: { ...VALUE, message: null, weatherClass: null } });
});

for (const input of [null, [], 'x']) {
  test(`객체가 아닌 추천 ${JSON.stringify(input)}은 모양 오류다`, () => {
    assert.deepEqual(readPick(input, CONTEXT), { ok: false, reason: 'shape' });
  });
}

for (const [field, invalid] of [
  ['categories', '국밥'], ['message', 1], ['weather_class', 1], ['state', 1],
  ['region', 1], ['date', 1],
]) {
  test(`추천의 ${field}가 없거나 자료형이 다르면 모양 오류다`, () => {
    const missing = { ...PICK };
    delete missing[field];
    assert.deepEqual(readPick(missing, CONTEXT), { ok: false, reason: 'shape' });
    assert.deepEqual(readPick({ ...PICK, [field]: invalid }, CONTEXT), { ok: false, reason: 'shape' });
  });
}

for (const [patch, reason] of [
  [{ region: '서울역' }, 'region-mismatch'],
  [{ date: '2026-12-14' }, 'date-mismatch'],
]) {
  test(`추천의 요청 정보가 다르면 ${reason} 사유로 거부한다`, () => {
    assert.deepEqual(readPick({ ...PICK, ...patch }, CONTEXT), { ok: false, reason });
  });
}

test('응답 검사는 모양·지역·날짜 순서로 첫 사유를 반환한다', () => {
  const mismatches = { ...PICK, region: '서울역', date: '2026-12-14' };
  assert.deepEqual(readPick({ ...mismatches, message: 1 }, CONTEXT), { ok: false, reason: 'shape' });
  assert.deepEqual(readPick(mismatches, CONTEXT), { ok: false, reason: 'region-mismatch' });
  assert.deepEqual(readPick({ ...mismatches, region: '검암' }, CONTEXT), { ok: false, reason: 'date-mismatch' });
});

test('사이트 추천 응답 전체와 키 순서·빈 문구·배열 복사를 보장한다', () => {
  const updatedAt = '2026-12-15T02:10:00.000Z';
  const result = buildRecommendation({ region: '검암', value: VALUE, updatedAt });
  assert.deepEqual(result, {
    ok: true, region: '검암', basis: ['weather'], source: 'ai',
    weather: {
      conditions: ['cold'], badge: '🥶 쌀쌀', hours: [],
      apparentMin: null, apparentMax: null, precipitationProbabilityMax: null,
    },
    message: PICK.message, categories: ['동태탕', '마라', '뼈해장국', '우동'], updatedAt, baseAt: null,
  });
  assert.deepEqual(Object.keys(result),
    ['ok', 'region', 'basis', 'source', 'weather', 'message', 'categories', 'updatedAt', 'baseAt']);
  assert.notEqual(result.categories, VALUE.categories);
  assert.equal(buildRecommendation({ region: '검암', value: { ...VALUE, message: null }, updatedAt }).message, '');
});

const BASE_AT = '2026-12-15T11:00:00+09:00';

test('새 응답의 발표 시각과 시간대를 읽고 시간대 배열을 복사한다', () => {
  const input = { ...PICK, base_at: BASE_AT, hours: [12, 13, 14] };
  delete input.meal;
  const result = readPick(input, CONTEXT);
  assert.deepEqual(result, { ok: true, value: { ...VALUE, baseAt: BASE_AT, hours: [12, 13, 14] } });
  assert.notEqual(result.value.hours, input.hours);
});

test('끼니는 값과 자료형·존재 여부에 관계없이 무시한다', () => {
  for (const meal of ['dinner', 1, null, undefined]) {
    const input = { ...PICK, meal };
    if (meal === undefined) delete input.meal;
    assert.deepEqual(readPick(input, CONTEXT), { ok: true, value: VALUE });
  }
});

test('발표 시각과 시간대가 없거나 형이 틀려도 허용하고 시간대 정수만 남긴다', () => {
  for (const base_at of [1, '', null, undefined]) {
    const input = { ...PICK, base_at };
    if (base_at === undefined) delete input.base_at;
    assert.deepEqual(readPick(input, CONTEXT), { ok: true, value: VALUE });
  }
  for (const hours of ['x', null, {}, undefined]) {
    const input = { ...PICK, hours };
    if (hours === undefined) delete input.hours;
    assert.deepEqual(readPick(input, CONTEXT), { ok: true, value: VALUE });
  }
  assert.deepEqual(readPick({ ...PICK, hours: [12, '13', 13.5, -1, 24, 14, null] }, CONTEXT),
    { ok: true, value: { ...VALUE, hours: [12, 14] } });
});

test('날씨 배지는 시간대와 자정 넘김을 표시하고 기존 조건을 유지한다', () => {
  assert.deepEqual(classifyWeather('cold+rain', [12, 13, 14]), {
    conditions: ['rain', 'cold'], badge: '☔ 12~14시 비',
  });
  for (const [weather, hours, badge] of [
    ['snow', [23, 0, 1], '❄️ 23~1시 눈'], ['hot', [15], '🥵 15시 더움'],
    ['cold', [], '🥶 쌀쌀'], ['mild', [12, 13, 14], ''], [null, [12, 13, 14], ''],
  ]) assert.equal(classifyWeather(weather, hours).badge, badge);
  assert.deepEqual([...classifyWeather('snow', [23, 0, 1]).badge].map((char) => char.codePointAt(0)),
    [0x2744, 0xfe0f, 0x20, 0x32, 0x33, 0x7e, 0x31, 0xc2dc, 0x20, 0xb208]);
});

test('새 추천 응답은 시간대 배열을 복사하고 옛 내부 값도 허용한다', () => {
  const input = { ...PICK, weather_class: 'cold+rain', base_at: BASE_AT, hours: [12, 13, 14] };
  delete input.meal;
  const { value } = readPick(input, CONTEXT);
  const result = buildRecommendation({ region: '검암', value, updatedAt: 'now' });
  assert.equal(result.weather.badge, '☔ 12~14시 비');
  assert.deepEqual(result.weather.hours, [12, 13, 14]);
  assert.notEqual(result.weather.hours, value.hours);
  assert.equal(result.baseAt, BASE_AT);
  const legacy = { ...VALUE };
  delete legacy.hours;
  delete legacy.baseAt;
  const old = buildRecommendation({ region: '검암', value: legacy, updatedAt: 'now' });
  assert.deepEqual(old.weather.hours, []);
  assert.equal(old.baseAt, null);
});
