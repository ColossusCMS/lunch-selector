import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { createApp } from '../server/app.js';

const MINUTE = 60_000;
const START = Date.parse('2026-12-15T02:10:00.000Z');
const ORIGIN = 'https://colossuscms.github.io';
const ROW = {
  name: '모미락', categories: '돈까스, 우동', grp: '3층,4층', closed_days: '토,일',
  region: '검암', crowd: '혼잡', memo: '', address: '인천 검암로 1',
};
const STORE = {
  name: '모미락', categories: ['돈까스', '우동'], groups: ['3층', '4층'], closedDays: [0, 6],
  region: '검암', crowd: '혼잡', memo: '', address: '인천 검암로 1',
};
const EMPTY_HEALTH = { count: null, loadedAt: null, error: null };

function createFixture({ readStoreRows, logger = { error() {} }, config = {} } = {}) {
  let time = START;
  const { handler } = createApp({
    config: {
      allowedOrigins: [ORIGIN], db: { password: 'secret-pw' }, ...config,
    },
    now: () => time, logger, readStoreRows,
    fetchFn: () => assert.fail('외부 요청을 하면 안 된다'),
  });
  return {
    tick: (milliseconds) => { time += milliseconds; },
    async request(url, { origin, method = 'GET' } = {}) {
      const headers = {};
      const result = { headers };
      await handler({ url, method, headers: { origin } }, {
        setHeader: (name, value) => { headers[name] = value; },
        writeHead: (status) => { result.status = status; },
        end: (body) => { result.body = body === undefined ? undefined : JSON.parse(body); },
      });
      return result;
    },
  };
}

test('/stores는 모드별 DB 구분과 정규화된 목록·시각·공통 헤더를 반환한다', async () => {
  const calls = [];
  const fixture = createFixture({ readStoreRows: async (kind) => { calls.push(kind); return [ROW]; } });
  const lunch = await fixture.request('/stores?mode=lunch', { origin: ORIGIN });
  assert.equal(lunch.status, 200);
  assert.deepEqual(lunch.body, { ok: true, mode: 'lunch', stores: [STORE], updatedAt: new Date(START).toISOString() });
  assert.deepEqual(lunch.headers, {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': ORIGIN, Vary: 'Origin',
  });
  const cafe = await fixture.request('/stores?mode=cafe', { origin: 'https://example.com' });
  assert.equal(cafe.status, 200);
  assert.deepEqual(cafe.body, { ...lunch.body, mode: 'cafe' });
  assert.equal(cafe.headers['Access-Control-Allow-Origin'], undefined);
  assert.equal(cafe.headers.Vary, undefined);
  assert.deepEqual(calls, ['식사', '카페']);
});

test('잘못된 모드와 GET 외 메서드는 DB를 읽지 않는다', async () => {
  const fixture = createFixture({ readStoreRows: () => assert.fail('DB를 읽으면 안 된다') });
  for (const query of ['', '?mode=', '?mode=dinner', '?mode=constructor', '?mode=__proto__', '?mode=toString']) {
    const result = await fixture.request('/stores' + query);
    assert.equal(result.status, 400, query);
    assert.deepEqual(result.body, { ok: false, reason: 'bad-request' });
  }
  const post = await fixture.request('/stores?mode=lunch', { method: 'POST' });
  assert.equal(post.status, 405);
  assert.deepEqual(post.body, { ok: false, reason: 'method-not-allowed' });
  assert.equal(post.headers.Allow, 'GET, OPTIONS');
  const options = await fixture.request('/stores', { origin: ORIGIN, method: 'OPTIONS' });
  assert.equal(options.status, 204);
  assert.equal(options.body, undefined);
  assert.equal(options.headers['Access-Control-Allow-Origin'], ORIGIN);
  assert.equal(options.headers['Access-Control-Allow-Methods'], 'GET, OPTIONS');
});

