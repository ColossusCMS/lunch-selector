import assert from 'node:assert/strict';
import test from 'node:test';
import {
  STATUS_LABELS, LIST_KIND, toolbarKinds, suggestNoticeId, wrapSelection,
  previewTable, noticeBody, filterNotices, problemMessage,
} from '../server/admin/admin-logic.js';
import { NOTICE_ID, parseNotices } from '../js/notice.js';
import { MARKUP_KINDS, parseNoticeMarkup } from '../js/notice-markup.js';

const kind = (name) => toolbarKinds(MARKUP_KINDS).find((item) => item.name === name);
const wrap = (text, start, end, name) => wrapSelection(text, start, end, kind(name));
const selected = (result) => result.text.slice(result.selectionStart, result.selectionEnd);

test('ID는 한국 날짜를 쓰며 대소문자를 무시하고 첫 빈 번호를 제안한다', () => {
  const today = '2026-12-16';
  for (const [ids, expected] of [
    [[], 'notice-20261216'],
    [['notice-20261216'], 'notice-20261216-2'],
    [['NOTICE-20261216', 'notice-20261216-2'], 'notice-20261216-3'],
    [['notice-20261216', 'notice-20261216-3'], 'notice-20261216-2'],
  ]) {
    const before = [...ids];
    const id = suggestNoticeId(ids, today);
    assert.equal(id, expected);
    assert.match(id, NOTICE_ID);
    assert.deepEqual(ids, before);
  }
  for (const date of ['2026/12/16', '', '2026-1-01']) {
    assert.throws(() => suggestNoticeId([], date), { message: '날짜 형식 오류' });
  }
});

test('서식은 선택한 글자를 감싸고 빈 선택은 문법 안에 커서를 둔다', () => {
  assert.deepEqual(wrap('오늘 마감', 3, 5, '굵게'), {
    text: '오늘 {굵게:마감}', selectionStart: 7, selectionEnd: 9, changed: true,
  });
  assert.deepEqual(wrap('ab', 1, 1, '빨강'), {
    text: 'a{빨강:}b', selectionStart: 5, selectionEnd: 5, changed: true,
  });
  assert.equal(wrap('a{|}b', 1, 4, '굵게').text, 'a{굵게:{|}}b');
});

test('여러 줄 서식은 빈 줄과 줄 앞 목록 표시를 남기고 줄별로 해석된다', () => {
  const result = wrap('a\n\n- b', 0, 6, '굵게');
  assert.deepEqual(result, {
    text: '{굵게:a}\n\n- {굵게:b}', selectionStart: 0, selectionEnd: 16, changed: true,
  });
  const blocks = parseNoticeMarkup(result.text);
  assert.equal(blocks[0].lines[0][0].type, 'style');
  assert.equal(blocks[1].type, 'list');
  assert.equal(blocks[1].items[0][0].type, 'style');
  assert.equal(wrap('a\n  \n  - b', 0, 10, '파랑').text, '{파랑:a}\n  \n  - {파랑:b}');
  assert.equal(wrap('x - a\nb', 2, 7, '굵게').text, 'x {굵게:- a}\n{굵게:b}');
});

test('링크는 기존 선택과 빈 선택에 따라 주소 또는 링크 글자를 고른다', () => {
  const result = wrap('안내', 0, 2, '링크');
  assert.equal(result.text, '{링크:안내|https://}');
  assert.equal(selected(result), 'https://');
  const empty = wrap('', 0, 0, '링크');
  assert.equal(empty.text, '{링크:링크 글자|https://}');
  assert.equal(selected(empty), '링크 글자');
  assert.deepEqual(wrap('a\nb', 0, 3, '링크'), {
    text: 'a\nb', selectionStart: 0, selectionEnd: 3, changed: false,
  });
});

test('이미지는 줄 전체에 넣고 대상만 고르며 기존 줄바꿈을 중복하지 않는다', () => {
  for (const [text, start, end, expected, target] of [
    ['ab', 1, 1, 'a\n{이미지:https://}\nb', 'https://'],
    ['', 0, 0, '{이미지:https://}', 'https://'],
    ['see x.png now', 4, 9, 'see \n{이미지:x.png}\n now', 'x.png'],
    ['a\nx.png\nb', 2, 7, 'a\n{이미지:x.png}\nb', 'x.png'],
    ['  a.png  ', 0, 9, '{이미지:a.png}', 'a.png'],
  ]) {
    const result = wrap(text, start, end, '이미지');
    assert.equal(result.text, expected);
    assert.equal(selected(result), target);
    assert.equal(result.changed, true);
  }
  assert.deepEqual(wrap('a\nb', 0, 3, '이미지'), {
    text: 'a\nb', selectionStart: 0, selectionEnd: 3, changed: false,
  });
});

