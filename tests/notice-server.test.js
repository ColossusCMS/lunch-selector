import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildNoticesUrl, parseNoticesResponse, fetchServerNotices, loadNoticesWithFallback,
} from '../js/notice-server.js';
import { parseNotices } from '../js/notice.js';

const header = ['ID', '사용', '시작일', '종료일', '제목', '내용', '버튼', '링크'];
const notice = {
  id: 'notice-1', start: '2026-12-16', end: '2026-12-31', title: '공지 제목',
  content: '첫 줄\n둘째 줄', button: '보러 가기', link: 'https://example.com/notice',
};
const table = (notices) => [header, ...notices.map((item) => [
  item.id, 'TRUE', item.start, item.end ?? '', item.title, item.content,
  item.button ?? '', item.link ?? '',
])];
const payload = { ok: true, notices: [notice], updatedAt: '2026-12-16T01:00:00.000Z' };
const expected = parseNotices(table([notice]));
const sheetTable = table([{ ...notice, id: 'sheet-notice', title: '비상 공지' }]);
const sheetNotices = parseNotices(sheetTable);
const serverUrl = 'https://server.example';

test('parseNoticesResponse: 시트와 같은 결과와 받은 순서의 row를 만들고 입력은 보존한다', () => {
  const source = structuredClone({ ...payload, notices: [notice, { ...notice, id: 'notice-2' }] });
  const before = structuredClone(source);
  const result = parseNoticesResponse(source);
  assert.deepEqual(result, parseNotices(table(source.notices)));
  assert.deepEqual(result.map((item) => item.row), [2, 3]);
  assert.deepEqual(Object.keys(result[0]), ['id', 'enabled', 'start', 'end', 'title', 'content', 'row', 'link', 'button']);
  assert.notEqual(result[0], source.notices[0]);
  assert.deepEqual(source, before);
});

test('parseNoticesResponse: 선택 칸의 누락·null은 빈 글자로 해석한다', () => {
  const { end, button, link, ...required } = notice;
  for (const item of [required, { ...required, end: null, button: null, link: null },
    { ...required, end: undefined, button: undefined, link: undefined }]) {
    const [result] = parseNoticesResponse({ ok: true, notices: [item] });
    assert.deepEqual(result, {
      ...required, enabled: true, row: 2, end: '', button: '', link: '',
    });
  }
});

test('parseNoticesResponse: HTTPS 링크와 버튼 기본 글씨는 기존 검사 규칙을 따른다', () => {
  for (const button of ['', null, undefined]) {
    const [result] = parseNoticesResponse({ ok: true, notices: [{ ...notice, button }] });
    assert.equal(result.button, '자세히 보기');
    assert.equal(result.link, notice.link);
  }
  const [result] = parseNoticesResponse({ ok: true, notices: [{ ...notice, link: 'http://example.com' }] });
  assert.equal(result.link, '');
  assert.equal(result.button, '');
});

test('parseNoticesResponse: 잘못된 ID·날짜·필수 내용은 그 공지만 빠진다', () => {
  for (const invalid of [
    { id: 'bad_id' }, { start: '2026-02-30' }, { end: '2026-02-30' },
    { end: '2026-12-15' }, { title: ' ' }, { content: '' },
  ]) {
    const result = parseNoticesResponse({ ok: true, notices: [
      { ...notice, id: 'invalid', ...invalid }, notice,
    ] });
    assert.deepEqual(result, [{ ...expected[0], row: 3 }]);
  }
});

test('parseNoticesResponse: 빈 목록은 정상이고 updatedAt은 검사하지 않는다', () => {
  assert.deepEqual(parseNoticesResponse({ ok: true, notices: [] }), []);
  for (const updatedAt of [undefined, null, 1, '날짜 아님']) {
    assert.deepEqual(parseNoticesResponse({ ...payload, updatedAt }), expected);
  }
});

