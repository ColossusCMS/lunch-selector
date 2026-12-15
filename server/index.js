import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createApp } from './app.js';

const serverDir = dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({ options: { config: { type: 'string' } } });
const configPath = resolve(values.config ?? resolve(serverDir, 'config.json'));
const config = JSON.parse(await readFile(configPath, 'utf8'));

function validDb(db) {
  return db !== null && typeof db === 'object' && !Array.isArray(db)
    && ['host', 'database', 'user'].every((key) => typeof db[key] === 'string' && db[key].trim())
    && Number.isInteger(db.port) && db.port >= 1 && db.port <= 65535
    && typeof db.password === 'string';
}

function validRecoApi(api) {
  return api !== null && typeof api === 'object' && !Array.isArray(api)
    && typeof api.url === 'string' && /^https?:\/\//.test(api.url)
    && typeof api.token === 'string' && api.token.trim() !== '';
}

if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535
  || !Array.isArray(config.allowedOrigins) || !config.allowedOrigins.every((origin) => typeof origin === 'string')
  || (config.db !== undefined && !validDb(config.db))
  || (config.recoApi !== undefined && !validRecoApi(config.recoApi))) {
  throw new Error('추천 서버 설정 형식 오류');
}

let readStoreRows;
if (config.db !== undefined) {
  const { createStoreReader } = await import('./store-db.js');
  readStoreRows = createStoreReader(config.db);
}
const { handler } = createApp({ config, readStoreRows });
createServer(handler).listen(config.port, () => {
  console.log(`점심 추천 서버 포트: ${config.port}`);
});
