import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { createApp } from '../server/app.js';

const MINUTE = 60_000;
const API = 'http://api.test';
const TOKEN = 'test-token-0123456789';
const START = Date.parse('2026-12-15T02:10:00.000Z');
const ORIGIN = 'https://colossuscms.github.io';
const REGIONS = { regions: [
  { name: '검암', nx: 55, ny: 127, categories: 26 },
  { name: '서울역', nx: 60, ny: 126, categories: 20 },
] };
const PICK = {
  region: '검암', date: '2026-12-15', meal: 'lunch', state: 'ready',
  categories: ['동태탕', '뼈해장국', '우동', '마라'], message: '…', weather_class: 'cold',
};
const LEGACY_CONFIG = {
  sheetCsvUrl: 'https://example.com/sheet.csv',
  regions: { 검암: { lat: 37, lon: 126 }, 을지로: { lat: 38, lon: 127 } },
  weatherModel: 'ecmwf_ifs025', lunchHours: [11], classifier: 'off', recommender: 'off',
  logToken: 'x'.repeat(16), logDir: '/tmp/lunch-logs', tagsFile: 'old-tag-file.txt',
};
const LEGACY_HEALTH_FIELDS = ['untagged', 'lastClassifyError', 'classifier', 'tagsFileError', 'recommendations', 'lastRecommendError', 'ai'];

function createFixture({
  recoApi = { url: API, token: TOKEN }, config = {}, logger = { error() {}, warn() {} },
  routes = {}, start = START, recoTimeout = 50, readStoreRows,
} = {}) {
  let time = start;
  const calls = [];
  const defaultPick = (url) => Response.json({ ...PICK, region: new URL(url).searchParams.get('region') });
  const { handler } = createApp({
    config: { allowedOrigins: [ORIGIN], ...(recoApi ? { recoApi } : {}), ...config },
    now: () => time,
    fetchFn: (url, init) => {
      calls.push({ url, init });
      const path = new URL(url).pathname;
      if (path === '/v1/regions') return (routes.regions ?? (() => Response.json(REGIONS)))();
      if (path === '/v1/pick') return (routes.pick ?? defaultPick)(url);
      assert.fail('예상하지 않은 외부 요청: ' + url);
    },
    logger, recoTimeout, readStoreRows,
  });
  return {
    calls, routes,
    tick: (milliseconds) => { time += milliseconds; },
    async request(url, { origin, method = 'GET', headers: requestHeaders = {} } = {}) {
      const headers = {};
      const result = { headers };
      await handler({
        url: url === 'http://[' ? url : encodeURI(url), method,
        headers: { origin, ...requestHeaders },
      }, {
        setHeader: (name, value) => { headers[name] = value; },
        writeHead: (status) => { result.status = status; },
        end: (body) => { result.body = body === undefined ? undefined : JSON.parse(body); },
      });
      return result;
    },
  };
}

function assertFailure(result, status, reason) {
  assert.equal(result.status, status);
  assert.deepEqual(result.body, { ok: false, reason });
}

const pickCalls = (fixture) => fixture.calls.filter(({ url }) => new URL(url).pathname === '/v1/pick');
const regionCalls = (fixture) => fixture.calls.filter(({ url }) => new URL(url).pathname === '/v1/regions');
const health = async (fixture) => (await fixture.request('/health')).body;

test('정상 추천은 업종·문구·날씨와 공통 헤더를 반환한다', async () => {
  const fixture = createFixture();
  const result = await fixture.request('/recommend?region=검암', { origin: ORIGIN });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    ok: true, region: '검암', basis: ['weather'], source: 'ai',
    weather: {
      conditions: ['cold'], badge: '🥶 쌀쌀', hours: [],
      apparentMin: null, apparentMax: null, precipitationProbabilityMax: null,
    },
    message: '…', categories: ['동태탕', '마라', '뼈해장국', '우동'],
    updatedAt: new Date(START).toISOString(), baseAt: null,
  });
  assert.deepEqual(result.headers, {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': ORIGIN, Vary: 'Origin',
  });
});

