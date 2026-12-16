import { parseNotices } from '../js/notice.js';

export const NOTICE_DB_NAME = /^[A-Za-z0-9_]{1,64}$/;
export const NOTICE_HEADER = Object.freeze(['ID', '사용', '시작일', '종료일', '제목', '내용', '버튼', '링크']);
const COLUMNS = ['id', 'start_date', 'end_date', 'title', 'content', 'button', 'link'];

export function noticeQuery(database) {
  if (typeof database !== 'string' || !NOTICE_DB_NAME.test(database)) {
    throw new Error('공지 DB 이름 형식 오류');
  }
  return "SELECT id, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date, "
    + "DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date, title, content, button, link "
    + `FROM \`${database}\`.notice WHERE enabled = 1 ORDER BY seq`;
}

export function dbRowsToNoticeTable(rows) {
  if (!Array.isArray(rows)) throw new Error('공지 행 형식 오류');
  return [
    [...NOTICE_HEADER],
    ...rows.map((row) => {
      const cells = COLUMNS.map((column) => row[column] == null ? '' : String(row[column]));
      cells.splice(1, 0, 'TRUE');
      return cells;
    }),
  ];
}

export function dbRowsToNotices(rows) {
  return parseNotices(dbRowsToNoticeTable(rows));
}

export function publicNotices(notices, today) {
  return notices.filter(({ start, end }) => start <= today && (!end || today <= end))
    .map(({ id, start, end, title, content, button, link }) => ({
      id, start, end, title, content, button, link,
    }));
}
