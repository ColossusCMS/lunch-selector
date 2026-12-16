import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { createApp } from '../server/app.js';

const MINUTE = 60_000;
const START = Date.parse('2026-12-16T02:10:00.000Z');
const ORIGIN = 'https://colossuscms.github.io';
const ROW = {
  id: 'notice-1', start_date: '2026-12-16', end_date: null,
  title: '공지', content: '공지 내용', button: null, link: null,
};
const NOTICE = {
  id: 'notice-1', start: '2026-12-16', end: '',
  title: '공지', content: '공지 내용', button: '', link: '',
};
const EMPTY_HEALTH = { count: null, loadedAt: null, error: null };

function createFixture({
  readNoticeRows, readStoreRows, start = START, logger = { error() {} }, config = {},
} = {}) {
  let time = start;
  const { handler } = createApp({
    config: { allowedOrigins: [ORIGIN], db: { password: 'secret-pw' }, ...config },
    now: () => time, logger, readNoticeRows, readStoreRows,
    fetchFn: () => assert.fail('외부 요청을 하면 안 된다'),
  });
  return {
    tick: (milliseconds) => { time += milliseconds; },
    async request(url = '/notices', { origin, method = 'GET' } = {}) {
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

function assertFailure(result, status = 503, reason = 'notices-unavailable') {
  assert.equal(result.status, status);
  assert.deepEqual(result.body, { ok: false, reason });
}

test('/notices는 일곱 칸 목록과 조회 시각·공통 헤더를 반환하고 쿼리를 무시한다', async () => {
  let calls = 0;
  const fixture = createFixture({ readNoticeRows: async (...args) => {
    assert.deepEqual(args, []);
    calls += 1;
    return [ROW];
  } });
  const first = await fixture.request('/notices', { origin: ORIGIN });
  assert.equal(first.status, 200);
  assert.deepEqual(first.body, { ok: true, notices: [NOTICE], updatedAt: new Date(START).toISOString() });
  assert.deepEqual(first.headers, {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': ORIGIN, Vary: 'Origin',
  });
  const queried = await fixture.request('/notices?x=1', { origin: 'https://example.com' });
  assert.deepEqual(queried.body, first.body);
  assert.equal(queried.headers['Access-Control-Allow-Origin'], undefined);
  assert.equal(queried.headers.Vary, undefined);
  assert.equal(calls, 1);
});

test('빈 행과 기간 밖 공지는 200 빈 목록이고 상태의 공지 수도 0이다', async () => {
  for (const rows of [[], [
    { ...ROW, id: 'past', start_date: '2026-12-01', end_date: '2026-12-15' },
    { ...ROW, id: 'future', start_date: '2026-12-17' },
  ]]) {
    const fixture = createFixture({ readNoticeRows: async () => rows });
    const result = await fixture.request();
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { ok: true, notices: [], updatedAt: new Date(START).toISOString() });
    assert.deepEqual((await fixture.request('/health')).body.notices,
      { count: 0, loadedAt: result.body.updatedAt, error: null });
  }
});

test('읽기 함수가 없으면 공지는 404이며 POST와 OPTIONS는 DB를 읽지 않는다', async () => {
  for (const readNoticeRows of [undefined, null, {}, 'reader', 1]) {
    const fixture = createFixture({ readNoticeRows });
    assertFailure(await fixture.request(), 404, 'not-found');
    assert.deepEqual((await fixture.request('/health')).body, { ok: true });
    assertFailure(await fixture.request('/notices', { method: 'POST' }), 405, 'method-not-allowed');
  }
  const fixture = createFixture({ readNoticeRows: () => assert.fail('DB를 읽으면 안 된다') });
  const post = await fixture.request('/notices', { method: 'POST' });
  assertFailure(post, 405, 'method-not-allowed');
  assert.equal(post.headers.Allow, 'GET, OPTIONS');
  const options = await fixture.request('/notices', { method: 'OPTIONS', origin: ORIGIN });
  assert.equal(options.status, 204);
  assert.equal(options.body, undefined);
  assert.equal(options.headers['Access-Control-Allow-Origin'], ORIGIN);
  assert.equal(options.headers['Access-Control-Allow-Methods'], 'GET, OPTIONS');
});

test('기동과 health는 읽지 않고 상태는 공개 공지 수와 stores·notices·recommend 순서다', async () => {
  let calls = 0;
  const fixture = createFixture({
    readNoticeRows: async () => { calls += 1; return [ROW, { ...ROW, id: 'future', start_date: '2026-12-17' }]; },
    readStoreRows: () => assert.fail('가게를 읽으면 안 된다'),
    config: { db: undefined, recoApi: { url: 'http://api.test', token: 'test-token' } },
  });
  const initial = (await fixture.request('/health')).body;
  assert.deepEqual(Object.keys(initial), ['ok', 'stores', 'notices', 'recommend']);
  assert.deepEqual(initial.notices, EMPTY_HEALTH);
  assert.equal(calls, 0);
  await fixture.request();
  assert.deepEqual((await fixture.request('/health')).body.notices,
    { count: 1, loadedAt: new Date(START).toISOString(), error: null });
  assert.equal(calls, 1);
  const both = createFixture({ readNoticeRows: async () => [], readStoreRows: async () => [] });
  assert.deepEqual(Object.keys((await both.request('/health')).body), ['ok', 'stores', 'notices']);
});

test('5분 안에는 재사용하고 갱신 요청에는 옛 값, 다음 요청에는 새 값과 시각을 준다', async () => {
  let calls = 0;
  let rows = [ROW];
  const fixture = createFixture({ readNoticeRows: async () => { calls += 1; return rows; } });
  const first = await fixture.request();
  fixture.tick(5 * MINUTE - 1);
  assert.deepEqual((await fixture.request()).body, first.body);
  assert.equal(calls, 1);
  rows = [{ ...ROW, title: '새 공지' }];
  fixture.tick(1);
  assert.deepEqual((await fixture.request()).body, first.body);
  await setImmediate();
  assert.deepEqual((await fixture.request()).body, {
    ok: true, notices: [{ ...NOTICE, title: '새 공지' }],
    updatedAt: new Date(START + 5 * MINUTE).toISOString(),
  });
  assert.equal(calls, 2);
  rows = [];
  fixture.tick(5 * MINUTE);
  await fixture.request();
  await setImmediate();
  assert.deepEqual((await fixture.request()).body.notices, []);
});

test('동시에 온 첫 요청은 한 번의 읽기를 함께 기다린다', async () => {
  let calls = 0;
  let completed = false;
  const pending = Promise.withResolvers();
  const fixture = createFixture({ readNoticeRows: () => { calls += 1; return pending.promise; } });
  const first = fixture.request().then((result) => { completed = true; return result; });
  const second = fixture.request('/notices?x=1');
  await setImmediate();
  assert.equal(calls, 1);
  assert.equal(completed, false);
  pending.resolve([ROW]);
  const results = await Promise.all([first, second]);
  assert.equal(results[0].status, 200);
  assert.deepEqual(results[0].body, results[1].body);
});

test('한국 자정 직전에는 예정 공지를 숨기고 5분 전이어도 자정 뒤에는 다시 읽는다', async () => {
  let calls = 0;
  const fixture = createFixture({
    start: Date.parse('2026-12-15T14:59:00.000Z'),
    readNoticeRows: async () => { calls += 1; return [ROW]; },
  });
  assert.deepEqual((await fixture.request()).body.notices, []);
  fixture.tick(MINUTE);
  const today = await fixture.request();
  assert.equal(today.status, 200);
  assert.deepEqual(today.body.notices, [NOTICE]);
  assert.equal(today.body.updatedAt, '2026-12-15T15:00:00.000Z');
  assert.equal(calls, 2);
});

test('한국 자정 뒤 읽기가 실패하면 어제 목록을 주지 않고 503을 준다', async () => {
  let calls = 0;
  const fixture = createFixture({
    start: Date.parse('2026-12-16T14:59:00.000Z'),
    readNoticeRows: async () => {
      if (++calls === 1) return [ROW];
      throw Object.assign(new Error('실패'), { code: 'ECONNREFUSED' });
    },
  });
  assert.deepEqual((await fixture.request()).body.notices, [NOTICE]);
  fixture.tick(MINUTE);
  assertFailure(await fixture.request());
  assert.equal(calls, 2);
});

test('첫 읽기 실패는 503이고 5분 동안 재시도하지 않으며 이후 성공하면 오류를 지운다', async () => {
  let calls = 0;
  const fixture = createFixture({ readNoticeRows: async () => {
    if (++calls === 1) throw Object.assign(new Error('secret-pw 접속 실패'), { code: 'ECONNREFUSED' });
    return [ROW];
  } });
  const first = await fixture.request();
  assertFailure(first);
  assert.ok(!JSON.stringify(first.body).includes('secret-pw'));
  fixture.tick(5 * MINUTE - 1);
  assertFailure(await fixture.request());
  assert.equal(calls, 1);
  assert.deepEqual((await fixture.request('/health')).body.notices, { ...EMPTY_HEALTH, error: 'ECONNREFUSED' });
  fixture.tick(1);
  assert.equal((await fixture.request()).status, 200);
  assert.equal(calls, 2);
  assert.deepEqual((await fixture.request('/health')).body.notices,
    { count: 1, loadedAt: new Date(START + 5 * MINUTE).toISOString(), error: null });
});

test('갱신 실패는 같은 날 옛 목록과 성공 상태를 보존하되 6시간 뒤에는 503이다', async () => {
  let calls = 0;
  const fixture = createFixture({ readNoticeRows: async () => {
    if (++calls === 1) return [ROW];
    throw Object.assign(new Error('갱신 실패'), { code: 'NOTICE_DB_TIMEOUT' });
  } });
  const first = await fixture.request();
  fixture.tick(5 * MINUTE);
  assert.deepEqual((await fixture.request()).body, first.body);
  await setImmediate();
  assert.deepEqual((await fixture.request('/health')).body.notices,
    { count: 1, loadedAt: first.body.updatedAt, error: 'NOTICE_DB_TIMEOUT' });
  fixture.tick(5 * MINUTE - 1);
  assert.deepEqual((await fixture.request()).body, first.body);
  assert.equal(calls, 2);
  fixture.tick(6 * 60 * MINUTE - (10 * MINUTE - 1));
  assert.deepEqual((await fixture.request()).body, first.body);
  await setImmediate();
  assert.equal(calls, 3);
  fixture.tick(1);
  assertFailure(await fixture.request());
  assert.equal(calls, 3);
});

test('오류 상태는 형식에 맞는 코드만 담고 비밀번호와 메시지는 노출하지 않는다', async () => {
  for (const code of [undefined, 'secret-pw', 'lowercase', 'A'.repeat(41), 123, 'ER_ACCESS_DENIED_ERROR', 'A'.repeat(40)]) {
    const fixture = createFixture({ readNoticeRows: async () => {
      throw Object.assign(new Error('접속 문장 secret-pw'), { code });
    } });
    assertFailure(await fixture.request());
    const health = (await fixture.request('/health')).body;
    assert.deepEqual(health.notices, {
      ...EMPTY_HEALTH,
      error: ['ER_ACCESS_DENIED_ERROR', 'A'.repeat(40)].includes(code) ? code : 'notice-read-failed',
    });
    assert.ok(!JSON.stringify(health).includes('secret-pw'));
    assert.ok(!JSON.stringify(health).includes('접속 문장'));
  }
});

test('공지 실패 로그는 비밀번호를 가린 뒤 제어문자와 길이를 제한한다', async () => {
  for (const { password, message, expected } of [
    { password: 'secret-pw', message: 'secret-pw\nsecret-pw\t실패\u0000', expected: '*** *** 실패 ' },
    { password: 'secret-pw', message: 'x'.repeat(198) + 'secret-pw', expected: 'x'.repeat(198) + '**' },
    { password: 'sec\nret', message: 'sec\nret\n실패', expected: '*** 실패' },
    { password: '', message: '원문', expected: '원문' },
    { password: 123, message: '원문', expected: '원문' },
  ]) {
    const logs = [];
    const fixture = createFixture({
      readNoticeRows: async () => { throw Object.assign(new Error(message), { code: 'ECONNREFUSED' }); },
      config: { db: { password } }, logger: { error: (...args) => logs.push(args) },
    });
    assertFailure(await fixture.request());
    assert.deepEqual(logs, [[`[notices] 읽기 실패: ECONNREFUSED ${expected}`]]);
  }
});

test('로그 함수가 없거나 예외를 던져도 공지 읽기 실패는 503이다', async () => {
  for (const logger of [{}, { error() { throw new Error('기록 실패'); } }]) {
    const fixture = createFixture({ readNoticeRows: async () => { throw new Error('DB 실패'); }, logger });
    assertFailure(await fixture.request());
    assert.equal((await fixture.request('/health')).body.notices.error, 'notice-read-failed');
  }
});

test('읽기가 한국 자정을 걸치면 읽기 완료 후 날짜로 공지를 고른다', async () => {
  const fixture = createFixture({
    start: Date.parse('2026-12-16T14:59:59.000Z'),
    readNoticeRows: async () => {
      fixture.tick(2000);
      return [
        { ...ROW, id: 'tomorrow', start_date: '2026-12-17' },
        { ...ROW, id: 'ends-today', start_date: '2026-12-10', end_date: '2026-12-16' },
      ];
    },
  });
  const result = await fixture.request();
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    ok: true, notices: [{ ...NOTICE, id: 'tomorrow', start: '2026-12-17' }],
    updatedAt: '2026-12-16T15:00:01.000Z',
  });
});

