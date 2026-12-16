import { NOTICE_ID, activeNotices, httpsLink, noticeProblems } from '../js/notice.js';
import { NOTICE_DB_NAME, dbRowsToNotices } from './notices.js';

export const ADMIN_LIMITS = Object.freeze({ title: 100, content: 5000, button: 40, link: 2000 });
export const NOTICE_FIELDS = Object.freeze(['id', 'enabled', 'start', 'end', 'title', 'content', 'button', 'link']);

export function adminNoticeQueries(database) {
  if (typeof database !== 'string' || !NOTICE_DB_NAME.test(database)) {
    throw new Error('공지 DB 이름 형식 오류');
  }
  const table = `\`${database}\`.notice`;
  const select = "SELECT id, enabled, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date, "
    + "DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date, title, content, button, link, "
    + "DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at, "
    + `DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at FROM ${table}`;
  return Object.freeze({
    list: `${select} ORDER BY seq`, one: `${select} WHERE id = ?`,
    insert: `INSERT INTO ${table} (id, enabled, start_date, end_date, title, content, button, link) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    update: `UPDATE ${table} SET enabled = ?, start_date = ?, end_date = ?, title = ?, content = ?, button = ?, link = ? WHERE id = ?`,
    remove: `DELETE FROM ${table} WHERE id = ?`,
  });
}

export function insertValues({ id, enabled, start, end, title, content, button, link }) {
  return [id, enabled ? 1 : 0, start, end || null, title, content, button || null, link || null];
}

export function updateValues(id, values) {
  return [...insertValues(values).slice(1), id];
}

export function readNoticeBody(body, { id } = {}) {
  const updating = id !== undefined;
  const optional = new Set(['end', 'button', 'link', ...(updating ? ['id'] : [])]);
  const types = NOTICE_FIELDS.filter((field) => field === 'enabled'
    ? typeof body[field] !== 'boolean'
    : !(optional.has(field) && body[field] == null) && typeof body[field] !== 'string')
    .map((field) => ({ field, reason: 'type' }));
  if (types.length) return { ok: false, problems: types };
  const values = Object.fromEntries(NOTICE_FIELDS.map((field) => [field,
    field === 'enabled' ? body[field] : (body[field] ?? '').trim()]));
  const problems = new Map();
  const add = (problem) => { if (!problems.has(problem.field)) problems.set(problem.field, problem); };
  if (updating) {
    if (body.id != null && values.id !== id) add({ field: 'id', reason: 'immutable' });
    values.id = id;
  }
  noticeProblems(values).forEach(add);
  if (values.link && !httpsLink(values.link)) add({ field: 'link', reason: 'https-only' });
  for (const [field, limit] of Object.entries(ADMIN_LIMITS)) {
    if ([...values[field]].length > limit) add({ field, reason: 'too-long', limit });
  }
  return problems.size
    ? { ok: false, problems: NOTICE_FIELDS.filter((field) => problems.has(field)).map((field) => problems.get(field)) }
    : { ok: true, values };
}

export function noticeStatus({ enabled, start, end }, today) {
  if (!enabled) return 'off';
  if (today < start) return 'scheduled';
  if (end && end < today) return 'ended';
  return 'live';
}

export function adminNotice(row, today) {
  const text = (field) => row[field] == null ? '' : String(row[field]);
  const notice = {
    id: text('id'), enabled: Number(row.enabled) === 1, start: text('start_date'), end: text('end_date'),
    title: text('title'), content: text('content'), button: text('button'), link: text('link'),
    createdAt: text('created_at'), updatedAt: text('updated_at'),
  };
  return { ...notice, status: noticeStatus(notice, today), problems: readNoticeBody(notice).problems ?? [] };
}

export function adminNoticeList(rows, today) {
  const active = activeNotices(dbRowsToNotices(rows.filter((row) => Number(row.enabled) === 1)), today, {});
  const orders = new Map(active.map(({ id }, index) => [id, index + 1]));
  return rows.map((row) => ({ ...adminNotice(row, today), siteOrder: orders.get(String(row.id)) ?? null }));
}