test('API 주소와 인증 머리말을 정확히 보내고 끝 슬래시를 제거한다', async () => {
  for (const url of [API, API + '/']) {
    const fixture = createFixture({ recoApi: { url, token: TOKEN } });
    assert.equal((await fixture.request('/recommend?region=검암')).status, 200);
    assert.deepEqual(fixture.calls.map((call) => call.url), [
      'http://api.test/v1/regions',
      'http://api.test/v1/pick?region=%EA%B2%80%EC%95%94',
    ]);
    for (const call of fixture.calls) {
      assert.deepEqual(call.init.headers, { Authorization: 'Bearer test-token-0123456789' });
      assert.ok(call.init.signal instanceof AbortSignal);
      assert.equal(call.url.includes(TOKEN), false);
    }
  }
});

test('추천 없음은 503이고 정상으로 받은 빈 업종 상태를 기록한다', async () => {
  const fixture = createFixture({ routes: { pick: () => Response.json({
    ...PICK, state: 'pending', categories: [], message: null, weather_class: null,
  }) } });
  assertFailure(await fixture.request('/recommend?region=검암'), 503, 'recommend-unavailable');
  assert.deepEqual((await health(fixture)).recommend.picks.검암, {
    state: 'pending', weatherClass: null, baseAt: null, hours: [], count: 0,
    receivedAt: new Date(START).toISOString(), error: null,
  });
});

test('검사에서 업종이 모두 버려져도 추천 없음으로 답한다', async () => {
  const fixture = createFixture({ routes: { pick: () => Response.json({
    ...PICK, categories: [1, '가'.repeat(21)],
  }) } });
  assertFailure(await fixture.request('/recommend?region=검암'), 503, 'recommend-unavailable');
  assert.equal((await health(fixture)).recommend.picks.검암.count, 0);
});

for (const [name, route, label] of [
  ['503 응답', () => new Response('', { status: 503 }), 'http-503'],
  ['401 응답', () => new Response('', { status: 401 }), 'http-401'],
  ['네트워크 오류', () => { throw new Error('연결 실패'); }, 'network'],
  ['깨진 JSON', () => new Response('{'), 'shape'],
  ['배열 본문', () => Response.json([]), 'shape'],
  ['다른 지역', () => Response.json({ ...PICK, region: '서울역' }), 'region-mismatch'],
  ['어제 날짜', () => Response.json({ ...PICK, date: '2026-12-14' }), 'date-mismatch'],
]) {
  test(`추천 API의 ${name}는 503과 오류 라벨만 남긴다`, async () => {
    const fixture = createFixture({ routes: { pick: route } });
    assertFailure(await fixture.request('/recommend?region=검암'), 503, 'recommend-unavailable');
    assert.equal((await health(fixture)).recommend.picks.검암.error, label);
  });
}

for (const [name, route] of [
  ['응답', () => new Promise(() => {})],
  ['본문', () => ({ ok: true, json: () => new Promise(() => {}) })],
]) {
  test(`API ${name}이 끝나지 않으면 중단하고 시간 초과로 답한다`, async () => {
    const fixture = createFixture({ recoTimeout: 20, routes: { pick: route } });
    assertFailure(await fixture.request('/recommend?region=검암'), 503, 'recommend-unavailable');
    assert.equal(pickCalls(fixture).length, 1);
    assert.equal(pickCalls(fixture)[0].init.signal.aborted, true);
    assert.equal((await health(fixture)).recommend.picks.검암.error, 'timeout');
  });
}

test('미등록 지역은 목록만 조회하고 경고하며 허용되지 않은 출처에는 CORS가 없다', async () => {
  const warnings = [];
  const fixture = createFixture({ logger: { warn: (line) => warnings.push(line) } });
  const result = await fixture.request('/recommend?region=없는곳', { origin: 'https://example.com' });
  assertFailure(result, 404, 'unknown-region');
  assert.equal(regionCalls(fixture).length, 1);
  assert.equal(pickCalls(fixture).length, 0);
  assert.equal(fixture.calls.length, 1);
  assert.deepEqual(warnings, ['등록되지 않은 지역: 없는곳']);
  assert.equal(result.headers['Access-Control-Allow-Origin'], undefined);
  assert.equal(result.headers.Vary, undefined);
});

