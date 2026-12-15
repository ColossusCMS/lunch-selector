import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStoresUrl, parseStoresResponse, fetchServerStores } from '../js/store-server.js';
import { loadStoresWithFallback } from '../js/data.js';

const store = {
  name: '모미락', categories: ['돈까스', '우동'], groups: ['3층', '4층'], closedDays: [0, 6],
  region: '검암', crowd: '혼잡', memo: '점심 메뉴', address: '검암로 1',
};
const payload = { ok: true, mode: 'lunch', stores: [store], updatedAt: '2026-12-15T02:10:00.000Z' };
const serverUrl = 'https://server.example';
const sheetUrl = 'https://sheet.example/stores.csv';
const csv = '가게명,업종,그룹,정기휴무,지역,혼잡도,메모,주소\n시트가게,한식,2층,월,검암,보통,시트 메모,검암로 2';
const sheetStores = [{
  name: '시트가게', categories: ['한식'], groups: ['2층'], closedDays: [1], region: '검암',
  crowd: '보통', memo: '시트 메모', address: '검암로 2',
}];
const options = { serverUrl, modeId: 'lunch', sheetUrl };

test('parseStoresResponse: 여덟 필드만 복사하고 응답과 참조를 공유하지 않는다', () => {
  const source = structuredClone(payload);
  source.stores[0].rowNumber = 3;
  const stores = parseStoresResponse(source);
  assert.deepEqual(stores, [store]);
  assert.notEqual(stores, source.stores);
  assert.notEqual(stores[0], source.stores[0]);
  for (const key of ['categories', 'groups', 'closedDays']) {
    assert.notEqual(stores[0][key], source.stores[0][key], key);
    source.stores[0][key].push(key === 'closedDays' ? 1 : '추가');
  }
  source.stores[0].name = '바뀐 이름';
  assert.deepEqual(stores, [store]);
});

test('parseStoresResponse: 메모·주소는 문자열만 담고 없으면 빈 글자로 채운다', () => {
  for (const value of [undefined, null, 1, {}, []]) {
    assert.deepEqual(parseStoresResponse({ ok: true, stores: [{ ...store, memo: value, address: value }] }),
      [{ ...store, memo: '', address: '' }]);
  }
  const { memo, address, ...withoutOptional } = store;
  assert.deepEqual(parseStoresResponse({ ok: true, stores: [withoutOptional] }),
    [{ ...store, memo: '', address: '' }]);
});

test('parseStoresResponse: 혼잡도 세 값과 null, 빈 목록을 허용하고 모드·시각은 검사하지 않는다', () => {
  for (const crowd of ['여유', '보통', '혼잡', null]) {
    assert.deepEqual(parseStoresResponse({ ok: true, stores: [{ ...store, crowd }] }), [{ ...store, crowd }]);
  }
  assert.deepEqual(parseStoresResponse({ ok: true, stores: [] }), []);
  assert.deepEqual(parseStoresResponse({ ...payload, mode: 1, updatedAt: '날짜 아님' }), [store]);
  assert.deepEqual(parseStoresResponse({ ok: true, stores: [{
    ...store, name: '', region: '', categories: [], groups: [], closedDays: [],
  }] }), [{ ...store, name: '', region: '', categories: [], groups: [], closedDays: [] }]);
});

test('parseStoresResponse: 실패 응답과 목록 형식 오류를 거부한다', () => {
  for (const invalid of [null, undefined, {}, { ...payload, ok: false }, { ...payload, ok: 'true' },
    { ok: true }, { ...payload, stores: null }, { ...payload, stores: {} }, { ...payload, stores: '가게' }]) {
    assert.equal(parseStoresResponse(invalid), null);
  }
});

test('parseStoresResponse: 가게 하나라도 객체·필수 필드 계약에 맞지 않으면 전체를 거부한다', () => {
  for (const invalid of [null, [], '가게', 1]) {
    assert.equal(parseStoresResponse({ ...payload, stores: [store, invalid] }), null);
  }
  const invalidFields = {
    name: [undefined, null, 1], region: [undefined, null, 1],
    categories: [undefined, null, '한식', [1]], groups: [undefined, null, '3층', [1]],
    closedDays: [undefined, null, 1, [7], [-1], [1.5], ['1']],
    crowd: [undefined, '많음', '', 1],
  };
  for (const [key, values] of Object.entries(invalidFields)) {
    const missing = { ...store };
    delete missing[key];
    assert.equal(parseStoresResponse({ ...payload, stores: [store, missing] }), null, `${key} 누락`);
    for (const value of values) {
      assert.equal(parseStoresResponse({ ...payload, stores: [store, { ...store, [key]: value }] }),
        null, `${key}: ${JSON.stringify(value)}`);
    }
  }
});

test('buildStoresUrl: 모드를 붙이고 인코딩한다', () => {
  assert.equal(buildStoresUrl('https://x', 'cafe'), 'https://x/stores?mode=cafe');
  assert.equal(buildStoresUrl('https://x', '점심 & 카페'),
    `https://x/stores?mode=${encodeURIComponent('점심 & 카페')}`);
});

test('fetchServerStores: 200 응답을 해석하고 요청 주소와 중단 신호를 넘긴다', async () => {
  let signal;
  const result = await fetchServerStores('/stores?mode=lunch', async (url, requestOptions) => {
    assert.equal(url, '/stores?mode=lunch');
    signal = requestOptions.signal;
    return Response.json(payload);
  });
  assert.deepEqual(result, { ok: true, stores: [store] });
  assert.ok(signal instanceof AbortSignal);
  assert.equal(signal.aborted, false);
});

