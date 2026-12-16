import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { ADMIN_FILES, ADMIN_CSP, BODY_LIMIT, createAdminApp } from '../server/admin-app.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TOKEN = 't'.repeat(40);
const BODY = { id: 'notice-1', enabled: true, start: '2026-12-16', end: '', title: '제목', content: '내용', button: '', link: '' };
const ROW = { id: BODY.id, enabled: 1, start_date: BODY.start, end_date: null,
  title: BODY.title, content: BODY.content, button: null, link: null, created_at: '2026-12-16 01:00:00', updated_at: '2026-12-16 01:00:00' };

function fixture({ store = {}, now = () => Date.parse('2026-12-16T01:00:00Z'), rootDir = ROOT, logger, changed } = {}) {
  const calls = [], logs = [];
  let invalidations = 0;
  const noticeStore = Object.fromEntries(Object.entries({ list: [ROW], insert: ROW, update: ROW, remove: true })
    .map(([name, result]) => [name, async (...args) => {
      calls.push([name, ...args]);
      return Object.hasOwn(store, name) ? store[name](...args) : result;
    }]));
  const { handler } = createAdminApp({
    admin: { token: TOKEN, db: { password: 'secret-pw' }, siteUrl: 'https://colossuscms.github.io/lunch-selector/' },
    noticeStore, now, rootDir, logger: logger ?? { error: (...args) => logs.push(args) },
    onNoticesChanged: () => { invalidations += 1; changed?.(); },
  });
  return {
    calls, logs, get invalidations() { return invalidations; },
    async request(url = '/api/notices', { method = 'GET', authorization = `Bearer ${TOKEN}`, headers = {}, body, chunks, forbidBody = false } = {}) {
      let reads = 0;
      const response = { headers: {} };
      await handler({ url, method, headers: { authorization, origin: 'https://example.test', ...headers },
        async *[Symbol.asyncIterator]() {
          assert.equal(forbidBody, false, '본문을 읽으면 안 된다');
          for (const chunk of chunks ?? [JSON.stringify(body ?? BODY)]) { reads += 1; yield chunk; }
        },
      }, {
        setHeader(name, value) { response.headers[name] = value; },
        writeHead(status) { response.status = status; },
        end(value) { response.text = value == null ? '' : value.toString(); },
      });
      assertLogArguments(logs);
      response.reads = reads;
      if (response.headers['Content-Type'] === 'application/json; charset=utf-8') response.body = JSON.parse(response.text);
      assert.equal(response.headers['Cache-Control'], 'no-store');
      assert.equal(response.headers['X-Content-Type-Options'], 'nosniff');
      assert.equal(response.headers['Referrer-Policy'], 'no-referrer');
      assert.equal(response.headers['X-Frame-Options'], 'DENY');
      assert.equal(response.headers['Content-Security-Policy'], ADMIN_CSP);
      assert.ok(Object.keys(response.headers).every((name) => !name.toLowerCase().startsWith('access-control-allow-')));
      return response;
    },
  };
}
const json = { 'content-type': 'application/json' };
function assertLogArguments(logs) {
  for (const args of logs) {
    assert.equal(args.length, 1);
    assert.equal(typeof args[0], 'string');
  }
}
function failure(response, status, reason) {
  assert.equal(response.status, status);
  assert.deepEqual(response.body, { ok: false, reason });
}

test('인증이 모든 API 경로와 메서드보다 먼저이며 토큰이 응답·로그에 남지 않는다', async () => {
  const f = fixture();
  for (const authorization of [null, '', 'Bearer ', `Bearer\t${TOKEN}`, `Bearer  ${TOKEN}`, `Basic ${TOKEN}`, `Bearer ${'x'.repeat(40)}`, 'Bearer short', `Bearer ${TOKEN}extra`, [`Bearer ${TOKEN}`]]) {
    for (const [url, method] of [['/api/notices', 'GET'], ['/api/notices', 'OPTIONS'], ['/api/unknown', 'GET']]) {
      const result = await f.request(url, { authorization, method, forbidBody: true });
      failure(result, 401, 'unauthorized');
      assert.equal(result.headers['WWW-Authenticate'], 'Bearer');
      assert.ok(!result.text.includes(TOKEN));
    }
  }
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.logs, []);
  assert.equal(f.invalidations, 0);
  assert.equal((await f.request('/api/notices', { authorization: `bearer ${TOKEN}` })).status, 200);
});

