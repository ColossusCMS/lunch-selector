import assert from 'node:assert/strict';
import test from 'node:test';
import { rowsToStores } from '../js/stores.js';
import { STORE_HEADER, STORE_KINDS, dbRowsToStores, dbRowsToTable } from '../server/stores.js';

test('DB 행을 시트 머리글과 같은 칸 순서로 바꾸고 입력을 보존한다', () => {
  const row = Object.freeze({
    address: '인천 검암로 1', memo: '메모', crowd: '혼잡', region: '검암',
    closed_days: '토,일', grp: '3층,4층', categories: '돈까스, 우동', name: '모미락', id: 1,
  });
  const rows = Object.freeze([row]);
  const original = structuredClone(rows);
  const table = dbRowsToTable(rows);
  assert.deepEqual(table, [
    ['가게명', '업종', '그룹', '정기휴무', '지역', '혼잡도', '메모', '주소'],
    ['모미락', '돈까스, 우동', '3층,4층', '토,일', '검암', '혼잡', '메모', '인천 검암로 1'],
  ]);
  assert.deepEqual(rows, original);
  assert.notEqual(table[0], STORE_HEADER);
  table[0][0] = '수정';
  assert.equal(dbRowsToTable(rows)[0][0], '가게명');
  assert.deepEqual(STORE_KINDS, { lunch: '식사', cafe: '카페' });
  assert.ok(Object.isFrozen(STORE_KINDS));
  assert.ok(Object.isFrozen(STORE_HEADER));
});

test('DB의 null·undefined·없는 칸은 빈 글자, 숫자와 다른 값은 문자열로 바꾼다', () => {
  assert.deepEqual(dbRowsToTable([
    { name: null, categories: undefined, grp: 3, closed_days: 0, region: '검암', crowd: false, memo: 42 },
    {},
  ]).slice(1), [
    ['', '', '3', '0', '검암', 'false', '42', ''],
    ['', '', '', '', '', '', '', ''],
  ]);
});

test('빈 DB 배열은 머리글 한 줄과 빈 가게 목록으로 바뀐다', () => {
  assert.deepEqual(dbRowsToTable([]), [[...STORE_HEADER]]);
  assert.deepEqual(dbRowsToStores([]), []);
});

test('배열이 아닌 DB 결과는 정해진 오류로 실패한다', () => {
  for (const rows of [undefined, null, {}, 'rows', 1, new Set()]) {
    assert.throws(() => dbRowsToTable(rows), { message: '가게 행 형식 오류' });
    assert.throws(() => dbRowsToStores(rows), { message: '가게 행 형식 오류' });
  }
});

test('DB 가게 정규화 결과는 같은 CSV 표의 정규화 결과와 같다', () => {
  const rows = Object.freeze([Object.freeze({
    name: ' 모미락 ', categories: '돈까스, 우동', grp: '3층,4층', closed_days: '토,일',
    region: ' 검암 ', crowd: '혼잡', memo: null, address: ' 인천 검암로 1 ',
  })]);
  const original = structuredClone(rows);
  const expected = [{
    name: '모미락', categories: ['돈까스', '우동'], groups: ['3층', '4층'], closedDays: [0, 6],
    region: '검암', crowd: '혼잡', memo: '', address: '인천 검암로 1',
  }];
  assert.deepEqual(dbRowsToStores(rows), expected);
  assert.deepEqual(dbRowsToStores(rows), rowsToStores([
    ['가게명', '업종', '그룹', '정기휴무', '지역', '혼잡도', '메모', '주소'],
    [' 모미락 ', '돈까스, 우동', '3층,4층', '토,일', ' 검암 ', '혼잡', '', ' 인천 검암로 1 '],
  ]));
  assert.deepEqual(rows, original);
});

test('모르는 혼잡도는 null이고 시트의 경고를 그대로 낸다', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(dbRowsToStores([{ name: '모미락', crowd: '많음' }])[0].crowd, null);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /알 수 없는 혼잡도/);
});

test('중복 가게·쉼표·휴무·지역도 시트와 같은 규칙으로 처리한다', (t) => {
  t.mock.method(console, 'warn', () => {});
  const rows = [
    { name: ' 모미락 ', region: '검암，을지로', categories: '돈까스， 우동,돈까스', grp: '3층,3층', closed_days: '월요일', memo: '첫 메모' },
    { name: '모미락', region: '검암', categories: '우동,국밥', grp: '4층', closed_days: '화', memo: '다음 메모' },
    { name: '모미락', region: '을지로', categories: '국밥' },
    { name: '지역 없음', region: '' },
    { name: '', region: '검암' },
  ];
  const stores = dbRowsToStores(rows);
  assert.deepEqual(stores, rowsToStores([
    [...STORE_HEADER],
    [' 모미락 ', '돈까스， 우동,돈까스', '3층,3층', '월요일', '검암，을지로', '', '첫 메모', ''],
    ['모미락', '우동,국밥', '4층', '화', '검암', '', '다음 메모', ''],
    ['모미락', '국밥', '', '', '을지로', '', '', ''],
    ['지역 없음', '', '', '', '', '', '', ''],
    ['', '', '', '', '검암', '', '', ''],
  ]));
  assert.equal(stores.length, 2);
  assert.deepEqual(stores[0].categories, ['돈까스', '우동', '국밥']);
  assert.deepEqual(stores[0].groups, ['3층', '4층']);
  assert.deepEqual(stores[0].closedDays, [1]);
  assert.equal(stores[0].memo, '첫 메모');
});