test('지역이 없거나 빈 글자면 API를 부르지 않고 400으로 답한다', async () => {
  const fixture = createFixture();
  for (const url of ['/recommend', '/recommend?region=']) {
    assertFailure(await fixture.request(url), 400, 'bad-request');
  }
  assert.deepEqual(fixture.calls, []);
});

test('API 설정이 없으면 지역과 관계없이 404이고 상태에는 기본 키만 있다', async () => {
  const fixture = createFixture({ recoApi: null });
  for (const url of ['/recommend?region=검암', '/recommend']) {
    assertFailure(await fixture.request(url), 404, 'not-found');
  }
  assert.deepEqual(await health(fixture), { ok: true });
  assert.deepEqual(fixture.calls, []);
});

for (const [name, route, label] of [
  ['503 응답', () => new Response('', { status: 503 }), 'http-503'],
  ['잘못된 모양', () => Response.json({ regions: 'x' }), 'shape'],
]) {
  test(`지역 목록의 ${name}는 추천을 조회하지 않고 503으로 답한다`, async () => {
    const fixture = createFixture({ routes: { regions: route } });
    assertFailure(await fixture.request('/recommend?region=검암'), 503, 'recommend-unavailable');
    assert.equal(regionCalls(fixture).length, 1);
    assert.equal(pickCalls(fixture).length, 0);
    assert.deepEqual((await health(fixture)).recommend.regions,
      { count: null, loadedAt: null, error: label });
  });
}

test('지역 목록은 여러 지역이 공유하고 5분 뒤 다시 읽는다', async () => {
  const fixture = createFixture();
  assert.equal((await fixture.request('/recommend?region=검암')).status, 200);
  fixture.tick(2 * MINUTE);
  assert.equal((await fixture.request('/recommend?region=서울역')).status, 200);
  fixture.tick(2 * MINUTE);
  assertFailure(await fixture.request('/recommend?region=없는곳'), 404, 'unknown-region');
  assert.equal(regionCalls(fixture).length, 1);
  assert.equal(pickCalls(fixture).length, 2);
  fixture.tick(MINUTE);
  await fixture.request('/recommend?region=검암');
  await setImmediate();
  assert.equal(regionCalls(fixture).length, 2);
});

test('추천은 5분 미만 재사용하고 5분이 되면 새 값을 기다린다', async () => {
  const fixture = createFixture();
  const get = () => fixture.request('/recommend?region=검암');
  const first = await get();
  fixture.tick(5 * MINUTE - 1);
  assert.deepEqual((await get()).body, first.body);
  assert.equal(pickCalls(fixture).length, 1);
  fixture.routes.pick = () => Response.json({ ...PICK, categories: ['국밥'], message: '새 추천' });
  fixture.tick(1);
  const refreshed = await get();
  assert.equal(refreshed.status, 200);
  assert.deepEqual(refreshed.body, {
    ...first.body, categories: ['국밥'], message: '새 추천',
    updatedAt: new Date(START + 5 * MINUTE).toISOString(),
  });
  await get();
  assert.equal(pickCalls(fixture).length, 2);
});

test('동시에 온 첫 추천 요청 둘은 API 요청 한 건을 공유한다', async () => {
  const pending = Promise.withResolvers();
  const fixture = createFixture({ routes: { pick: () => pending.promise } });
  const first = fixture.request('/recommend?region=검암');
  const second = fixture.request('/recommend?region=검암');
  await setImmediate();
  assert.equal(pickCalls(fixture).length, 1);
  pending.resolve(Response.json(PICK));
  const results = await Promise.all([first, second]);
  assert.equal(results[0].status, 200);
  assert.deepEqual(results[0].body, results[1].body);
  assert.equal(regionCalls(fixture).length, 1);
  assert.equal(pickCalls(fixture).length, 1);
});

