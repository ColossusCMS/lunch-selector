import { parseNotices } from './notice.js?v=93d6ff6556d2';

export function buildNoticesUrl(base) {
  return `${base}/notices`;
}

export function parseNoticesResponse(json) {
  if (json?.ok !== true || !Array.isArray(json.notices)) return null;
  const rows = [['ID', '사용', '시작일', '종료일', '제목', '내용', '버튼', '링크']];
  for (const notice of json.notices) {
    if (notice === null || typeof notice !== 'object' || Array.isArray(notice)
      || !['id', 'start', 'title', 'content'].every((key) => typeof notice[key] === 'string')
      || !['end', 'button', 'link'].every((key) => notice[key] == null || typeof notice[key] === 'string')) {
      return null;
    }
    rows.push([
      notice.id, 'TRUE', notice.start, notice.end ?? '', notice.title, notice.content,
      notice.button ?? '', notice.link ?? '',
    ]);
  }
  return parseNotices(rows);
}

export async function fetchServerNotices(url, fetchFn = fetch, { timeout = 3000 } = {}) {
  const controller = new AbortController();
  let timer;
  try {
    const deadline = new Promise((resolve) => {
      timer = setTimeout(() => {
        resolve({ ok: false, reason: 'timeout' });
        controller.abort();
      }, timeout);
    });
    const request = (async () => {
      const response = await fetchFn(url, { signal: controller.signal });
      if (response.status !== 200) return { ok: false, reason: `http-${response.status}` };
      let notices;
      try {
        notices = parseNoticesResponse(await response.json());
      } catch {
        return { ok: false, reason: 'shape' };
      }
      if (notices === null) return { ok: false, reason: 'shape' };
      return { ok: true, notices };
    })();
    return await Promise.race([request, deadline]);
  } catch {
    return { ok: false, reason: 'network' };
  } finally {
    clearTimeout(timer);
  }
}

export async function loadNoticesWithFallback({
  serverUrl, readSheet, fetchFn = fetch, warn = console.warn, serverTimeout = 3000,
}) {
  if (serverUrl) {
    const result = await fetchServerNotices(buildNoticesUrl(serverUrl), fetchFn, { timeout: serverTimeout });
    if (result.ok) return result.notices;
    warn(`공지 서버를 쓰지 못해 시트를 읽습니다: ${result.reason}`);
  }
  if (typeof readSheet !== 'function') return [];
  return parseNotices(await readSheet());
}