test('목록과 한국 자정 경계는 가짜 시각을 사용하고 본문을 읽지 않는다', async () => {
  for (const [time, today] of [['2026-12-15T14:59:59Z', '2026-12-15'], ['2026-12-15T15:00:00Z', '2026-12-16']]) {
    const f = fixture({ now: () => Date.parse(time) });
    const response = await f.request('/api/notices?x=1', { forbidBody: true });
    assert.equal(response.status, 200);
    assert.equal(response.body.ok, true);
    assert.equal(response.body.today, today);
    assert.equal(response.body.notices[0].siteOrder, today === BODY.start ? 1 : null);
    assert.deepEqual(f.calls, [['list']]);
    assert.equal(f.invalidations, 0);
  }
});

test('저장은 다듬은 값을 한 번 쓰고 단일 공지에는 사이트 순서가 없다', async () => {
  const f = fixture();
  const result = await f.request('/api/notices', { method: 'POST', headers: json, body: { ...BODY, title: ' 제목 ', content: '\n내용\n' } });
  assert.equal(result.status, 201);
  assert.equal(result.body.ok, true);
  assert.equal(result.body.notice.id, BODY.id);
  assert.equal(Object.hasOwn(result.body.notice, 'siteOrder'), false);
  assert.deepEqual(f.calls, [['insert', BODY]]);
  assert.equal(f.invalidations, 1);
});

test('잘못된 공지는 명세의 칸별 문제를 반환하고 DB와 캐시에 닿지 않는다', async () => {
  for (const [body, problems] of [
    [{ id: 'a b', enabled: false, start: '2026-12-20', end: '2026-12-19', title: '', content: 'c', link: 'http://a.test' },
      [{ field: 'id', reason: 'format' }, { field: 'end', reason: 'before-start' }, { field: 'title', reason: 'required' }, { field: 'link', reason: 'https-only' }]],
    [{ id: 'n-1', enabled: false, start: '2026/12/16', title: '가'.repeat(101), content: 'c' },
      [{ field: 'start', reason: 'format' }, { field: 'title', reason: 'too-long', limit: 100 }]],
  ]) {
    const f = fixture();
    const result = await f.request('/api/notices', { method: 'POST', headers: json, body });
    assert.equal(result.status, 400);
    assert.deepEqual(result.body, { ok: false, reason: 'invalid-notice', problems });
    assert.deepEqual(f.calls, []);
    assert.equal(f.invalidations, 0);
  }
});

test('중복·없는 공지와 DB 실패도 쓰기를 시도했으면 캐시를 한 번 비운다', async () => {
  for (const [method, name, value, status, reason, logged] of [
    ['POST', 'insert', Object.assign(new Error('duplicate'), { code: 'ER_DUP_ENTRY' }), 409, 'duplicate-id', false],
    ['POST', 'insert', null, 503, 'db-unavailable', true],
    ['PUT', 'update', null, 404, 'not-found', false],
    ['DELETE', 'remove', false, 404, 'not-found', false],
    ...[['POST', 'insert'], ['PUT', 'update'], ['DELETE', 'remove']].map(([method, name]) =>
      [method, name, Object.assign(new Error('timeout'), { code: 'ADMIN_DB_TIMEOUT' }), 503, 'db-unavailable', true]),
  ]) {
    const f = fixture({ store: { [name]: async () => { if (value instanceof Error) throw value; return value; } } });
    failure(await f.request(method === 'POST' ? '/api/notices' : '/api/notices/notice-1', { method, headers: json }), status, reason);
    assert.equal(f.calls.length, 1);
    assert.equal(f.invalidations, 1);
    assert.equal(f.logs.length, logged ? 1 : 0);
    if (method === 'POST' && value === null) assert.deepEqual(f.logs[0], ['[admin] 저장 실패: admin-db-failed 저장 뒤 다시 읽기 결과 없음']);
  }
});

