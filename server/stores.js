import { rowsToStores } from '../js/stores.js';

export const STORE_KINDS = Object.freeze({ lunch: '식사', cafe: '카페' });
export const STORE_HEADER = Object.freeze(['가게명', '업종', '그룹', '정기휴무', '지역', '혼잡도', '메모', '주소']);
const COLUMNS = ['name', 'categories', 'grp', 'closed_days', 'region', 'crowd', 'memo', 'address'];

export function dbRowsToTable(rows) {
  if (!Array.isArray(rows)) throw new Error('가게 행 형식 오류');
  return [
    [...STORE_HEADER],
    ...rows.map((row) => COLUMNS.map((column) => row[column] == null ? '' : String(row[column]))),
  ];
}

export function dbRowsToStores(rows) {
  return rowsToStores(dbRowsToTable(rows));
}
