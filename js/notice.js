export const NOTICE_ID = /^[A-Za-z0-9-]{1,40}$/;
const seoulDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' });
const ENABLED = new Set(['TRUE', 'O', 'Y']);

const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export function todayInSeoul(now = Date.now()) {
  return seoulDate.format(now);
}

export function httpsLink(value) {
  if (!value.startsWith('https://')) return '';
  try {
    return new URL(value).href;
  } catch {
    return '';
  }
}

/**
 * 사이트가 공지를 버리는 이유를 칸별로 돌려준다. 값은 앞뒤 공백을 지운 문자열이다.
 * @param {{ id: string, start: string, end: string, title: string, content: string }} fields
 * @returns {{ field: 'id'|'start'|'end'|'title'|'content', reason: 'required'|'format'|'before-start' }[]}
 */
export function noticeProblems({ id, start, end, title, content }) {
  const problems = [];
  if (!id) problems.push({ field: 'id', reason: 'required' });
  else if (!NOTICE_ID.test(id)) problems.push({ field: 'id', reason: 'format' });
  if (!start) problems.push({ field: 'start', reason: 'required' });
  else if (!validDate(start)) problems.push({ field: 'start', reason: 'format' });
  if (end) {
    if (!validDate(end)) problems.push({ field: 'end', reason: 'format' });
    else if (validDate(start) && end < start) problems.push({ field: 'end', reason: 'before-start' });
  }
  if (!title) problems.push({ field: 'title', reason: 'required' });
  if (!content) problems.push({ field: 'content', reason: 'required' });
  return problems;
}

export function parseNotices(rows) {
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
    if (noticeProblems({ id, start, end, title, content }).length) continue;
    const link = httpsLink(cell('링크'));
    byId.set(id, {
      id, enabled: true, start, end, title, content, row: i + 1,
      link, button: link ? cell('버튼') || '자세히 보기' : '',
    });
  }
  return [...byId.values()];
}

export function activeNotices(notices, today, hidden, { limit = 3 } = {}) {
  return notices.filter(({ id, enabled, start, end }) => enabled && start <= today
    && (!end || today <= end) && hidden[id] !== 'forever' && hidden[id] !== today)
    .sort((a, b) => b.start.localeCompare(a.start) || b.row - a.row)
    .slice(0, limit);
}

export function readHidden(raw, today) {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([id, value]) =>
      NOTICE_ID.test(id) && (value === 'forever' || (value === today && validDate(value)))));
  } catch {
    return {};
  }
}

export function hideNotice(hidden, id, kind, today) {
  return { ...hidden, [id]: kind === 'forever' ? 'forever' : today };
}