test('목록은 선택 양끝의 줄을 포함하고 이미 있는 표시와 빈 줄을 유지한다', () => {
  for (const [text, start, end, expected] of [
    ['a\nb', 0, 3, '- a\n- b'],
    ['- a\nb', 0, 4, '- a\n- b'],
    ['a\nb\nc', 2, 2, 'a\n- b\nc'],
    ['a\n\n  \nb', 0, 7, '- a\n\n  \n- b'],
    ['\na', 0, 0, '\na'],
  ]) {
    const result = wrap(text, start, end, '목록');
    assert.equal(result.text, expected);
    if (result.changed) assert.ok(selected(result).includes('- '));
  }
  assert.deepEqual(wrap('a\nb', 0, 3, '목록'), {
    text: '- a\n- b', selectionStart: 0, selectionEnd: 7, changed: true,
  });
  assert.equal(parseNoticeMarkup(wrap('a\nb', 0, 3, '목록').text)[0].type, 'list');
  for (const text of ['', ' \n ', '- a\n  - b']) {
    assert.equal(wrap(text, 0, text.length, '목록').changed, false);
  }
});

test('알 수 없는 문법 종류는 선택과 입력을 바꾸지 않는다', () => {
  assert.deepEqual(wrapSelection('abc', 1, 2, { name: '모름', type: 'unknown' }), {
    text: 'abc', selectionStart: 1, selectionEnd: 2, changed: false,
  });
});

test('도구 모음은 사이트의 문법 열 개와 목록을 정의 순서대로 쓴다', () => {
  const result = toolbarKinds(MARKUP_KINDS);
  assert.deepEqual(result.map(({ name }) => name),
    ['굵게', '기울임', '크게', '작게', '빨강', '파랑', '초록', '주황', '링크', '이미지', '목록']);
  assert.notEqual(result, MARKUP_KINDS);
  assert.equal(result.at(-1), LIST_KIND);
  assert.ok(Object.isFrozen(LIST_KIND));
  assert.ok(Object.isFrozen(STATUS_LABELS));
  assert.deepEqual(STATUS_LABELS, { live: '게시 중', scheduled: '예약', ended: '종료', off: '꺼짐' });
});

test('미리보기 표는 날짜와 ID를 고정하고 사이트의 버튼·링크·필수 칸 규칙을 쓴다', () => {
  assert.deepEqual(previewTable({}), [
    ['ID', '사용', '시작일', '종료일', '제목', '내용', '버튼', '링크'],
    ['preview', 'TRUE', '2000-01-01', '', '', '', '', ''],
  ]);
  const form = { title: 't', content: 'c', link: 'https://a.test/' };
  const notice = parseNotices(previewTable(form))[0];
  assert.equal(notice.button, '자세히 보기');
  assert.equal(notice.id, 'preview');
  assert.equal(notice.start, '2000-01-01');
  const insecure = parseNotices(previewTable({ ...form, link: 'http://a.test/', button: '보기' }))[0];
  assert.equal(insecure.link, '');
  assert.equal(insecure.button, '');
  for (const values of [{ ...form, title: '' }, { ...form, content: '' }]) {
    assert.deepEqual(parseNotices(previewTable(values)), []);
  }
});

test('요청 본문은 여덟 칸만 다듬지 않고 옮기며 사용 값만 불리언으로 만든다', () => {
  const form = Object.freeze({ id: ' id ', enabled: 1, start: ' date ', end: '', title: ' t ',
    content: '\n c \n', button: ' b ', link: ' https://a.test/ ', ignored: 'x' });
  const body = noticeBody(form);
  assert.deepEqual(body, { id: ' id ', enabled: true, start: ' date ', end: '', title: ' t ',
    content: '\n c \n', button: ' b ', link: ' https://a.test/ ' });
  assert.deepEqual(Object.keys(body), ['id', 'enabled', 'start', 'end', 'title', 'content', 'button', 'link']);
  assert.equal(noticeBody({ ...form, enabled: 0 }).enabled, false);
});