test('5분이 지난 뒤 API가 실패하면 옛 추천을 내보내지 않고 5분 동안 다시 부르지 않는다', async () => {
  const fixture = createFixture();
  assert.equal((await fixture.request('/recommend?region=검암')).status, 200);
  fixture.routes.pick = () => new Response('', { status: 503 });
  fixture.tick(5 * MINUTE);
  assertFailure(await fixture.request('/recommend?region=검암'), 503, 'recommend-unavailable');
  assert.deepEqual((await health(fixture)).recommend.picks.검암, {
    state: 'ready', weatherClass: 'cold', baseAt: null, hours: [], count: 4,
    receivedAt: new Date(START).toISOString(), error: 'http-503',
  });
  fixture.tick(5 * MINUTE - 1);
  assertFailure(await fixture.request('/recommend?region=검암'), 503, 'recommend-unavailable');
  assert.equal(pickCalls(fixture).length, 2);
  fixture.routes.pick = () => Response.json(PICK);
  fixture.tick(1);
  const recovered = await fixture.request('/recommend?region=검암');
  assert.equal(recovered.status, 200);
  assert.equal(recovered.body.updatedAt, new Date(START + 10 * MINUTE).toISOString());
  assert.equal(pickCalls(fixture).length, 3);
});

test('정상으로 받은 추천 없음은 5분 뒤 바로 503이다', async () => {
  const fixture = createFixture();
  assert.equal((await fixture.request('/recommend?region=검암')).status, 200);
  fixture.routes.pick = () => Response.json({
    ...PICK, state: 'pending', categories: [], message: null, weather_class: null,
  });
  fixture.tick(5 * MINUTE);
  assertFailure(await fixture.request('/recommend?region=검암'), 503, 'recommend-unavailable');
  assert.deepEqual((await health(fixture)).recommend.picks.검암, {
    state: 'pending', weatherClass: null, baseAt: null, hours: [], count: 0,
    receivedAt: new Date(START + 5 * MINUTE).toISOString(), error: null,
  });
});

test('서울 자정을 넘기면 5분 안의 어제 추천도 버리고 오늘 지역만 기록한다', async () => {
  const start = Date.parse('2026-12-15T14:58:00.000Z');
  const fixture = createFixture({ start });
  assert.equal((await fixture.request('/recommend?region=검암')).status, 200);
  assert.equal((await fixture.request('/recommend?region=서울역')).status, 200);
  fixture.tick(2 * MINUTE);
  assert.deepEqual((await health(fixture)).recommend.picks, {});
  fixture.routes.pick = () => Response.json({ ...PICK, date: '2026-12-16', categories: ['국밥'] });
  const result = await fixture.request('/recommend?region=검암');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.categories, ['국밥']);
  assert.equal(result.body.updatedAt, new Date(start + 2 * MINUTE).toISOString());
  assert.equal(pickCalls(fixture).filter(({ url }) => new URL(url).searchParams.get('region') === '검암').length, 2);
  assert.deepEqual(Object.keys((await health(fixture)).recommend.picks), ['검암']);
});

for (const [name, route, label] of [
  ['API 실패', () => new Response('', { status: 503 }), 'http-503'],
  ['어제 응답', () => Response.json(PICK), 'date-mismatch'],
]) {
  test(`서울 자정 뒤 ${name}에는 어제 캐시를 내보내지 않는다`, async () => {
    const fixture = createFixture({ start: Date.parse('2026-12-15T14:58:00.000Z') });
    assert.equal((await fixture.request('/recommend?region=검암')).status, 200);
    fixture.tick(2 * MINUTE);
    fixture.routes.pick = route;
    assertFailure(await fixture.request('/recommend?region=검암'), 503, 'recommend-unavailable');
    assert.equal(pickCalls(fixture).length, 2);
    assert.equal((await health(fixture)).recommend.picks.검암.error, label);
  });
}

test('추천 실패 로그는 토큰과 제어문자를 가리고 응답과 상태에는 노출하지 않는다', async () => {
  const errors = [];
  const fixture = createFixture({
    routes: { pick: () => { throw new Error('connect failed test-token-0123456789\nretry'); } },
    logger: { error: (line) => errors.push(line) },
  });
  const result = await fixture.request('/recommend?region=검암');
  assertFailure(result, 503, 'recommend-unavailable');
  assert.deepEqual(errors, ['[recommend] 검암 추천 실패: network connect failed *** retry']);
  assert.equal(JSON.stringify(result.body).includes(TOKEN), false);
  const state = JSON.stringify(await health(fixture));
  assert.equal(state.includes(TOKEN), false);
  assert.equal(state.includes(API), false);
  assert.equal(state.includes('connect failed'), false);
});

