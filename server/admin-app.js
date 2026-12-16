import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NOTICE_ID, todayInSeoul } from '../js/notice.js';
import { NOTICE_IMAGE_FILE } from '../js/notice-markup.js';
import { adminNotice, adminNoticeList, readNoticeBody } from './admin-notices.js';

const JS = 'text/javascript; charset=utf-8';
const CSS = 'text/css; charset=utf-8';
export const ADMIN_FILES = new Map([
  ['/', ['server/admin/index.html', 'text/html; charset=utf-8']],
  ['/admin/admin.js', ['server/admin/admin.js', JS]],
  ['/admin/admin-logic.js', ['server/admin/admin-logic.js', JS]],
  ['/admin/admin.css', ['server/admin/admin.css', CSS]],
  ['/css/style.css', ['css/style.css', CSS]],
  ...['dialogs', 'feedback', 'rating', 'notice-markup', 'notice'].map((name) => [`/js/${name}.js`, [`js/${name}.js`, JS]]),
]);
export const ADMIN_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
export const BODY_LIMIT = 64 * 1024;
const failure = (reason) => ({ ok: false, reason });
const hash = (value) => createHash('sha256').update(value, 'utf8').digest();

export function createAdminApp({ admin, noticeStore, onNoticesChanged = () => {}, rootDir, now = Date.now, logger = console }) {
  const expected = hash(admin.token);
  function log(action, error) {
    let label = typeof error?.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.code)
      ? error.code : 'admin-db-failed';
    let message = String(error?.message ?? error);
    for (const secret of [admin.db?.password, admin.token]) {
      if (typeof secret === 'string' && secret) {
        message = message.replaceAll(secret, '***');
        label = label.replaceAll(secret, '***');
      }
    }
    message = message.replace(/\p{Cc}/gu, ' ').slice(0, 200);
    try { logger.error?.(`[admin] ${action} 실패: ${label} ${message}`); } catch { /* 로그 실패는 무시한다. */ }
  }
  async function handler(request, response) {
    for (const [name, value] of Object.entries({
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': ADMIN_CSP,
    })) response.setHeader(name, value);
    function send(status, body) {
      if (body !== undefined) response.setHeader('Content-Type', 'application/json; charset=utf-8');
      response.writeHead(status);
      response.end(body === undefined ? undefined : JSON.stringify(body));
    }
    const fail = (status, reason) => send(status, failure(reason));
    const methodFailure = (allow) => {
      response.setHeader('Allow', allow);
      return fail(405, 'method-not-allowed');
    };
    async function readBody() {
      const type = request.headers['content-type'];
      if (typeof type !== 'string' || type.split(';')[0].trim().toLowerCase() !== 'application/json') {
        fail(415, 'unsupported-media-type'); return null;
      }
      if (Number(request.headers['content-length']) > BODY_LIMIT) {
        fail(413, 'body-too-large'); return null;
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += bytes.length;
        if (size <= BODY_LIMIT) chunks.push(bytes);
      }
      if (size > BODY_LIMIT) { fail(413, 'body-too-large'); return null; }
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (body && typeof body === 'object' && !Array.isArray(body)) return body;
      } catch { /* JSON 형식 오류는 아래 응답으로 통일한다. */ }
      fail(400, 'invalid-json'); return null;
    }
    try {
      if (typeof request.url !== 'string') return fail(404, 'not-found');
      const path = request.url.split('?')[0];
      if (path.startsWith('/api/')) {
        const authorization = request.headers.authorization;
        const match = typeof authorization === 'string' && /^Bearer ([\x21-\x7E]+)$/i.exec(authorization);
        if (!match || !timingSafeEqual(expected, hash(match[1]))) {
          response.setHeader('WWW-Authenticate', 'Bearer');
          return fail(401, 'unauthorized');
        }
        const collection = path === '/api/notices';
        const id = path.startsWith('/api/notices/') ? path.slice('/api/notices/'.length) : '';
        if (!collection && !NOTICE_ID.test(id)) return fail(404, 'not-found');
        const allowed = collection ? ['GET', 'POST'] : ['PUT', 'DELETE'];
        if (!allowed.includes(request.method)) return methodFailure(allowed.join(', '));
        const today = todayInSeoul(now());
        if (request.method === 'GET') {
          let rows;
          try { rows = await noticeStore.list(); } catch (error) { log('목록', error); return fail(503, 'db-unavailable'); }
          return send(200, { ok: true, today, notices: adminNoticeList(rows, today) });
        }
        let values;
        if (request.method !== 'DELETE') {
          const body = await readBody();
          if (!body) return;
          const result = readNoticeBody(body, collection ? {} : { id });
          if (!result.ok) return send(400, { ...failure('invalid-notice'), problems: result.problems });
          values = result.values;
        }
        let row;
        try {
          if (request.method === 'POST') row = await noticeStore.insert(values);
          else if (request.method === 'PUT') row = await noticeStore.update(id, values);
          else row = await noticeStore.remove(id);
        } catch (error) {
          if (request.method === 'POST' && error?.code === 'ER_DUP_ENTRY') return fail(409, 'duplicate-id');
          log({ POST: '저장', PUT: '고치기', DELETE: '삭제' }[request.method], error);
          return fail(503, 'db-unavailable');
        } finally {
          try { onNoticesChanged(); } catch { /* 캐시 알림 실패는 응답을 바꾸지 않는다. */ }
        }
        if (!row) {
          if (request.method === 'POST') {
            log('저장', new Error('저장 뒤 다시 읽기 결과 없음'));
            return fail(503, 'db-unavailable');
          }
          return fail(404, 'not-found');
        }
        if (request.method === 'DELETE') return send(200, { ok: true, id });
        return send(request.method === 'POST' ? 201 : 200, { ok: true, notice: adminNotice(row, today) });
      }
      if (path.startsWith('/images/notice/')) {
        const file = path.slice('/images/notice/'.length);
        if (!NOTICE_IMAGE_FILE.test(file)) return fail(404, 'not-found');
        if (request.method !== 'GET') return methodFailure('GET');
        response.setHeader('Location', new URL(`images/notice/${file}`, admin.siteUrl).href);
        return send(302);
      }
      const entry = ADMIN_FILES.get(path);
      if (!entry) return fail(404, 'not-found');
      if (request.method !== 'GET') return methodFailure('GET');
      const [file, type] = entry;
      let content;
      try { content = await readFile(join(rootDir, file)); } catch (error) {
        try { logger.error?.(`[admin] 파일 읽기 실패: ${file} ${error.code}`); } catch { /* 로그 실패는 무시한다. */ }
        return fail(500, 'internal-error');
      }
      response.setHeader('Content-Type', type);
      response.writeHead(200);
      response.end(content);
    } catch (error) {
      log('처리', error);
      return fail(500, 'internal-error');
    }
  }
  return { handler };
}