test('상태 거르기는 새 배열을 만들고 원래 순서를 유지한다', () => {
  const notices = Object.freeze([
    { id: 'a', status: 'off' }, { id: 'b', status: 'live' }, { id: 'c', status: 'off' },
    { id: 'd', status: 'scheduled' }, { id: 'e', status: 'ended' },
  ]);
  assert.deepEqual(filterNotices(notices, 'all'), notices);
  assert.notEqual(filterNotices(notices, 'all'), notices);
  for (const [status, ids] of [['off', ['a', 'c']], ['live', ['b']], ['scheduled', ['d']], ['ended', ['e']]]) {
    assert.deepEqual(filterNotices(notices, status).map(({ id }) => id), ids);
  }
  assert.deepEqual(filterNotices(notices, 'unknown'), []);
});

test('칸별 문제는 지정한 한국어 문구와 길이 제한을 표시한다', () => {
  for (const [field, reason, message, limit] of [
    ['title', 'required', '제목: 꼭 적어 주세요'],
    ['content', 'required', '내용: 꼭 적어 주세요'],
    ['id', 'format', 'ID: 영문·숫자·하이픈 1~40자로 적어 주세요'],
    ['start', 'format', '시작일: YYYY-MM-DD 날짜로 적어 주세요'],
    ['end', 'format', '종료일: YYYY-MM-DD 날짜로 적어 주세요'],
    ['end', 'before-start', '종료일: 시작일보다 앞설 수 없어요'],
    ['link', 'https-only', '링크: https:// 주소만 쓸 수 있어요'],
    ['content', 'too-long', '내용: 5000자까지 쓸 수 있어요', 5000],
    ['button', 'too-long', '버튼: 40자까지 쓸 수 있어요', 40],
    ['id', 'immutable', 'ID: 만든 뒤에는 바꿀 수 없어요'],
    ['enabled', 'type', '사용: 형식이 맞지 않아요'],
    ['title', 'unknown', '제목: 확인이 필요해요'],
  ]) assert.equal(problemMessage({ field, reason, limit }), message);
});

import { problemNote, rowLocked, validToken } from '../server/admin/admin-logic.js';

test('줄 끝의 커서에서 목록을 넣으면 다음 줄은 바뀌지 않는다', () => {
  assert.equal(wrapSelection('a\nb', 1, 1, LIST_KIND).text, '- a\nb');
});

test('목록 문제 안내는 사이트 게시 제외와 다시 저장할 때의 제한을 구분한다', () => {
  assert.equal(problemNote([]), '');
  const saveOnly = Object.freeze([
    Object.freeze({ field: 'link', reason: 'https-only' }),
    Object.freeze({ field: 'title', reason: 'too-long', limit: 100 }),
  ]);
  const saveMessage = '사이트에는 떠요. 다시 저장하려면 고쳐야 해요 (형식 확인)';
  for (const problem of saveOnly) assert.equal(problemNote([problem]), saveMessage);
  assert.equal(problemNote(saveOnly), saveMessage);
  for (const reason of ['required', 'format', 'before-start', 'type']) {
    const problem = Object.freeze({ field: 'start', reason });
    for (const problems of [[problem], [...saveOnly, problem], [problem, ...saveOnly]]) {
      assert.equal(problemNote(Object.freeze(problems)), '사이트에 뜨지 않아요 (형식 확인)');
    }
  }
});

test('ID 칸에 문제가 있는 행만 목록에서 켜기·끄기와 삭제를 잠근다', () => {
  assert.equal(rowLocked([]), false);
  assert.equal(rowLocked([{ field: 'title', reason: 'required' }, { field: 'link', reason: 'https-only' }]), false);
  for (const reason of ['required', 'format', 'type', 'immutable']) {
    assert.equal(rowLocked(Object.freeze([
      Object.freeze({ field: 'title', reason: 'required' }),
      Object.freeze({ field: 'id', reason }),
    ])), true);
  }
});

test('토큰은 공백 없는 출력 가능한 ASCII 글자만 받는다', () => {
  const printable = Array.from({ length: 94 }, (_, index) => String.fromCharCode(0x21 + index)).join('');
  for (const value of ['!', '~', 'token-123_ABC', printable]) assert.equal(validToken(value), true);
  for (const value of ['', ' ', ' token', 'token ', 'a b', 'a\tb', 'a\nb', '\x00', '\x1f', '\x7f', '한글', 'a한b', '🔑']) {
    assert.equal(validToken(value), false, JSON.stringify(value));
  }
  assert.equal(validToken('   '.trim()), false);
  assert.equal(validToken(' token-123 '.trim()), true);
});