test('parseNoticesResponse: 실패 응답과 목록 형식 오류를 거부한다', () => {
  for (const invalid of [null, undefined, {}, { ...payload, ok: false }, { ...payload, ok: 'true' },
    { ok: true }, { ...payload, notices: null }, { ...payload, notices: {} },
    { ...payload, notices: '공지' }]) {
    assert.equal(parseNoticesResponse(invalid), null);
  }
});

test('parseNoticesResponse: 객체·필드의 형식이 하나라도 틀리면 전체 응답을 거부한다', () => {
  for (const invalid of [null, [], '공지', 1]) {
    assert.equal(parseNoticesResponse({ ok: true, notices: [notice, invalid] }), null);
  }
  for (const key of ['id', 'start', 'title', 'content']) {
    const missing = { ...notice };
    delete missing[key];
    assert.equal(parseNoticesResponse({ ok: true, notices: [notice, missing] }), null, `${key} 누락`);
    for (const value of [undefined, null, 1, true, {}, []]) {
      assert.equal(parseNoticesResponse({ ok: true, notices: [notice, { ...notice, [key]: value }] }),
        null, `${key}: ${JSON.stringify(value)}`);
    }
  }
  for (const key of ['end', 'button', 'link']) {
    for (const value of [1, false, {}, []]) {
      assert.equal(parseNoticesResponse({ ok: true, notices: [notice, { ...notice, [key]: value }] }),
        null, `${key}: ${JSON.stringify(value)}`);
    }
  }
});

test('buildNoticesUrl: 공지 경로를 붙인다', () => {
  assert.equal(buildNoticesUrl('https://x'), 'https://x/notices');
});

test('fetchServerNotices: 200 응답을 해석하고 요청 주소와 중단 신호를 넘긴다', async () => {
  let signal;
  const result = await fetchServerNotices('/notices', async (url, options) => {
    assert.equal(url, '/notices');
    signal = options.signal;
    return Response.json(payload);
  });
  assert.deepEqual(result, { ok: true, notices: expected });
  assert.ok(signal instanceof AbortSignal);
  assert.equal(signal.aborted, false);
});

test('fetchServerNotices: 빈 목록도 성공으로 반환한다', async () => {
  assert.deepEqual(await fetchServerNotices('/notices', async () => Response.json({ ok: true, notices: [] })),
    { ok: true, notices: [] });
});

test('fetchServerNotices: 200 이외 응답은 본문을 읽지 않고 HTTP 사유를 반환한다', async () => {
  for (const status of [201, 204, 404, 503]) {
    let read = false;
    const response = { status, json: async () => { read = true; return payload; } };
    assert.deepEqual(await fetchServerNotices('/notices', async () => response),
      { ok: false, reason: `http-${status}` });
    assert.equal(read, false);
  }
});

test('fetchServerNotices: 잘못된 JSON과 계약은 shape로 반환한다', async () => {
  for (const response of [new Response('{'), Response.json({ ok: true, notices: [{}] }),
    Response.json({ ok: false }), { status: 200, json: () => { throw new Error('본문 오류'); } }]) {
    assert.deepEqual(await fetchServerNotices('/notices', async () => response), { ok: false, reason: 'shape' });
  }
});

test('fetchServerNotices: 동기·비동기 연결 실패 모두 network로 반환한다', async () => {
  for (const fetchFn of [() => { throw new Error('offline'); }, async () => { throw new Error('offline'); }]) {
    assert.deepEqual(await fetchServerNotices('/notices', fetchFn), { ok: false, reason: 'network' });
  }
});

test('fetchServerNotices: 응답이 없으면 마감하고 요청을 중단한다', async () => {
  let signal;
  const result = await fetchServerNotices('/notices', (_, options) => {
    signal = options.signal;
    return new Promise(() => {});
  }, { timeout: 10 });
  assert.deepEqual(result, { ok: false, reason: 'timeout' });
  assert.equal(signal.aborted, true);
});

test('fetchServerNotices: 본문 대기 중에도 마감하고 요청을 중단한다', async () => {
  let signal;
  let reading = false;
  const result = await fetchServerNotices('/notices', async (_, options) => {
    signal = options.signal;
    return { status: 200, json: () => { reading = true; return new Promise(() => {}); } };
  }, { timeout: 10 });
  assert.deepEqual(result, { ok: false, reason: 'timeout' });
  assert.equal(reading, true);
  assert.equal(signal.aborted, true);
});