test('fetchServerStores: 200 이외 응답은 본문을 읽지 않고 HTTP 사유를 반환한다', async () => {
  for (const status of [201, 204, 404, 503]) {
    const response = new Response(null, { status });
    let read = false;
    response.json = async () => { read = true; return payload; };
    assert.deepEqual(await fetchServerStores('/stores', async () => response),
      { ok: false, reason: `http-${status}` });
    assert.equal(read, false);
  }
});

test('fetchServerStores: 잘못된 JSON·계약과 빈 목록을 실패 사유로 반환한다', async () => {
  for (const [response, reason] of [
    [new Response('{'), 'shape'], [Response.json({ ok: true, stores: [{}] }), 'shape'],
    [Response.json({ ok: true, stores: [] }), 'empty'],
  ]) {
    assert.deepEqual(await fetchServerStores('/stores', async () => response), { ok: false, reason });
  }
});

test('fetchServerStores: 동기 예외와 비동기 연결 실패 모두 network로 반환한다', async () => {
  for (const fetchFn of [
    () => { throw new Error('offline'); },
    async () => { throw new Error('offline'); },
  ]) {
    assert.deepEqual(await fetchServerStores('/stores', fetchFn), { ok: false, reason: 'network' });
  }
});

test('fetchServerStores: 응답이 없으면 마감하고 요청을 중단한다', async () => {
  let signal;
  const result = await fetchServerStores('/stores', (_, requestOptions) => {
    signal = requestOptions.signal;
    return new Promise(() => {});
  }, { timeout: 10 });
  assert.deepEqual(result, { ok: false, reason: 'timeout' });
  assert.equal(signal.aborted, true);
});

test('fetchServerStores: 본문을 기다리는 중에도 마감하고 요청을 중단한다', async () => {
  let signal;
  let reading = false;
  const result = await fetchServerStores('/stores', async (_, requestOptions) => {
    signal = requestOptions.signal;
    return { status: 200, ok: true, json: () => { reading = true; return new Promise(() => {}); } };
  }, { timeout: 10 });
  assert.deepEqual(result, { ok: false, reason: 'timeout' });
  assert.equal(reading, true);
  assert.equal(signal.aborted, true);
});

test('fetchServerStores: 중단에 반응해 요청이 reject해도 timeout을 유지한다', async () => {
  assert.deepEqual(await fetchServerStores('/stores', (_, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }), { timeout: 10 }), { ok: false, reason: 'timeout' });
});

test('loadStoresWithFallback: 서버 주소가 비어 있으면 경고 없이 시트만 읽는다', async () => {
  const calls = [];
  const warnings = [];
  const stores = await loadStoresWithFallback({
    ...options, serverUrl: '', warn: (message) => warnings.push(message),
    fetchFn: async (url) => { calls.push(url); return new Response(csv); },
  });
  assert.deepEqual(stores, sheetStores);
  assert.deepEqual(calls, [sheetUrl]);
  assert.deepEqual(warnings, []);
});

test('loadStoresWithFallback: 서버가 정상이면 경고와 시트 요청 없이 서버 목록을 쓴다', async () => {
  const calls = [];
  const warnings = [];
  const stores = await loadStoresWithFallback({
    ...options, modeId: 'cafe', warn: (message) => warnings.push(message),
    fetchFn: async (url) => { calls.push(url); return Response.json(payload); },
  });
  assert.deepEqual(stores, [store]);
  assert.deepEqual(calls, [`${serverUrl}/stores?mode=cafe`]);
  assert.deepEqual(warnings, []);
});

test('loadStoresWithFallback: 서버 실패마다 사유를 한 번 경고하고 시트로 되돌아간다', async (t) => {
  const failures = [
    ['network', () => { throw new Error('offline'); }],
    ['timeout', () => new Promise(() => {})],
    ['http-201', async () => Response.json(payload, { status: 201 })],
    ['http-503', async () => new Response(null, { status: 503 })],
    ['shape', async () => Response.json({ ok: true, stores: [{}] })],
    ['shape', async () => new Response('{')],
    ['empty', async () => Response.json({ ok: true, stores: [] })],
  ];
  for (const [reason, serverFetch] of failures) {
    await t.test(reason, async () => {
      const calls = [];
      const warnings = [];
      const stores = await loadStoresWithFallback({
        ...options, serverTimeout: 10, warn: (message) => warnings.push(message),
        fetchFn: async (url, requestOptions) => {
          calls.push(url);
          return url === sheetUrl ? new Response(csv) : serverFetch(url, requestOptions);
        },
      });
      assert.deepEqual(stores, sheetStores);
      assert.deepEqual(calls, [`${serverUrl}/stores?mode=lunch`, sheetUrl]);
      assert.deepEqual(warnings, [`가게 목록 서버를 쓰지 못해 시트를 읽습니다: ${reason}`]);
    });
  }
});

test('loadStoresWithFallback: 서버와 시트가 모두 실패하면 시트 오류를 그대로 던진다', async () => {
  const error = new Error('시트 연결 실패');
  const warnings = [];
  await assert.rejects(loadStoresWithFallback({
    ...options, warn: (message) => warnings.push(message),
    fetchFn: async (url) => {
      if (url === sheetUrl) throw error;
      return new Response(null, { status: 503 });
    },
  }), (actual) => actual === error);
  assert.deepEqual(warnings, ['가게 목록 서버를 쓰지 못해 시트를 읽습니다: http-503']);
});
