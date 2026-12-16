import assert from 'node:assert/strict';
import test from 'node:test';
import { activeNotices } from '../js/notice.js';
import { dbRowsToNotices } from '../server/notices.js';
import {
  ADMIN_LIMITS, NOTICE_FIELDS, adminNoticeQueries, insertValues, updateValues,
  readNoticeBody, noticeStatus, adminNotice, adminNoticeList,
} from '../server/admin-notices.js';

const TODAY = '2026-12-16';
const BODY = { id: 'abc', enabled: true, start: TODAY, end: '', title: '제목', content: '내용', button: '', link: '' };
const ROW = { id: 'abc', enabled: 1, start_date: TODAY, end_date: null, title: '제목', content: '내용',
  button: null, link: null, created_at: '2026-12-15 12:34:56', updated_at: '2026-12-16 11:22:33' };
const problem = (field, reason, extra = {}) => ({ field, reason, ...extra });

test('문장 다섯 개는 지정한 조회 칸과 값 자리 순서를 쓰며 불변이다', () => {
  const table = '`lunch_selector_db`.notice';
  const select = "SELECT id, enabled, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date, "
    + "DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date, title, content, button, link, "
    + "DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at, "
    + `DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at FROM ${table}`;
  const queries = adminNoticeQueries('lunch_selector_db');
  assert.deepEqual(queries, {
    list: `${select} ORDER BY seq`, one: `${select} WHERE id = ?`,
    insert: `INSERT INTO ${table} (id, enabled, start_date, end_date, title, content, button, link) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    update: `UPDATE ${table} SET enabled = ?, start_date = ?, end_date = ?, title = ?, content = ?, button = ?, link = ? WHERE id = ?`,
    remove: `DELETE FROM ${table} WHERE id = ?`,
  });
  assert.ok(Object.isFrozen(queries));
  for (const name of ['lunch-db', 'a b', 'a`b', 'a;b', '', 'a'.repeat(65), undefined, 1]) {
    assert.throws(() => adminNoticeQueries(name), { message: '공지 DB 이름 형식 오류' });
  }
  for (const enabled of [true, false]) {
    const values = { ...BODY, enabled };
    assert.deepEqual(insertValues(values), ['abc', enabled ? 1 : 0, TODAY, null, '제목', '내용', null, null]);
    assert.deepEqual(updateValues('fixed', values), [enabled ? 1 : 0, TODAY, null, '제목', '내용', null, null, 'fixed']);
    assert.equal(queries.insert.match(/\?/g).length, insertValues(values).length);
    assert.equal(queries.update.match(/\?/g).length, updateValues('fixed', values).length);
  }
  const full = { ...BODY, end: TODAY, button: '버튼', link: 'https://a.test/' };
  assert.deepEqual(insertValues(full), ['abc', 1, TODAY, TODAY, '제목', '내용', '버튼', 'https://a.test/']);
});

test('입력은 다듬고 선택 칸은 빈 문자열로 만들며 입력과 모르는 키는 보존한다', () => {
  for (const absent of [undefined, null, '']) {
    const input = Object.freeze({ ...BODY, id: ' abc ', start: ` ${TODAY} `,
      title: ' 제목 ', content: '\n내용\n', end: absent, button: absent, link: absent, extra: 1 });
    assert.deepEqual(readNoticeBody(input), { ok: true, values: BODY });
    assert.equal(input.title, ' 제목 ');
  }
  assert.equal(readNoticeBody({ ...BODY, button: '버튼' }).ok, true);
  assert.deepEqual(NOTICE_FIELDS, Object.keys(BODY));
  assert.ok(Object.isFrozen(NOTICE_FIELDS));
  assert.ok(Object.isFrozen(ADMIN_LIMITS));
});

test('형 오류가 있으면 형 문제만 칸 순서대로 반환한다', () => {
  for (const field of ['id', 'start', 'title', 'content']) {
    for (const value of [1, null, undefined]) {
      assert.deepEqual(readNoticeBody({ ...BODY, [field]: value }), { ok: false, problems: [problem(field, 'type')] });
    }
  }
  for (const field of ['end', 'button', 'link']) {
    assert.deepEqual(readNoticeBody({ ...BODY, [field]: 1 }), { ok: false, problems: [problem(field, 'type')] });
  }
  for (const value of ['true', 1, undefined, null]) {
    assert.deepEqual(readNoticeBody({ ...BODY, enabled: value, title: '' }), { ok: false, problems: [problem('enabled', 'type')] });
  }
  assert.deepEqual(readNoticeBody({ id: 1, enabled: 'true', start: 1, end: 1, title: null, content: 1, button: 1, link: 1 }),
    { ok: false, problems: NOTICE_FIELDS.map((field) => problem(field, 'type')) });
});

test('사이트 규칙의 이유와 관리 링크 규칙을 유지한다', () => {
  for (const [field, value, reason] of [
    ['id', '', 'required'], ['id', 'a b', 'format'], ['id', '공지', 'format'], ['id', 'a'.repeat(41), 'format'],
    ['start', '', 'required'], ['start', '2026-02-30', 'format'], ['start', '2026/12/16', 'format'],
    ['end', '2026-13-01', 'format'], ['end', '2026-12-15', 'before-start'],
    ['title', ' ', 'required'], ['content', '', 'required'],
    ['link', 'http://a.test', 'https-only'], ['link', 'https://', 'https-only'],
  ]) assert.deepEqual(readNoticeBody({ ...BODY, [field]: value }), { ok: false, problems: [problem(field, reason)] });
  assert.equal(readNoticeBody({ ...BODY, end: TODAY }).ok, true);
  assert.deepEqual(readNoticeBody({ ...BODY, start: 'invalid', end: TODAY }).problems, [problem('start', 'format')]);
  assert.deepEqual(readNoticeBody({ ...BODY, id: '', start: '', end: 'invalid', title: '', content: '', link: 'http://a.test/' }).problems,
    [problem('id', 'required'), problem('start', 'required'), problem('end', 'format'), problem('title', 'required'), problem('content', 'required'), problem('link', 'https-only')]);
});

test('길이는 코드 포인트로 세며 링크 오류가 길이보다 우선한다', () => {
  assert.deepEqual({ ...ADMIN_LIMITS }, { title: 100, content: 5000, button: 40, link: 2000 });
  for (const [field, limit] of [['title', 100], ['content', 5000], ['button', 40], ['link', 2000]]) {
    const prefix = field === 'link' ? 'https://a.test/' : '';
    const value = prefix + '가'.repeat(limit - prefix.length);
    assert.equal(readNoticeBody({ ...BODY, [field]: value }).ok, true);
    assert.deepEqual(readNoticeBody({ ...BODY, [field]: value + '가' }).problems, [problem(field, 'too-long', { limit })]);
  }
  assert.equal(readNoticeBody({ ...BODY, title: '😀'.repeat(100) }).ok, true);
  assert.deepEqual(readNoticeBody({ ...BODY, title: '😀'.repeat(101) }).problems, [problem('title', 'too-long', { limit: 100 })]);
  assert.deepEqual(readNoticeBody({ ...BODY, link: 'http://' + 'a'.repeat(2000) }).problems, [problem('link', 'https-only')]);
});

test('제목 길이와 링크 문제는 칸 순서대로 반환한다', () => {
  assert.deepEqual(readNoticeBody({ ...BODY, title: '가'.repeat(101), link: 'http://a.test' }).problems, [
    { field: 'title', reason: 'too-long', limit: 100 },
    { field: 'link', reason: 'https-only' },
  ]);
});

test('수정 ID는 URL 값으로 고정하고 본문에서 생략하거나 같은 값만 허용한다', () => {
  for (const id of [undefined, null, 'abc', ' abc ']) {
    assert.deepEqual(readNoticeBody({ ...BODY, id }, { id: 'abc' }), { ok: true, values: BODY });
  }
  for (const id of ['abd', 'ABC', '', 'a b']) {
    assert.deepEqual(readNoticeBody({ ...BODY, id }, { id: 'abc' }).problems, [problem('id', 'immutable')]);
  }
  assert.deepEqual(readNoticeBody({ ...BODY, id: 1 }, { id: 'abc' }).problems, [problem('id', 'type')]);
});

test('상태는 시작일과 종료일 당일을 포함하고 꺼짐이 우선한다', () => {
  const notice = { ...BODY, end: '2026-12-20' };
  for (const [today, status] of [['2026-12-15', 'scheduled'], [TODAY, 'live'], ['2026-12-20', 'live'], ['2026-12-21', 'ended']]) {
    assert.equal(noticeStatus(notice, today), status);
    assert.equal(noticeStatus({ ...notice, enabled: false }, today), 'off');
  }
  assert.equal(noticeStatus(BODY, '2027-01-01'), 'live');
});

test('행 변환은 정확한 키와 원래 DB 시각 및 문제 목록을 제공한다', () => {
  for (const [enabled, expected] of [[1, true], [0, false], ['1', true]]) {
    assert.deepEqual(adminNotice({ ...ROW, enabled }, TODAY), {
      ...BODY, enabled: expected, createdAt: ROW.created_at, updatedAt: ROW.updated_at,
      status: expected ? 'live' : 'off', problems: [],
    });
  }
  assert.deepEqual(adminNotice({ ...ROW, title: '', link: 'http://a.test/' }, TODAY).problems,
    [problem('title', 'required'), problem('link', 'https-only')]);
  const empty = adminNotice({ enabled: 0 }, TODAY);
  for (const field of ['id', 'start', 'end', 'title', 'content', 'button', 'link', 'createdAt', 'updatedAt']) assert.equal(empty[field], '');
  assert.equal(adminNotice({ ...ROW, title: 123 }, TODAY).title, '123');
});

test('사이트 노출 순서는 같은 파서와 기간·정렬·최대 3개 규칙을 쓴다', () => {
  const rows = [
    ...['2026-12-12', '2026-12-13', TODAY, TODAY, '2026-12-14'].map((start_date, i) => ({ ...ROW, id: `n-${i}`, start_date })),
    { ...ROW, id: 'off', enabled: 0 }, { ...ROW, id: 'future', start_date: '2026-12-17' },
    { ...ROW, id: 'past', start_date: '2026-12-10', end_date: '2026-12-15' }, { ...ROW, id: 'invalid', title: '' },
  ];
  const before = structuredClone(rows);
  const result = adminNoticeList(rows, TODAY);
  assert.deepEqual(result.map(({ id }) => id), rows.map(({ id }) => id));
  assert.deepEqual(result.map(({ siteOrder }) => siteOrder), [null, null, 2, 1, 3, null, null, null, null]);
  assert.deepEqual(result.filter(({ siteOrder }) => siteOrder).sort((a, b) => a.siteOrder - b.siteOrder).map(({ id }) => id),
    activeNotices(dbRowsToNotices(rows.filter((row) => Number(row.enabled) === 1)), TODAY, {}).map(({ id }) => id));
  assert.deepEqual(rows, before);
  assert.deepEqual(adminNoticeList([], TODAY), []);
});