test('fetchServerNotices: 중단에 반응해 요청이 reject해도 timeout을 유지한다', async () => {
  assert.deepEqual(await fetchServerNotices('/notices', (_, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }), { timeout: 10 }), { ok: false, reason: 'timeout' });
});

test('loadNoticesWithFallback: 서버 주소가 비면 서버와 경고 없이 시트만 읽는다', async () => {
  let reads = 0;
  const result = await loadNoticesWithFallback({
    serverUrl: '', fetchFn: () => assert.fail('서버 요청 금지'), warn: () => assert.fail('경고 금지'),
    readSheet: async () => { reads += 1; return sheetTable; },
  });
  assert.deepEqual(result, sheetNotices);
  assert.equal(reads, 1);
});

test('loadNoticesWithFallback: 서버 정상·빈 목록 모두 시트와 경고 없이 그대로 쓴다', async () => {
  for (const notices of [[notice], []]) {
    let reads = 0;
    const warnings = [];
    const result = await loadNoticesWithFallback({
      serverUrl, fetchFn: async (url) => {
        assert.equal(url, `${serverUrl}/notices`);
        return Response.json({ ok: true, notices });
      },
      readSheet: async () => { reads += 1; return sheetTable; },
      warn: (message) => warnings.push(message),
    });
    assert.deepEqual(result, parseNotices(table(notices)));
    assert.equal(reads, 0);
    assert.deepEqual(warnings, []);
  }
});

test('loadNoticesWithFallback: 서버 실패마다 사유를 한 번 경고하고 시트를 읽는다', async (t) => {
  for (const [reason, fetchFn] of [
    ['network', () => { throw new Error('offline'); }],
    ['timeout', () => new Promise(() => {})],
    ['http-503', async () => new Response(null, { status: 503 })],
    ['shape', async () => Response.json({ ok: true, notices: [{}] })],
    ['shape', async () => new Response('{')],
  ]) {
    await t.test(reason, async () => {
      const warnings = [];
      let reads = 0;
      const result = await loadNoticesWithFallback({
        serverUrl, fetchFn, serverTimeout: 10, warn: (message) => warnings.push(message),
        readSheet: async () => { reads += 1; return sheetTable; },
      });
      assert.deepEqual(result, sheetNotices);
      assert.equal(reads, 1);
      assert.deepEqual(warnings, [`공지 서버를 쓰지 못해 시트를 읽습니다: ${reason}`]);
    });
  }
});

test('loadNoticesWithFallback: 서버 실패 뒤 시트 함수가 없으면 빈 목록과 경고 한 번이다', async () => {
  const warnings = [];
  assert.deepEqual(await loadNoticesWithFallback({
    serverUrl, fetchFn: async () => new Response(null, { status: 503 }),
    warn: (message) => warnings.push(message),
  }), []);
  assert.deepEqual(warnings, ['공지 서버를 쓰지 못해 시트를 읽습니다: http-503']);
});

test('loadNoticesWithFallback: 서버와 시트가 모두 실패하면 시트 오류를 그대로 던진다', async () => {
  const error = new Error('시트 연결 실패');
  const warnings = [];
  await assert.rejects(loadNoticesWithFallback({
    serverUrl, fetchFn: async () => new Response(null, { status: 503 }),
    readSheet: async () => { throw error; }, warn: (message) => warnings.push(message),
  }), (actual) => actual === error);
  assert.deepEqual(warnings, ['공지 서버를 쓰지 못해 시트를 읽습니다: http-503']);
});

test('loadNoticesWithFallback: 서버 주소도 시트 함수도 없으면 빈 목록이다', async () => {
  assert.deepEqual(await loadNoticesWithFallback({
    serverUrl: '', fetchFn: () => assert.fail('서버 요청 금지'), warn: () => assert.fail('경고 금지'),
  }), []);
});