test('수정·켜고 끄기·삭제 계약과 변경 불가 ID를 지킨다', async () => {
  for (const enabled of [true, false]) {
    const f = fixture({ store: { update: async () => ({ ...ROW, enabled: enabled ? 1 : 0 }) } });
    const result = await f.request('/api/notices/notice-1', { method: 'PUT', headers: json, body: { ...BODY, enabled, id: null } });
    assert.equal(result.status, 200);
    assert.equal(result.body.notice.enabled, enabled);
    assert.deepEqual(f.calls, [['update', 'notice-1', { ...BODY, enabled }]]);
    assert.equal(f.invalidations, 1);
  }
  const f = fixture();
  const invalid = await f.request('/api/notices/notice-1', { method: 'PUT', headers: json, body: { ...BODY, id: 'other' } });
  assert.deepEqual(invalid.body, { ok: false, reason: 'invalid-notice', problems: [{ field: 'id', reason: 'immutable' }] });
  assert.equal(invalid.status, 400);
  assert.deepEqual(f.calls, []);
  assert.equal(f.invalidations, 0);
  const removed = await f.request('/api/notices/notice-1', { method: 'DELETE', forbidBody: true });
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.body, { ok: true, id: 'notice-1' });
  assert.deepEqual(f.calls, [['remove', 'notice-1']]);
  assert.equal(f.invalidations, 1);
});

test('캐시 콜백 예외는 성공한 쓰기 응답을 바꾸지 않는다', async () => {
  for (const method of ['POST', 'PUT', 'DELETE']) {
    const f = fixture({ changed() { throw new Error('callback'); } });
    const response = await f.request(method === 'POST' ? '/api/notices' : '/api/notices/notice-1', { method, headers: json });
    assert.equal(response.status, method === 'POST' ? 201 : 200);
    assert.equal(f.invalidations, 1);
  }
});

test('JSON 미디어 형식과 64KB 바이트 경계를 지키고 초과 본문을 끝까지 소비한다', async () => {
  for (const type of [undefined, 'text/plain']) {
    const f = fixture();
    failure(await f.request('/api/notices', { method: 'POST', headers: { 'content-type': type }, forbidBody: true }), 415, 'unsupported-media-type');
    assert.equal(f.invalidations, 0);
    assert.deepEqual(f.calls, []);
  }
  for (const type of ['application/json; charset=utf-8', 'Application/JSON']) {
    assert.equal((await fixture().request('/api/notices', { method: 'POST', headers: { 'content-type': type } })).status, 201);
  }
  const f = fixture();
  failure(await f.request('/api/notices', { method: 'POST', headers: { ...json, 'content-length': String(BODY_LIMIT + 1) }, forbidBody: true }), 413, 'body-too-large');
  const declared = await f.request('/api/notices', { method: 'POST', headers: { ...json, 'content-length': '100000' }, forbidBody: true });
  failure(declared, 413, 'body-too-large');
  assert.equal(declared.reads, 0);
  const overflow = await f.request('/api/notices', { method: 'POST', headers: json,
    chunks: [Buffer.alloc(32768), Buffer.alloc(32769), Buffer.from('end')] });
  failure(overflow, 413, 'body-too-large');
  assert.equal(overflow.reads, 3);
  assert.deepEqual(f.calls, []);
  assert.equal(f.invalidations, 0);
  const encoded = JSON.stringify({ ...BODY, extra: '' });
  const padded = encoded.slice(0, -2) + ' '.repeat(BODY_LIMIT - Buffer.byteLength(encoded)) + '"}';
  assert.equal(Buffer.byteLength(padded), BODY_LIMIT);
  assert.equal((await fixture().request('/api/notices', { method: 'POST', headers: json, chunks: [padded] })).status, 201);
});

test('잘못된 JSON과 객체 아닌 JSON은 쓰기 없이 거절한다', async () => {
  for (const value of ['{', 'null', '[]', '"문자열"', '1']) {
    const f = fixture();
    failure(await f.request('/api/notices', { method: 'POST', headers: json, chunks: [value] }), 400, 'invalid-json');
    assert.deepEqual(f.calls, []);
    assert.equal(f.invalidations, 0);
  }
});

