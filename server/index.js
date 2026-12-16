import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createAdminApp } from './admin-app.js';
import { createApp } from './app.js';
import { NOTICE_DB_NAME } from './notices.js';

const ADMIN_LISTEN_RETRY = 30_000;
const serverDir = dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({ options: { config: { type: 'string' } } });
const configPath = resolve(values.config ?? resolve(serverDir, 'config.json'));
const config = JSON.parse(await readFile(configPath, 'utf8'));

function validDb(db) {
  return db !== null && typeof db === 'object' && !Array.isArray(db)
    && ['host', 'database', 'user'].every((key) => typeof db[key] === 'string' && db[key].trim())
    && Number.isInteger(db.port) && db.port >= 1 && db.port <= 65535
    && (db.noticeDatabase === undefined
      || (typeof db.noticeDatabase === 'string' && NOTICE_DB_NAME.test(db.noticeDatabase)))
    && typeof db.password === 'string';
}

function validRecoApi(api) {
  return api !== null && typeof api === 'object' && !Array.isArray(api)
    && typeof api.url === 'string' && /^https?:\/\//.test(api.url)
    && typeof api.token === 'string' && api.token.trim() !== '';
}

function validAdmin(admin) {
  if (!admin || typeof admin !== 'object' || Array.isArray(admin)) return false;
  const { host, port, token, siteUrl, db } = admin;
  if (typeof host !== 'string' || !host || host !== host.trim()) return false;
  if (host !== 'localhost' && !isIP(host)) return false;
  // IPv6의 인터페이스 식별자는 주소 자체를 정규화한 뒤 적용된다.
  const literal = isIP(host) === 6 ? `[${host.split('%')[0]}]` : host;
  const normalizedHost = URL.parse(`http://${literal}/`)?.hostname;
  if (normalizedHost === '0.0.0.0' || normalizedHost === '[::]' || normalizedHost?.startsWith('[::ffff:')) return false;
  return Number.isInteger(port) && port >= 1 && port <= 65535 && port !== config.port
    && typeof token === 'string' && /^[\x21-\x7E]{32,}$/.test(token)
    && typeof siteUrl === 'string' && siteUrl.startsWith('https://') && siteUrl.endsWith('/')
    && URL.canParse(siteUrl)
    && db !== null && typeof db === 'object' && !Array.isArray(db)
    && typeof db.user === 'string' && db.user.trim() !== '' && typeof db.password === 'string';
}

if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535
  || !Array.isArray(config.allowedOrigins) || !config.allowedOrigins.every((origin) => typeof origin === 'string')
  || (config.db !== undefined && !validDb(config.db))
  || (config.admin !== undefined && (!validAdmin(config.admin) || config.db?.noticeDatabase === undefined))
  || (config.recoApi !== undefined && !validRecoApi(config.recoApi))) {
  throw new Error('추천 서버 설정 형식 오류');
}

let readStoreRows;
let readNoticeRows;
if (config.db !== undefined) {
  const { createStoreReader } = await import('./store-db.js');
  readStoreRows = createStoreReader(config.db);
  if (config.db.noticeDatabase !== undefined) {
    const { createNoticeReader } = await import('./notice-db.js');
    readNoticeRows = createNoticeReader(config.db);
  }
}
const { admin, ...publicConfig } = config;
const { handler, clearNoticeCache } = createApp({ config: publicConfig, readStoreRows, readNoticeRows });
createServer(handler).listen(config.port, () => {
  console.log(`점심 추천 서버 포트: ${config.port}`);
});

if (admin !== undefined) {
  const { createNoticeStore } = await import('./admin-db.js');
  const { handler: adminHandler } = createAdminApp({
    admin, noticeStore: createNoticeStore(config.db, admin),
    onNoticesChanged: clearNoticeCache, rootDir: resolve(serverDir, '..'),
  });
  const adminServer = createServer(adminHandler);
  let adminListenFailed = false;
  const listenAdmin = () => adminServer.listen(admin.port, admin.host);
  adminServer.on('listening', () => {
    adminListenFailed = false;
    console.log(`관리 포트: ${admin.host}:${admin.port}`);
  });
  adminServer.on('error', (error) => {
    if (adminServer.listening) return;
    if (!adminListenFailed) {
      const code = typeof error?.code === 'string' ? error.code : 'listen-failed';
      console.error(`[admin] 관리 포트를 열지 못함: ${code} (30초마다 다시 시도)`);
    }
    adminListenFailed = true;
    setTimeout(listenAdmin, ADMIN_LISTEN_RETRY).unref();
  });
  listenAdmin();
}