test('지역 목록 실패 로그도 토큰을 가리고 응답과 상태에는 노출하지 않는다', async () => {
  const errors = [];
  const fixture = createFixture({
    routes: { regions: () => { throw new Error('connect failed test-token-0123456789\nretry'); } },
    logger: { error: (line) => errors.push(line) },
  });
  const result = await fixture.request('/recommend?region=검암');
  assertFailure(result, 503, 'recommend-unavailable');
  assert.deepEqual(errors, ['[recommend] 지역 목록 실패: network connect failed *** retry']);
  assert.equal(JSON.stringify(result.body).includes(TOKEN), false);
  assert.equal(JSON.stringify(await health(fixture)).includes(TOKEN), false);
});

for (const [name, logger] of [
  ['함수가 없어도', {}],
  ['함수가 예외를 던져도', { error() { throw new Error('기록 실패'); } }],
]) {
  test(`오류 로그 ${name} API 실패는 503으로 끝난다`, async () => {
    const fixture = createFixture({ logger, routes: { pick: () => { throw new Error('연결 실패'); } } });
    assertFailure(await fixture.request('/recommend?region=검암'), 503, 'recommend-unavailable');
  });
}

test('옛 설정은 무시하고 API에 등록된 지역만 추천하며 옛 상태 필드는 없다', async () => {
  const fixture = createFixture({ config: LEGACY_CONFIG });
  assert.equal((await fixture.request('/recommend?region=검암')).status, 200);
  assertFailure(await fixture.request('/recommend?region=을지로'), 404, 'unknown-region');
  assert.equal(pickCalls(fixture).length, 1);
  assert.ok(fixture.calls.every(({ url }) => url.startsWith('http://api.test/')));
  const body = await health(fixture);
  for (const field of LEGACY_HEALTH_FIELDS) assert.equal(Object.hasOwn(body, field), false, field);
});

test('옛 기록 경로는 쿼리와 인증 머리말을 보내도 404다', async () => {
  const fixture = createFixture({ config: LEGACY_CONFIG });
  for (const [url, options] of [
    ['/logs', {}], ['/logs?token=xxxxxxxxxxxxxxxx', {}],
    ['/logs', { headers: { authorization: 'Bearer xxxxxxxxxxxxxxxx' } }],
  ]) {
    assertFailure(await fixture.request(url, options), 404, 'not-found');
  }
  assert.deepEqual(fixture.calls, []);
});

test('상태는 최초 빈 값과 마지막 지역·추천 상태를 공개하고 가게 키 순서를 지킨다', async () => {
  const fixture = createFixture();
  assert.deepEqual(await health(fixture), {
    ok: true, recommend: { regions: { count: null, loadedAt: null, error: null }, picks: {} },
  });
  assert.deepEqual(fixture.calls, []);
  await fixture.request('/recommend?region=검암');
  assert.deepEqual(await health(fixture), {
    ok: true, recommend: {
      regions: { count: 2, loadedAt: new Date(START).toISOString(), error: null },
      picks: { 검암: {
        state: 'ready', weatherClass: 'cold', baseAt: null, hours: [], count: 4,
        receivedAt: new Date(START).toISOString(), error: null,
      } },
    },
  });
  const both = createFixture({ readStoreRows: () => assert.fail('상태 조회는 DB를 읽으면 안 된다') });
  assert.deepEqual(Object.keys(await health(both)), ['ok', 'stores', 'recommend']);
  assert.deepEqual(both.calls, []);
});