test('정상 API 경로의 메서드와 일반 미등록 경로를 구분한다', async () => {
  const f = fixture();
  for (const [path, methods, allow] of [['/api/notices', ['PUT', 'DELETE', 'OPTIONS'], 'GET, POST'], ['/api/notices/notice-1', ['GET', 'POST'], 'PUT, DELETE']]) {
    for (const method of methods) {
      const response = await f.request(path, { method, forbidBody: true });
      failure(response, 405, 'method-not-allowed');
      assert.equal(response.headers.Allow, allow);
    }
  }
  failure(await f.request('/api/unknown'), 404, 'not-found');
  assert.deepEqual(f.calls, []);
  assert.equal(f.invalidations, 0);
});

test('정적 허용 목록은 지정한 10개 경로와 파일·형식으로 정확히 닫혀 있다', async () => {
  const js = 'text/javascript; charset=utf-8', css = 'text/css; charset=utf-8';
  assert.deepEqual([...ADMIN_FILES], [
    ['/', ['server/admin/index.html', 'text/html; charset=utf-8']],
    ['/admin/admin.js', ['server/admin/admin.js', js]],
    ['/admin/admin-logic.js', ['server/admin/admin-logic.js', js]],
    ['/admin/admin.css', ['server/admin/admin.css', css]],
    ['/css/style.css', ['css/style.css', css]],
    ...['dialogs', 'feedback', 'rating', 'notice-markup', 'notice'].map((name) => [`/js/${name}.js`, [`js/${name}.js`, js]]),
  ]);
  const f = fixture();
  for (const [path, [file, type]] of ADMIN_FILES) {
    const result = await f.request(path, { authorization: null, forbidBody: true });
    assert.equal(result.status, 200, path);
    assert.equal(result.headers['Content-Type'], type);
    assert.equal(result.text, await readFile(join(ROOT, file), 'utf8'));
    const rejected = await f.request(path, { method: 'POST', forbidBody: true });
    failure(rejected, 405, 'method-not-allowed');
    assert.equal(rejected.headers.Allow, 'GET');
  }
  assert.equal((await f.request('/js/dialogs.js?v=abc123')).status, 200);
  assert.deepEqual(f.calls, []);
});

test('허용 파일의 import와 HTML 자원은 모두 허용 목록에 있다', async () => {
  for (const [path, [file]] of ADMIN_FILES) {
    const source = await readFile(join(ROOT, file), 'utf8');
    const pattern = file.endsWith('.js') ? /\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]/g
      : file.endsWith('.html') ? /\b(?:src|href)=["']([^"']+)["']/g : null;
    if (!pattern) continue;
    for (const match of source.matchAll(pattern)) {
      const target = new URL(match[1] ?? match[2], 'http://admin.test' + path);
      assert.equal(target.origin, 'http://admin.test');
      assert.ok(ADMIN_FILES.has(target.pathname), `${path}: ${target.pathname}`);
    }
  }
});

test('일반 미등록 정적 경로는 모두 404이며 다른 파일을 읽지 않는다', async () => {
  const f = fixture();
  for (const path of ['/index.html', '/admin', '/admin/', '/js/app.js', '/js/config.js', '/server/index.js', '/package.json', '/missing.css']) {
    failure(await f.request(path, { authorization: null, forbidBody: true }), 404, 'not-found');
  }
  assert.deepEqual(f.calls, []);
});

test('지정된 허용 목록 밖 고정 경로는 가짜 요청에서 404다', async () => {
  const f = fixture();
  for (const path of [
    '/server/config.json', '/js/../server/index.js', '/js/%2e%2e/server/index.js',
    '/%2e%2e/%2e%2e/etc/passwd', '/js/dialogs.js/', '/JS/dialogs.js', '/js/dialogs.js%00',
    '//etc/passwd', 'http://other.test/server/config.json', '/__proto__', '/constructor',
    '/js/dialogs.js%2f..%2f..%2fserver%2findex.js',
  ]) {
    failure(await f.request(path, { forbidBody: true }), 404, 'not-found');
  }
  assert.deepEqual(f.calls, []);
});

