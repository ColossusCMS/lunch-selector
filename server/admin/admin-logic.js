export const STATUS_LABELS = Object.freeze({ live: '게시 중', scheduled: '예약', ended: '종료', off: '꺼짐' });
export const LIST_KIND = Object.freeze({ name: '목록', type: 'list' });

export function toolbarKinds(markupKinds) {
  return [...markupKinds, LIST_KIND];
}

export function suggestNoticeId(existingIds, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error('날짜 형식 오류');
  const ids = new Set(existingIds.map((id) => id.toLowerCase()));
  const base = `notice-${today.replaceAll('-', '')}`;
  let id = base;
  for (let suffix = 2; ids.has(id); suffix += 1) id = `${base}-${suffix}`;
  return id;
}

export function wrapSelection(text, start, end, kind) {
  const unchanged = { text, selectionStart: start, selectionEnd: end, changed: false };
  const selected = text.slice(start, end);
  const replace = (from, to, value, selectionStart, selectionEnd) => ({
    text: text.slice(0, from) + value + text.slice(to), selectionStart, selectionEnd, changed: true,
  });
  if (kind.type === 'style') {
    const prefix = `{${kind.name}:`;
    if (!selected.includes('\n')) {
      return replace(start, end, `${prefix}${selected}}`, start + prefix.length, start + prefix.length + selected.length);
    }
    let offset = start;
    const value = selected.split('\n').map((line) => {
      const atLineStart = offset === 0 || text[offset - 1] === '\n';
      offset += line.length + 1;
      if (!line.trim()) return line;
      const bullet = atLineStart ? /^\s*- /.exec(line)?.[0] ?? '' : '';
      const content = line.slice(bullet.length);
      return content.trim() ? `${bullet}${prefix}${content}}` : line;
    }).join('\n');
    return replace(start, end, value, start, start + value.length);
  }
  if (kind.type === 'link') {
    if (selected.includes('\n')) return unchanged;
    const label = selected || '링크 글자';
    const value = `{링크:${label}|https://}`;
    const from = start + (selected ? 4 + label.length + 1 : 4);
    return replace(start, end, value, from, from + (selected ? 8 : label.length));
  }
  if (kind.type === 'image') {
    if (selected.includes('\n')) return unchanged;
    const target = selected.trim() || 'https://';
    const before = start > 0 && text[start - 1] !== '\n' ? '\n' : '';
    const after = end < text.length && text[end] !== '\n' ? '\n' : '';
    const from = start + before.length + 5;
    return replace(start, end, `${before}{이미지:${target}}${after}`, from, from + target.length);
  }
  if (kind.type === 'list') {
    const from = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1;
    const next = text.indexOf('\n', end);
    const to = next < 0 ? text.length : next;
    let changed = false;
    const value = text.slice(from, to).split('\n').map((line) => {
      if (!line.trim() || /^\s*- /.test(line)) return line;
      changed = true;
      return `- ${line}`;
    }).join('\n');
    return changed ? replace(from, to, value, from, from + value.length) : unchanged;
  }
  return unchanged;
}

export function previewTable({ title = '', content = '', button = '', link = '' }) {
  return [
    ['ID', '사용', '시작일', '종료일', '제목', '내용', '버튼', '링크'],
    ['preview', 'TRUE', '2000-01-01', '', title, content, button, link],
  ];
}

export function noticeBody(form) {
  const { id, start, end, title, content, button, link } = form;
  return { id, enabled: Boolean(form.enabled), start, end, title, content, button, link };
}

export function filterNotices(notices, status) {
  return notices.filter((notice) => status === 'all' || notice.status === status);
}

export function problemNote(problems) {
  if (!problems.length) return '';
  return problems.some(({ reason }) => ['required', 'format', 'before-start', 'type'].includes(reason))
    ? '사이트에 뜨지 않아요 (형식 확인)'
    : '사이트에는 떠요. 다시 저장하려면 고쳐야 해요 (형식 확인)';
}

export function rowLocked(problems) {
  return problems.some(({ field }) => field === 'id');
}

export function validToken(value) {
  return /^[\x21-\x7E]+$/.test(value);
}

export function problemMessage({ field, reason, limit }) {
  const fields = { id: 'ID', enabled: '사용', start: '시작일', end: '종료일', title: '제목', content: '내용', button: '버튼', link: '링크' };
  const messages = {
    required: '꼭 적어 주세요',
    'before-start': '시작일보다 앞설 수 없어요',
    'https-only': 'https:// 주소만 쓸 수 있어요',
    'too-long': `${limit}자까지 쓸 수 있어요`,
    immutable: '만든 뒤에는 바꿀 수 없어요',
    type: '형식이 맞지 않아요',
  };
  const format = field === 'id' ? '영문·숫자·하이픈 1~40자로 적어 주세요'
    : ['start', 'end'].includes(field) ? 'YYYY-MM-DD 날짜로 적어 주세요' : undefined;
  return `${fields[field] ?? field}: ${(reason === 'format' ? format : messages[reason]) ?? '확인이 필요해요'}`;
}