test('읽기 함수가 없으면 mode와 db 설정에 관계없이 404이고 health에 stores가 없다', async () => {
  for (const readStoreRows of [undefined, null, {}, 'reader', 1]) {
    const fixture = createFixture({ readStoreRows });
    for (const url of ['/stores?mode=lunch', '/stores', '/stores?mode=dinner']) {
      const result = await fixture.request(url);
      assert.equal(result.status, 404);
      assert.deepEqual(result.body, { ok: false, reason: 'not-found' });
    }
    assert.equal(Object.hasOwn((await fixture.request('/health')).body, 'stores'), false);
  }
  const fixture = createFixture({ config: { db: undefined } });
  assert.equal((await fixture.request('/stores')).status, 404);
  assert.equal(Object.hasOwn((await fixture.request('/health')).body, 'stores'), false);
});

test('읽기 함수만으로 활성화되고 기동·health는 가게를 읽지 않는다', async () => {
  let calls = 0;
  const fixture = createFixture({
    readStoreRows: async () => { calls += 1; return [ROW]; }, config: { db: undefined },
  });
  const health = (await fixture.request('/health')).body;
  assert.deepEqual(health.stores, { lunch: EMPTY_HEALTH, cafe: EMPTY_HEALTH });
  const { stores, ...existing } = health;
  assert.deepEqual(existing, (await createFixture().request('/health')).body);
  assert.equal(Object.keys(health).at(-1), 'stores');
  assert.equal(calls, 0);
  assert.equal((await fixture.request('/stores?mode=lunch')).status, 200);
  assert.equal(calls, 1);
});

test('초기 DB 실패는 503이고 5분간 재호출하지 않으며 health에는 코드만 남긴다', async () => {
  let calls = 0;
  const fixture = createFixture({ readStoreRows: async () => {
    calls += 1;
    throw Object.assign(new Error('접속 실패 secret-pw'), { code: 'ECONNREFUSED' });
  } });
  const first = await fixture.request('/stores?mode=lunch');
  assert.equal(first.status, 503);
  assert.deepEqual(first.body, { ok: false, reason: 'stores-unavailable' });
  assert.ok(!JSON.stringify(first.body).includes('secret-pw'));
  fixture.tick(5 * MINUTE - 1);
  assert.deepEqual((await fixture.request('/stores?mode=lunch')).body, first.body);
  assert.equal(calls, 1);
  assert.deepEqual((await fixture.request('/health')).body.stores, {
    lunch: { ...EMPTY_HEALTH, error: 'ECONNREFUSED' }, cafe: EMPTY_HEALTH,
  });
  fixture.tick(1);
  assert.equal((await fixture.request('/stores?mode=lunch')).status, 503);
  assert.equal(calls, 2);
});

test('5분 이내에는 캐시를 쓰고 두 모드의 캐시·갱신 시각은 독립적이다', async () => {
  const calls = [];
  const fixture = createFixture({ readStoreRows: async (kind) => { calls.push(kind); return [ROW]; } });
  const first = await fixture.request('/stores?mode=lunch');
  fixture.tick(4 * MINUTE);
  const cafe = await fixture.request('/stores?mode=cafe');
  fixture.tick(MINUTE - 1);
  assert.deepEqual((await fixture.request('/stores?mode=lunch')).body, first.body);
  assert.deepEqual(calls, ['식사', '카페']);
  fixture.tick(1);
  assert.deepEqual((await fixture.request('/stores?mode=cafe')).body, cafe.body);
  assert.deepEqual((await fixture.request('/stores?mode=lunch')).body, first.body);
  await setImmediate();
  assert.deepEqual(calls, ['식사', '카페', '식사']);
  assert.deepEqual((await fixture.request('/health')).body.stores, {
    lunch: { count: 1, loadedAt: new Date(START + 5 * MINUTE).toISOString(), error: null },
    cafe: { count: 1, loadedAt: cafe.body.updatedAt, error: null },
  });
});

test('동시에 온 첫 요청은 모드별 하나의 읽기를 기다린다', async () => {
  const pending = Promise.withResolvers();
  const calls = [];
  const fixture = createFixture({ readStoreRows: (kind) => { calls.push(kind); return pending.promise; } });
  let completed = false;
  const first = fixture.request('/stores?mode=lunch').then((result) => { completed = true; return result; });
  const second = fixture.request('/stores?mode=lunch');
  const cafe = fixture.request('/stores?mode=cafe');
  await setImmediate();
  assert.equal(completed, false);
  assert.deepEqual(calls, ['식사', '카페']);
  pending.resolve([ROW]);
  const results = await Promise.all([first, second, cafe]);
  assert.ok(results.every((result) => result.status === 200));
  assert.deepEqual(results[0].body, results[1].body);
});

