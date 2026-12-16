import assert from 'node:assert/strict';
import test from 'node:test';
import { parseNotices } from '../js/notice.js';
import {
  NOTICE_DB_NAME, NOTICE_HEADER, noticeQuery, dbRowsToNoticeTable, dbRowsToNotices, publicNotices,
} from '../server/notices.js';

const ROW = {
  id: 'notice-1', start_date: '2026-12-16', end_date: null,
  title: ' 공지 ', content: '첫 줄\n다음 줄', button: '', link: 'https://example.com',
};

test('공지 쿼리는 지정 DB의 켜진 행을 만든 순서와 문자열 날짜로 읽는다', () => {
  assert.equal(noticeQuery('lunch_selector_db'),
    "SELECT id, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date, "
    + "DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date, title, content, button, link "
    + 'FROM `lunch_selector_db`.notice WHERE enabled = 1 ORDER BY seq');
  for (const name of ['a', 'A_09', 'a'.repeat(64)]) {
    assert.ok(NOTICE_DB_NAME.test(name));
    assert.ok(noticeQuery(name).includes('FROM `' + name + '`.notice'));
  }
  for (const name of ['lunch-db', 'a b', 'a`b', 'a;b', '', 'a'.repeat(65), undefined, null, 1, {}]) {
    assert.throws(() => noticeQuery(name), { message: '공지 DB 이름 형식 오류' });
  }
});

test('공지 DB 행은 시트 칸 순서와 TRUE로 바뀌며 입력과 머리글을 보존한다', () => {
  const rows = Object.freeze([Object.freeze({ ...ROW, enabled: 0 })]);
  const original = structuredClone(rows);
  const table = dbRowsToNoticeTable(rows);
  assert.deepEqual(table, [
    ['ID', '사용', '시작일', '종료일', '제목', '내용', '버튼', '링크'],
    ['notice-1', 'TRUE', '2026-12-16', '', ' 공지 ', '첫 줄\n다음 줄', '', 'https://example.com'],
  ]);
  assert.deepEqual(rows, original);
  assert.ok(Object.isFrozen(NOTICE_HEADER));
  assert.notEqual(table[0], NOTICE_HEADER);
  table[0][0] = '수정';
  assert.equal(dbRowsToNoticeTable(rows)[0][0], 'ID');
});

test('공지 행의 null과 없는 칸은 빈 글자이고 다른 값은 문자열이다', () => {
  assert.deepEqual(dbRowsToNoticeTable([
    { id: 1, start_date: null, end_date: undefined, title: false, content: 42, button: 0 }, {},
  ]).slice(1), [
    ['1', 'TRUE', '', '', 'false', '42', '0', ''],
    ['', 'TRUE', '', '', '', '', '', ''],
  ]);
  assert.deepEqual(dbRowsToNoticeTable([]), [[...NOTICE_HEADER]]);
  assert.deepEqual(dbRowsToNotices([]), []);
  for (const rows of [undefined, null, {}, 'rows', 1, new Set()]) {
    assert.throws(() => dbRowsToNoticeTable(rows), { message: '공지 행 형식 오류' });
    assert.throws(() => dbRowsToNotices(rows), { message: '공지 행 형식 오류' });
  }
});

test('공지 정규화는 CSV 표와 같으며 줄바꿈·버튼 기본값·HTTPS 규칙을 공유한다', () => {
  const rows = Object.freeze([
    Object.freeze({ ...ROW }),
    Object.freeze({ ...ROW, id: 'notice-2', link: 'http://example.com', button: '열기' }),
  ]);
  const original = structuredClone(rows);
  const notices = dbRowsToNotices(rows);
  assert.deepEqual(notices, parseNotices([
    [...NOTICE_HEADER],
    ['notice-1', 'TRUE', '2026-12-16', '', ' 공지 ', '첫 줄\n다음 줄', '', 'https://example.com'],
    ['notice-2', 'TRUE', '2026-12-16', '', ' 공지 ', '첫 줄\n다음 줄', '열기', 'http://example.com'],
  ]));
  assert.equal(notices[0].content, '첫 줄\n다음 줄');
  assert.equal(notices[0].button, '자세히 보기');
  assert.equal(notices[0].end, '');
  assert.equal(notices[1].link, '');
  assert.equal(notices[1].button, '');
  assert.deepEqual(rows, original);
});

test('형식이 틀린 ID·날짜·기간·빈 제목과 내용은 기존 공지 파서에서 빠진다', () => {
  const invalid = [
    { id: 'bad_id' }, { start_date: '2026-02-30' }, { end_date: '2026-12-15' },
    { title: ' ' }, { content: '' },
  ].map((patch) => ({ ...ROW, ...patch }));
  assert.deepEqual(dbRowsToNotices(invalid), []);
  assert.equal(dbRowsToNotices([...invalid, ROW]).length, 1);
});

test('공개 공지는 시작일과 종료일을 포함해 기간 안에서만 나온다', () => {
  const notices = dbRowsToNotices([{ ...ROW, end_date: '2026-12-18' }]);
  for (const [today, count] of [
    ['2026-12-15', 0], ['2026-12-16', 1], ['2026-12-17', 1],
    ['2026-12-18', 1], ['2026-12-19', 0],
  ]) assert.equal(publicNotices(notices, today).length, count, today);
  assert.equal(publicNotices(dbRowsToNotices([ROW]), '2099-01-01').length, 1);
});

test('공개 목록은 일곱 칸만 복사하며 순서와 입력을 보존하고 개수를 제한하지 않는다', () => {
  const notices = Object.freeze(dbRowsToNotices([
    { ...ROW, id: 'first', start_date: '2026-12-15' },
    { ...ROW, id: 'second' }, { ...ROW, id: 'third' }, { ...ROW, id: 'fourth' },
  ]).map(Object.freeze));
  const original = structuredClone(notices);
  const result = publicNotices(notices, '2026-12-16');
  assert.deepEqual(result.map(({ id }) => id), ['first', 'second', 'third', 'fourth']);
  for (let index = 0; index < result.length; index += 1) {
    assert.deepEqual(Object.keys(result[index]), ['id', 'start', 'end', 'title', 'content', 'button', 'link']);
    assert.notEqual(result[index], notices[index]);
  }
  result[0].title = '수정';
  assert.deepEqual(notices, original);
});