test('사전 요청·지원하지 않는 메서드·없는 경로·잘못된 주소를 공통 처리한다', async () => {
  const errors = [];
  const fixture = createFixture({ logger: { error: (error) => errors.push(error) } });
  const options = await fixture.request('/recommend', { origin: ORIGIN, method: 'OPTIONS' });
  assert.equal(options.status, 204);
  assert.equal(options.body, undefined);
  assert.equal(options.headers['Access-Control-Allow-Origin'], ORIGIN);
  assert.equal(options.headers['Access-Control-Allow-Methods'], 'GET, OPTIONS');
  const post = await fixture.request('/recommend', { method: 'POST' });
  assertFailure(post, 405, 'method-not-allowed');
  assert.equal(post.headers.Allow, 'GET, OPTIONS');
  assertFailure(await fixture.request('/foo'), 404, 'not-found');
  assertFailure(await fixture.request('http://['), 500, 'internal-error');
  assert.equal(errors.length, 1);
  assert.deepEqual(fixture.calls, []);
});

test('모르는 지역 로그의 제어문자와 길이를 제한하고 10분간 중복을 막는다', async () => {
  const warnings = [];
  const fixture = createFixture({ logger: { warn: (warning) => warnings.push(warning) } });
  const request = () => fixture.request('/recommend?region=' + '가\n\u0085' + '나'.repeat(50));
  await request();
  fixture.tick(10 * MINUTE - 1);
  await request();
  const expected = '등록되지 않은 지역: 가  ' + '나'.repeat(37);
  assert.deepEqual(warnings, [expected]);
  fixture.tick(1);
  await request();
  assert.deepEqual(warnings, [expected, expected]);
});

test('모르는 지역은 최근 200개 경고만 기억한다', async () => {
  const warnings = [];
  const fixture = createFixture({ logger: { warn: (warning) => warnings.push(warning) } });
  for (let index = 0; index <= 200; index += 1) {
    assert.equal((await fixture.request('/recommend?region=가짜' + index)).status, 404);
  }
  await fixture.request('/recommend?region=가짜1');
  assert.equal(warnings.length, 201);
  await fixture.request('/recommend?region=가짜0');
  assert.equal(warnings.length, 202);
  assert.equal(warnings.at(-1), '등록되지 않은 지역: 가짜0');
});

test('새 응답은 시간대·발표 시각을 본문과 상태에 담고 요청에는 region만 보낸다', async () => {
  const baseAt = '2026-12-15T11:00:00+09:00';
  const fixture = createFixture({ routes: { pick: () => Response.json({
    region: '검암', date: '2026-12-15', state: 'ready', categories: ['중식', '국밥', '쌀국수'],
    message: '비가 와요', weather_class: 'cold+rain', base_at: baseAt, hours: [12, 13, 14],
  }) } });
  const result = await fixture.request('/recommend?region=검암');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    ok: true, region: '검암', basis: ['weather'], source: 'ai',
    weather: {
      conditions: ['rain', 'cold'], badge: '☔ 12~14시 비', hours: [12, 13, 14],
      apparentMin: null, apparentMax: null, precipitationProbabilityMax: null,
    },
    message: '비가 와요', categories: ['국밥', '쌀국수', '중식'],
    updatedAt: new Date(START).toISOString(), baseAt,
  });
  assert.equal(pickCalls(fixture)[0].url, 'http://api.test/v1/pick?region=%EA%B2%80%EC%95%94');
  assert.deepEqual((await health(fixture)).recommend.picks.검암, {
    state: 'ready', weatherClass: 'cold+rain', baseAt, hours: [12, 13, 14],
    count: 3, receivedAt: new Date(START).toISOString(), error: null,
  });
});

test('끼니가 dinner 또는 숫자인 응답도 받는다', async () => {
  for (const meal of ['dinner', 1]) {
    const fixture = createFixture({ routes: { pick: () => Response.json({ ...PICK, meal }) } });
    assert.equal((await fixture.request('/recommend?region=검암')).status, 200);
  }
});

test('지역 목록도 5분 뒤 API가 실패하면 옛 목록을 내보내지 않는다', async () => {
  const fixture = createFixture();
  assert.equal((await fixture.request('/recommend?region=검암')).status, 200);
  fixture.routes.regions = () => new Response('', { status: 503 });
  fixture.tick(5 * MINUTE);
  assertFailure(await fixture.request('/recommend?region=검암'), 503, 'recommend-unavailable');
  assert.equal(pickCalls(fixture).length, 1);
  assert.deepEqual((await health(fixture)).recommend.regions, {
    count: 2, loadedAt: new Date(START).toISOString(), error: 'http-503',
  });
});