test('백그라운드 갱신 실패 시 옛 목록·시각과 health 성공 정보를 보존한다', async () => {
  let calls = 0;
  const fixture = createFixture({ readStoreRows: async () => {
    if (++calls === 1) return [ROW];
    throw Object.assign(new Error('갱신 실패'), { code: 'STORE_DB_TIMEOUT' });
  } });
  const first = await fixture.request('/stores?mode=lunch');
  fixture.tick(5 * MINUTE);
  const stale = await fixture.request('/stores?mode=lunch');
  assert.equal(stale.status, 200);
  assert.deepEqual(stale.body, first.body);
  await setImmediate();
  assert.deepEqual((await fixture.request('/health')).body.stores.lunch, {
    count: 1, loadedAt: first.body.updatedAt, error: 'STORE_DB_TIMEOUT',
  });
  fixture.tick(5 * MINUTE - 1);
  assert.deepEqual((await fixture.request('/stores?mode=lunch')).body, first.body);
  assert.equal(calls, 2);
  fixture.tick(6 * 60 * MINUTE - (10 * MINUTE - 1));
  assert.deepEqual((await fixture.request('/stores?mode=lunch')).body, first.body);
  await setImmediate();
  assert.equal(calls, 3);
  fixture.tick(1);
  const expired = await fixture.request('/stores?mode=lunch');
  assert.equal(expired.status, 503);
  assert.deepEqual(expired.body, { ok: false, reason: 'stores-unavailable' });
  assert.equal(calls, 3);
  fixture.tick(5 * MINUTE);
  assert.equal((await fixture.request('/stores?mode=lunch')).status, 503);
  assert.equal(calls, 4);
});

test('6시간을 넘긴 캐시는 새 읽기를 기다리며 실패하면 503이다', async () => {
  const pending = Promise.withResolvers();
  let calls = 0;
  const fixture = createFixture({ readStoreRows: () => ++calls === 1 ? [ROW] : pending.promise });
  await fixture.request('/stores?mode=lunch');
  fixture.tick(6 * 60 * MINUTE + 1);
  let completed = false;
  const result = fixture.request('/stores?mode=lunch').then((value) => { completed = true; return value; });
  await setImmediate();
  assert.equal(completed, false);
  assert.equal(calls, 2);
  pending.reject(new Error('읽기 실패'));
  assert.equal((await result).status, 503);
});

test('5분 뒤의 요청은 옛 목록을 즉시 주고 갱신을 공유한 뒤 새 목록·시각을 준다', async () => {
  const pending = Promise.withResolvers();
  let calls = 0;
  const fixture = createFixture({ readStoreRows: () => ++calls === 1 ? [ROW] : pending.promise });
  const first = await fixture.request('/stores?mode=lunch');
  fixture.tick(5 * MINUTE);
  const stale = await Promise.all([
    fixture.request('/stores?mode=lunch'), fixture.request('/stores?mode=lunch'),
  ]);
  assert.ok(stale.every((result) => result.status === 200));
  assert.deepEqual(stale.map((result) => result.body), [first.body, first.body]);
  assert.equal(calls, 2);
  fixture.tick(1000);
  pending.resolve([{ ...ROW, name: '새 가게' }]);
  await setImmediate();
  const fresh = await fixture.request('/stores?mode=lunch');
  assert.deepEqual(fresh.body, {
    ok: true, mode: 'lunch', stores: [{ ...STORE, name: '새 가게' }],
    updatedAt: new Date(START + 5 * MINUTE + 1000).toISOString(),
  });
  assert.equal(calls, 2);
});