test('지정된 잘못된 관리 API 경로는 인증 뒤 저장소 호출 없이 404다', async () => {
  const f = fixture();
  for (const path of ['/api/notices/', '/api/notices/a/b', '/api/notices/a%20b', '/api/notices/' + 'a'.repeat(41), '/api/notices/공지']) {
    failure(await f.request(path, { forbidBody: true }), 404, 'not-found');
  }
  assert.deepEqual(f.calls, []);
  assert.equal(f.invalidations, 0);
});

test('원본 경로는 정규화하지 않고 쿼리만 파일 선택에서 제외한다', async () => {
  const f = fixture();
  for (const path of ['/x/../js/dialogs.js', 'http://admin.test/js/dialogs.js', '/js/dialogs.js#a']) {
    failure(await f.request(path, { forbidBody: true }), 404, 'not-found');
  }
  for (const [path, file] of [
    ['/js/dialogs.js?a?b', 'js/dialogs.js'],
    ['/js/notice.js?../../server/config.json', 'js/notice.js'],
  ]) {
    const result = await f.request(path, { forbidBody: true });
    assert.equal(result.status, 200);
    assert.equal(result.text, await readFile(join(ROOT, file), 'utf8'));
  }
  assert.deepEqual(f.calls, []);
});

test('정상 저장소 이미지 이름만 공개 사이트로 넘기고 미등록 형식은 거절한다', async () => {
  const f = fixture();
  const result = await f.request('/images/notice/beta-poster.png', { authorization: null, forbidBody: true });
  assert.equal(result.status, 302);
  assert.equal(result.headers.Location, 'https://colossuscms.github.io/lunch-selector/images/notice/beta-poster.png');
  assert.equal(result.text, '');
  for (const path of ['/images/notice/a.svg', '/images/notice/', '/images/notice/../x.png', '/images/notice/a/b.png', '/images/notice/%2e%2e.png']) {
    failure(await f.request(path, { forbidBody: true }), 404, 'not-found');
  }
  const post = await f.request('/images/notice/a.png', { method: 'POST', forbidBody: true });
  failure(post, 405, 'method-not-allowed');
  assert.equal(post.headers.Allow, 'GET');
});

test('파일 실패는 500과 파일명·오류 코드만 기록한다', async () => {
  const f = fixture({ rootDir: join(ROOT, 'missing-admin-test-root') });
  failure(await f.request('/'), 500, 'internal-error');
  assert.deepEqual(f.logs, [['[admin] 파일 읽기 실패: server/admin/index.html ENOENT']]);
});

test('DB 실패 로그는 비밀값을 가린 뒤 제어문자와 길이를 제한한다', async () => {
  for (const code of ['ECONNREFUSED', undefined, 'lowercase', 'A'.repeat(41), 1, TOKEN]) {
    const f = fixture({ store: { list: async () => { throw Object.assign(new Error(`secret-pw\n${TOKEN}\t` + '가'.repeat(240)), { code }); } } });
    const result = await f.request();
    failure(result, 503, 'db-unavailable');
    assert.equal(f.logs.length, 1);
    const expected = code === 'ECONNREFUSED' ? code : 'admin-db-failed';
    assert.deepEqual(f.logs[0], [`[admin] 목록 실패: ${expected} ` + ('*** *** ' + '가'.repeat(240)).slice(0, 200)]);
    assert.ok(!result.text.includes('secret-pw'));
    assert.ok(!result.text.includes(TOKEN));
  }
  const logs = [];
  for (const logger of [{}, { error(...args) { logs.push(args); throw new Error('logger'); } }]) {
    failure(await fixture({ logger, store: { list: async () => { throw new Error('failed'); } } }).request(), 503, 'db-unavailable');
  }
  assert.equal(logs.length, 1);
  assertLogArguments(logs);
});

test('예상하지 못한 처리 예외는 가린 문자열 로그와 500을 준다', async () => {
  const f = fixture({ now: () => { throw new Error(`secret-pw ${TOKEN}`); } });
  failure(await f.request(), 500, 'internal-error');
  assert.deepEqual(f.logs, [['[admin] 처리 실패: admin-db-failed *** ***']]);
});