// 기존 도우미를 바꾸지 않고 공개 캐시 비우기 API를 확인한다.
function createClearFixture({ readNoticeRows, config = {} } = {}) {
  const { handler, clearNoticeCache } = createApp({
    config: { allowedOrigins: [], ...config }, now: () => START, readNoticeRows,
    logger: { error() {} }, fetchFn: () => assert.fail('외부 요청을 하면 안 된다'),
  });
  return {
    clearNoticeCache,
    async request(url = '/notices', method = 'GET') {
      const result = {};
      await handler({ url, method, headers: {} }, {
        setHeader() {}, writeHead: (status) => { result.status = status; },
        end: (body) => { result.body = body === undefined ? undefined : JSON.parse(body); },
      });
      return result;
    },
  };
}

test('공개 공지 캐시를 비우면 성공 health는 보존하고 TTL 안에도 새 목록을 기다린다', async () => {
  let rows = [ROW];
  let calls = 0;
  const pending = Promise.withResolvers();
  const fixture = createClearFixture({ readNoticeRows: () => {
    calls += 1;
    return calls === 1 ? rows : pending.promise;
  } });
  assert.equal((await fixture.request()).status, 200);
  const health = (await fixture.request('/health')).body.notices;
  rows = [{ ...ROW, title: '새 공지' }];
  fixture.clearNoticeCache();
  assert.deepEqual((await fixture.request('/health')).body.notices, health);
  let completed = false;
  const next = fixture.request().then((result) => { completed = true; return result; });
  await setImmediate();
  assert.equal(calls, 2);
  assert.equal(completed, false);
  pending.resolve(rows);
  const result = await next;
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.notices, [{ ...NOTICE, title: '새 공지' }]);
});