test('한 모드의 실패는 다른 모드의 읽기를 막지 않고 재시도 성공은 오류를 지운다', async () => {
  const calls = [];
  let failed = true;
  const fixture = createFixture({ readStoreRows: async (kind) => {
    calls.push(kind);
    if (kind === '식사' && failed) throw new Error('점심 실패');
    return [ROW];
  } });
  assert.equal((await fixture.request('/stores?mode=lunch')).status, 503);
  assert.equal((await fixture.request('/stores?mode=cafe')).status, 200);
  assert.deepEqual((await fixture.request('/health')).body.stores, {
    lunch: { ...EMPTY_HEALTH, error: 'store-read-failed' },
    cafe: { count: 1, loadedAt: new Date(START).toISOString(), error: null },
  });
  failed = false;
  fixture.tick(5 * MINUTE);
  assert.equal((await fixture.request('/stores?mode=lunch')).status, 200);
  assert.deepEqual((await fixture.request('/health')).body.stores.lunch, {
    count: 1, loadedAt: new Date(START + 5 * MINUTE).toISOString(), error: null,
  });
  assert.deepEqual(calls, ['식사', '카페', '식사']);
});

test('빈 목록도 정상 응답이며 변환할 수 없는 DB 결과는 503이다', async () => {
  const empty = createFixture({ readStoreRows: async () => [] });
  assert.deepEqual((await empty.request('/stores?mode=cafe')).body, {
    ok: true, mode: 'cafe', stores: [], updatedAt: new Date(START).toISOString(),
  });
  assert.equal((await empty.request('/health')).body.stores.cafe.count, 0);
  const invalid = createFixture({ readStoreRows: async () => ({}) });
  assert.equal((await invalid.request('/stores?mode=lunch')).status, 503);
  assert.equal((await invalid.request('/health')).body.stores.lunch.error, 'store-read-failed');
});

test('health는 허용된 오류 코드만 공개하고 오류 문장과 비밀번호는 숨긴다', async (t) => {
  for (const code of [undefined, 'secret-pw', 'econnrefused', 'A'.repeat(41), 1045, '', 'ECONNREFUSED\n', 'ER_ACCESS_DENIED_ERROR', 'STORE_DB_TIMEOUT', 'A'.repeat(40)]) {
    await t.test(`code=${JSON.stringify(code)}`, async () => {
      const fixture = createFixture({ readStoreRows: async () => {
        throw Object.assign(new Error('접속 문장 secret-pw'), { code });
      } });
      assert.equal((await fixture.request('/stores?mode=lunch')).status, 503);
      const health = (await fixture.request('/health')).body;
      const valid = ['ER_ACCESS_DENIED_ERROR', 'STORE_DB_TIMEOUT', 'A'.repeat(40)].includes(code);
      assert.deepEqual(health.stores.lunch, { ...EMPTY_HEALTH, error: valid ? code : 'store-read-failed' });
      assert.ok(!JSON.stringify(health).includes('secret-pw'));
      assert.ok(!JSON.stringify(health).includes('접속 문장'));
    });
  }
});

test('실패 로그는 비밀번호를 모두 가린 뒤 제어문자를 지우고 문장을 200자로 자른다', async () => {
  for (const { password, message, expected } of [
    { password: 'secret-pw', message: 'secret-pw\nsecret-pw\t실패\u0000', expected: '*** *** 실패 ' },
    { password: 'secret-pw', message: 'x'.repeat(198) + 'secret-pw', expected: 'x'.repeat(198) + '**' },
    { password: 'sec\nret', message: 'sec\nret\n실패', expected: '*** 실패' },
    { password: '', message: '원문', expected: '원문' },
    { password: 123, message: '원문', expected: '원문' },
  ]) {
    const logs = [];
    const fixture = createFixture({
      readStoreRows: async () => { throw Object.assign(new Error(message), { code: 'ECONNREFUSED' }); },
      config: { db: { password } }, logger: { error: (...args) => logs.push(args) },
    });
    assert.equal((await fixture.request('/stores?mode=lunch')).status, 503);
    assert.deepEqual(logs, [[`[stores] lunch 읽기 실패: ECONNREFUSED ${expected}`]]);
  }
});

test('logger.error가 없거나 실패해도 DB 오류는 503으로 처리한다', async () => {
  for (const logger of [{}, { error() { throw new Error('로그 실패'); } }]) {
    const fixture = createFixture({ readStoreRows: async () => { throw new Error('DB 실패'); }, logger });
    const result = await fixture.request('/stores?mode=lunch');
    assert.equal(result.status, 503);
    assert.deepEqual(result.body, { ok: false, reason: 'stores-unavailable' });
    assert.equal((await fixture.request('/health')).body.stores.lunch.error, 'store-read-failed');
  }
});
