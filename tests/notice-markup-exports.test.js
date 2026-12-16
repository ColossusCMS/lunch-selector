import assert from 'node:assert/strict';
import test from 'node:test';
import { MARKUP_KINDS, NOTICE_IMAGE_FILE, parseNoticeMarkup } from '../js/notice-markup.js';

test('문법 목록은 정의 순서와 종류를 유지하고 배열과 항목이 얼어 있다', () => {
  assert.deepEqual(MARKUP_KINDS.map(({ name }) => name),
    ['굵게', '기울임', '크게', '작게', '빨강', '파랑', '초록', '주황', '링크', '이미지']);
  assert.deepEqual(MARKUP_KINDS.map(({ type }) => type), [...Array(8).fill('style'), 'link', 'image']);
  assert.ok(Object.isFrozen(MARKUP_KINDS));
  for (const kind of MARKUP_KINDS) {
    assert.ok(Object.isFrozen(kind));
    assert.deepEqual(Object.keys(kind), ['name', 'type']);
  }
});

for (const { name, type } of MARKUP_KINDS) {
  test(`내보낸 문법을 기존 해석기가 처리한다: ${name}`, () => {
    const value = type === 'image' ? 'a.png' : type === 'link' ? '글|https://a.test/' : '글';
    const blocks = parseNoticeMarkup(`{${name}:${value}}`);
    assert.equal(blocks.length, 1);
    if (type === 'image') {
      assert.deepEqual(blocks[0], { type, src: 'images/notice/a.png', alt: '', width: 100 });
    } else {
      assert.equal(blocks[0].type, 'paragraph');
      assert.equal(blocks[0].lines[0][0].type, type);
      assert.equal(blocks[0].lines[0].length, 1);
    }
  });
}

test('이미지 파일 규칙은 허용 이름과 경로·확장자·길이 경계를 구분한다', () => {
  for (const name of ['beta-poster.png', 'A_1.JPEG', 'a'.repeat(60) + '.png']) {
    assert.equal(NOTICE_IMAGE_FILE.test(name), true, name);
  }
  for (const name of ['../x.png', 'a/b.png', 'a.svg', '%2e.png', 'a'.repeat(61) + '.png']) {
    assert.equal(NOTICE_IMAGE_FILE.test(name), false, name);
  }
});