test('공개 공지 캐시를 비워도 마지막 오류 health는 보존한다', async () => {
  const fixture = createClearFixture({ readNoticeRows: async () => {
    throw Object.assign(new Error('실패'), { code: 'ECONNREFUSED' });
  } });
  assertFailure(await fixture.request());
  const health = (await fixture.request('/health')).body.notices;
  fixture.clearNoticeCache();
  assert.deepEqual((await fixture.request('/health')).body.notices, health);
  assert.equal(health.error, 'ECONNREFUSED');
});

test('공지 읽기가 없는 앱도 캐시 비우기 함수를 안전하게 제공한다', async () => {
  const fixture = createClearFixture();
  assert.equal(typeof fixture.clearNoticeCache, 'function');
  assert.doesNotThrow(() => fixture.clearNoticeCache());
  assert.deepEqual((await fixture.request('/health')).body, { ok: true });
  assertFailure(await fixture.request(), 404, 'not-found');
});

test('공개 앱은 관리 설정이 있어도 관리 경로를 제공하지 않는다', async () => {
  for (const config of [{}, { admin: { token: 't'.repeat(40), port: 8789 } }]) {
    const fixture = createClearFixture({ config });
    for (const path of ['/api/notices', '/', '/admin/admin.js']) {
      assertFailure(await fixture.request(path), 404, 'not-found');
    }
    assertFailure(await fixture.request('/api/notices', 'POST'), 405, 'method-not-allowed');
  }
});
