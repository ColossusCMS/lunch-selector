import assert from 'node:assert/strict';
import test from 'node:test';
import { NOTICE_ID, httpsLink, noticeProblems, parseNotices } from '../js/notice.js';

const fields = { id: 'notice-1', start: '2026-12-16', end: '', title: '제목', content: '내용' };

test('공지 검사 정상값과 ID 정규식 경계', () => {
  assert.deepEqual(noticeProblems(fields), []);
  assert.equal(NOTICE_ID.global, false);
  for (const id of ['a', 'A0-', 'a'.repeat(40)]) assert.equal(NOTICE_ID.test(id), true);
});

test('칸별 필수·형식·기간 검사와 문제 없는 종료일', () => {
  const cases = [
    ['id', '', 'required'], ['id', '공지-1', 'format'], ['id', 'a b', 'format'],
    ['id', 'a'.repeat(41), 'format'], ['start', '', 'required'],
    ...['2026-02-30', '2026/12/16', '2026-1-1'].map((value) => ['start', value, 'format']),
    ['end', '2026-13-01', 'format'], ['end', '2026-12-15', 'before-start'],
    ['title', '', 'required'], ['content', '', 'required'],
  ];
  for (const [field, value, reason] of cases) {
    assert.deepEqual(noticeProblems({ ...fields, [field]: value }), [{ field, reason }]);
  }
  for (const end of ['', fields.start, '2026-12-17']) {
    assert.deepEqual(noticeProblems({ ...fields, end }), []);
  }
  assert.deepEqual(noticeProblems({ ...fields, start: 'invalid', end: '2026-12-15' }),
    [{ field: 'start', reason: 'format' }]);
});

test('여러 문제는 칸마다 하나씩 지정 순서로 반환한다', () => {
  assert.deepEqual(noticeProblems({ id: '', start: '', end: 'bad', title: '', content: '' }), [
    { field: 'id', reason: 'required' }, { field: 'start', reason: 'required' },
    { field: 'end', reason: 'format' }, { field: 'title', reason: 'required' },
    { field: 'content', reason: 'required' },
  ]);
});

// 규칙 분리 전의 파서를 보존해 출력과 중복 행 처리 순서의 회귀를 확인한다.
const ENABLED = new Set(['TRUE', 'O', 'Y']);
const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

function legacyParseNotices(rows) {
  const headers = (rows[0] ?? []).map((cell) => cell.trim().toLowerCase());
  const columns = Object.fromEntries(['id', '사용', '시작일', '종료일', '제목', '내용', '버튼', '링크']
    .map((label) => [label, headers.indexOf(label)]));
  if (['id', '사용', '시작일', '제목', '내용'].some((label) => columns[label] < 0)) return [];
  const byId = new Map();
  for (let i = 1; i < rows.length; i += 1) {
    const cell = (label) => rows[i][columns[label]]?.trim() ?? '';
    const id = cell('id');
    if (!NOTICE_ID.test(id)) continue;
    byId.delete(id);
    if (!ENABLED.has(cell('사용').toUpperCase())) continue;
    const start = cell('시작일'), end = cell('종료일'), title = cell('제목'), content = cell('내용');
    if (!validDate(start) || (end && (!validDate(end) || end < start)) || !title || !content) continue;
    const link = httpsLink(cell('링크'));
    byId.set(id, {
      id, enabled: true, start, end, title, content, row: i + 1,
      link, button: link ? cell('버튼') || '자세히 보기' : '',
    });
  }
  return [...byId.values()];
}

test('25행 이상의 입력에서 기존 파서와 결과가 같고 머리글·중복 우선순위를 보존한다', () => {
  const header = ['ID', '사용', '시작일', '종료일', '제목', '내용', '버튼', '링크'];
  const row = (values = {}) => {
    const f = { ...fields, enabled: 'TRUE', button: '', link: '', ...values };
    return [f.id, f.enabled, f.start, f.end, f.title, f.content, f.button, f.link];
  };
  const rows = [header,
    row(), row({ id: 'o', enabled: 'O' }), row({ id: 'y', enabled: 'y' }),
    row({ id: 'false', enabled: 'FALSE' }), row({ id: 'empty', enabled: '' }),
    row({ id: '공지-1' }), row({ id: 'a b' }), row({ id: 'a'.repeat(41) }), row({ id: '' }),
    row({ id: 'off-last' }), row({ id: 'off-last', enabled: 'FALSE' }),
    row({ id: 'on-last', enabled: 'FALSE' }), row({ id: 'on-last' }),
    row({ id: 'bad-start', start: '2026-02-30' }), row({ id: 'bad-end', end: '2026-13-01' }),
    row({ id: 'before', end: '2026-12-15' }), row({ id: 'same-day', end: fields.start }),
    row({ id: 'no-title', title: '' }), row({ id: 'no-content', content: '' }),
    row({ id: 'blank-title', title: '   ' }),
    row({ id: 'http', link: 'http://a.test/' }), row({ id: 'link', link: 'https://a.test/' }),
    row({ id: 'button', link: 'https://a.test/', button: '열기' }),
    row({ id: 'trim', title: ' 제목 ', content: ' 내용\n ' }),
    row({ id: 'leap', start: '2024-02-29' }), row({ id: 'non-leap', start: '2026-02-29' }),
    row({ id: 'invalid-last' }), row({ id: 'invalid-last', title: '' }),
    row({ id: 'malformed', start: '2026-1-1' }), row({ id: 'broken-link', link: 'https://' }),
  ];
  assert.ok(rows.length - 1 >= 25);
  const reordered = [header.toReversed(), ...rows.slice(1).map((r) => r.toReversed())];
  const missing = ['ID', '사용', '시작일', '제목', '내용'].map((name) => {
    const index = header.indexOf(name);
    return rows.map((r) => r.filter((_, i) => i !== index));
  });
  for (const table of [rows, reordered, ...missing, [], [header]]) {
    assert.deepEqual(parseNotices(table), legacyParseNotices(table));
  }
});
