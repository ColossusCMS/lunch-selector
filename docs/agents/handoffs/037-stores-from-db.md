# 037 가게 목록을 DB에서 읽기 (서버 + 프론트)

## 지시 (PM)
- 설계서: `docs/design/2026-12-15/db-stores-and-reco-api-design.md`. 이번 범위는 **4절(사이클 037)**이다. 2절의 결정(D-1~D-6)과 8절 1·3·4·5·6번은 사용자와 합의했다(2026-12-15). 8절 2번(컨테이너 네트워크)도 확정했다: 호스트 네트워크로 바꾼다. 외부 HTTPS 주소를 `8787`로 넘겨 주는 프로그램은 Caddy다(사용자, 2026-12-15).
- 앞선 작업: 036(양쪽 축포). 다음 사이클 038에서 자체 AI 추천을 걷어내고 ai-selector-module의 `/v1/pick`으로 바꾼다. **이번에는 추천 코드를 건드리지 않는다.**
- 회차: 최초. 명세게이트(2026-12-15): 1차 FAIL의 지적 8건(Must 1, Should 3, Nit 4)을 모두 반영했고 재검수 PASS다(재검수 Nit 1건도 반영).
- 작업 시작 시점의 저장소: `main` = `415979a`. 작업트리에는 이번 설계서(`docs/design/2026-12-15/`)와 이 지시서가 있고, 이번 작업과 무관한 미추적 파일(`docs/design/2026-11-27/store-ledger-requirements.md`, `docs/research/`)과 `.DS_Store` 변경이 있다. 무관한 파일은 건드리지 않는다. 기존 테스트는 245개다.

### 배경
지금은 사이트가 구글 시트 "웹에 게시" CSV에서 가게 목록(점심 탭, 카페 탭)을 직접 읽는다. 사용자는 가게 목록을 홈서버의 MariaDB(`ai_selector_db.store`, ai-selector-module 소유)에서 읽기로 정했다. 추천 서버(`server/`)가 조회 전용 계정으로 DB에 붙어 `GET /stores`로 내어 주고, 사이트는 이 경로를 먼저 부르고 실패하면 지금처럼 시트를 읽는다. 시트는 동료들의 입력 창구로 그대로 남는다.

### 목표
1. 추천 서버에 `GET /stores?mode=lunch|cafe`를 더한다. DB에서 읽은 행을 사이트의 `Store` 모양으로 바꿔 모드별 5분 캐시로 내어 준다.
2. 사이트는 가게를 서버 → (실패하면) 시트 순서로 읽는다.
3. 루트 `npm test`는 지금처럼 아무것도 설치하지 않은 상태에서 통과한다. DB 드라이버 `mysql2`는 서버 전용 `server/package.json`에만 들어간다.

### 하지 말 것
- 저장소 루트 `package.json`을 고치지 않는다.
- `js/config.js`의 `APP_VERSION`, README의 버전·테스트 배지(그리고 README 구조 그림의 `tests/ … 178개` 줄)를 바꾸지 않는다. PM이 릴리스 때 한다.
- `server/config.json`(사용자 실제 설정)을 읽지도 고치지도 않는다.
- **실제 DB(`192.168.0.200`, `127.0.0.1:3306`을 포함해 운영 DB가 있을 수 있는 모든 주소)나 ai-selector-module API에 접속하지 않는다.** 테스트는 가짜 함수만 쓴다. 기동 확인은 닫힌 로컬 포트만 가리킨다.
- 실제 구글 폼으로 전송하지 않는다.
- `projects/ai-selector-module`을 고치지 않는다.
- 자체 AI 추천(`/recommend`, `server/sheet.js`, `server/classifier.js`, `server/recommender.js`, `server/pick-jobs.js`, `server/tags.js`, `server/rules.js`, `server/weather.js`, `server/ai-log.js`, `/logs`, Claude CLI 설치)을 고치거나 지우지 않는다. 038의 일이다.
- 평점·공지·의견 코드(`js/rating.js`, `js/notice.js`, `js/feedback.js`, `js/dialogs.js`, `js/app.js`의 해당 부분)를 바꾸지 않는다.
- 사이트의 `storeCache`, 지역·그룹·업종 버튼, 룰렛, 정기휴무 제외, 편집 버튼(`#edit-link`)과 그 문구를 바꾸지 않는다.
- 사이트에 외부 패키지나 빌드 단계를 넣지 않는다. DB 행을 고치거나 서버에 쓰기 경로를 만들지 않는다(`SELECT`만).
- 커밋하지 않는다.

### 만들 것·고칠 것

#### 1. `server/stores.js` (새 파일, DOM·DB 없는 순수 모듈)
DB 행을 시트와 같은 표(`string[][]`)로 바꿔 `js/stores.js`의 `rowsToStores`에 그대로 넘긴다. 쉼표 나누기, 정기휴무 읽기, 혼잡도 검사, 같은 가게 합치기가 시트 경로와 똑같이 동작하게 하기 위해서다.

```js
import { rowsToStores } from '../js/stores.js';

export const STORE_KINDS = Object.freeze({ lunch: '식사', cafe: '카페' });
export const STORE_HEADER = Object.freeze(['가게명', '업종', '그룹', '정기휴무', '지역', '혼잡도', '메모', '주소']);
// STORE_HEADER와 같은 순서의 DB 칸 이름
const COLUMNS = ['name', 'categories', 'grp', 'closed_days', 'region', 'crowd', 'memo', 'address'];

export function dbRowsToTable(rows) { /* string[][] */ }
export function dbRowsToStores(rows) { return rowsToStores(dbRowsToTable(rows)); }
```

- `dbRowsToTable(rows)`
  - `rows`가 배열이 아니면 `Error('가게 행 형식 오류')`를 던진다.
  - 첫 줄은 `[...STORE_HEADER]`(새 배열), 이어서 행마다 `COLUMNS.map((column) => row[column] == null ? '' : String(row[column]))`.
  - 입력 배열과 행 객체를 고치지 않는다.
- import 경로는 `'../js/stores.js'`로 `?v=`를 붙이지 않는다. `server/sheet.js:1`이 `'../js/data.js'`를 같은 방식으로 불러오고 있고, `scripts/bump-version.mjs:7`은 `index.html`과 `js/*.js`만 고치므로 `server/` 안의 import는 bump가 건드리지 않는다. `js/stores.js`는 다른 모듈을 import하지 않으므로 Node에서 그대로 불러올 수 있다.
- `rowsToStores`가 내는 `console.warn`(알 수 없는 정기휴무, 혼잡도, 중복 합치기 등)은 서버 로그에 그대로 나가도 된다.

#### 2. `server/store-db.js` (새 파일, `mysql2`를 쓰는 유일한 파일)
**테스트는 이 파일을 import하지 않는다.** `server/index.js`만 이 파일을 불러온다.

```js
import mysql from 'mysql2/promise';

export const STORE_QUERY = 'SELECT region, name, categories, address, grp, closed_days, crowd, memo '
  + 'FROM store WHERE active = 1 AND kind = ? ORDER BY id';

/** @returns {(kind: '식사' | '카페') => Promise<object[]>} */
export function createStoreReader(db, { timeout = 3000 } = {}) { … }
```

- `createStoreReader`는 풀을 하나 만든다: `mysql.createPool({ host: db.host, port: db.port, database: db.database, user: db.user, password: db.password, connectionLimit: 2, maxIdle: 2, waitForConnections: true, queueLimit: 0, connectTimeout: timeout, charset: 'utf8mb4' })`. 풀을 만들 때는 연결하지 않는다(mysql2 풀은 첫 조회 때 연결한다. 아래 DoD의 기동 확인 ②로 실제 동작을 확인한다).
- 돌려주는 함수 `readStoreRows(kind)`는 `pool.query({ sql: STORE_QUERY, timeout }, [kind])`의 행 배열(`[rows]`의 `rows`)을 돌려준다. 조회 전체를 `timeout`(3초) 마감과 `Promise.race`로 묶는다. 마감이 먼저 오면 `Object.assign(new Error('가게 DB 응답 시간 초과'), { code: 'STORE_DB_TIMEOUT' })`로 실패한다. 타이머는 `finally`에서 지운다(`js/data.js`의 `fetchCsvRows`와 같은 모양). **3초 제한을 보장하는 것은 이 `Promise.race` 마감이다.** 조회 옵션의 `timeout`과 풀 옵션 이름(`maxIdle`, `connectTimeout` 등)은 PM이 설치된 버전에서 확인하지 못했다. 설치한 `mysql2` 버전의 문서나 형 정의(`server/node_modules/mysql2`)에서 지원 여부를 확인하고, 지원하지 않는 옵션은 빼고 그 사실을 보고에 적는다.
- 조회문은 위 `STORE_QUERY` 그대로다(설계서 4.1절). 값은 자리표시자 `?`로만 넘긴다.
- 이 파일은 로그를 찍지 않는다. 오류는 그대로 던지고 `server/app.js`가 기록한다.

#### 3. `server/app.js`
- import 추가: `import { createCache } from './cache.js';`, `import { STORE_KINDS, dbRowsToStores } from './stores.js';`. **`mysql2`나 `./store-db.js`를 import하지 않는다.**
- `createApp`의 인자에 의존성 `readStoreRows`(선택, 기본값 없음)를 더한다. 모양은 `(kind: '식사' | '카페') => Promise<object[]>`이다. `readStoreRows`가 함수가 아니면 `/stores`는 꺼진 것이다.
- 모듈 상수: `const STORE_TTL = 5 * 60 * 1000;`
- `createApp` 안에서 `readStoreRows`가 함수일 때만 아래를 만든다(아니면 `getStores = null`).
  - 상태: `const storeHealth = { lunch: { count: null, loadedAt: null, error: null }, cafe: { count: null, loadedAt: null, error: null } };`
  - `const getStores = createCache(async (mode) => { … }, { ttl: STORE_TTL, now });` 로더는
    1. `const stores = dbRowsToStores(await readStoreRows(STORE_KINDS[mode]));`
    2. 성공하면 `storeHealth[mode] = { count: stores.length, loadedAt: new Date(now()).toISOString(), error: null }` 후 `stores`를 돌려준다.
    3. 실패하면 `storeHealth[mode].error = storeErrorLabel(error)`로 바꾸고(`count`·`loadedAt`은 이전 값을 그대로 둔다) 서버 로그에 한 줄을 남긴 뒤 같은 오류를 다시 던진다.
  - `storeErrorLabel(error)`: `typeof error?.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.code)`이면 `error.code`(예: `ECONNREFUSED`, `ER_ACCESS_DENIED_ERROR`, `STORE_DB_TIMEOUT`), 아니면 `'store-read-failed'`. **`/health`에는 이 값만 나간다**(계정 이름·주소·비밀번호가 들어갈 수 있는 오류 문장은 내보내지 않는다).
  - 로그 한 줄: `` `[stores] ${mode} 읽기 실패: ${label} ${message}` ``. `message`는 다음 **순서**로 만든다. ① 원문 `String(error?.message ?? error)`에서, `config.db?.password`가 빈 글자가 아닌 문자열이면 그 값을 `replaceAll`로 모두 `***`로 바꾼다. ② 제어문자를 공백으로 바꾼다. ③ 앞 200자로 자른다. 자르기나 제어문자 바꾸기를 먼저 하면 비밀번호가 경계에 걸리거나 모양이 달라져 가려지지 않는다. 오류 객체 전체나 `config.db`를 로그에 넘기지 않는다. 호출은 `try { logger.error?.(line); } catch { /* 로그 실패는 무시한다 */ }`로 감싼다(`server/ai-log.js:104`와 같은 방식).
- `createCache`(`server/cache.js`)의 실제 동작과 그에 따른 `/stores`의 기대 동작:
  - 읽은 지 5분 미만이면 DB를 부르지 않고 읽어 둔 값을 준다.
  - 5분 이상 6시간 이하이면 **읽어 둔 값을 바로 주고** 뒤에서 다시 읽는다(같은 모드의 다시 읽기는 동시에 하나만 돈다). 다시 읽기가 성공하면 다음 요청부터 새 값이다.
  - 다시 읽기가 실패하면 그 모드는 5분 동안 DB를 부르지 않는다. 그동안 읽어 둔 값이 6시간 이내면 그 값을, 없거나 6시간을 넘었으면 저장된 오류로 곧바로 실패한다(DB를 다시 부르지 않는다).
  - 읽어 둔 값이 없으면(첫 요청, 또는 6시간 초과) 그 요청이 다시 읽기를 기다린다. 실패하면 503이다.
  - 캐시 키는 모드(`'lunch'`·`'cafe'`)이고 두 모드는 서로 영향이 없다.
- 핸들러: `/stores` 분기를 **`/health` 분기 뒤, `if (url.pathname !== '/recommend') return send(response, 404, failure('not-found'));`(지금 219행) 바로 앞**에 넣는다. 메서드 검사(`OPTIONS` 204, `GET` 외 405), CORS 헤더, `Content-Type`, `Cache-Control: no-store`는 이미 위에서 처리되므로 `/recommend`와 같다.

  ```js
  if (url.pathname === '/stores') {
    if (!getStores) return send(response, 404, failure('not-found'));
    const mode = url.searchParams.get('mode') ?? '';
    if (!Object.hasOwn(STORE_KINDS, mode)) return send(response, 400, failure('bad-request'));
    let entry;
    try {
      entry = await getStores(mode);
    } catch {
      return send(response, 503, failure('stores-unavailable'));
    }
    return send(response, 200, {
      ok: true, mode, stores: entry.value, updatedAt: new Date(entry.receivedAt).toISOString(),
    });
  }
  ```

  - `readStoreRows`가 없으면(= 설정에 `db`가 없음) `mode`와 상관없이 404 `not-found`다(경로가 없는 것처럼). `server/app.js`는 `config.db`가 있는지로 판단하지 않고 `readStoreRows`가 함수인지로만 판단한다(`config.db?.password`는 로그에서 가릴 값으로만 읽는다).
  - `mode` 검사는 `Object.hasOwn`으로 한다(`constructor`, `__proto__`, `toString`이 통과하면 안 된다).
  - `updatedAt`은 캐시 항목의 `receivedAt`(그 목록을 DB에서 읽은 시각)이다. 오래된 값을 내보낼 때는 옛 시각이 나간다.
- `/health`: 기존 필드는 이름·값·순서를 그대로 두고, **`getStores`가 있을 때만** 마지막에 `stores` 키를 더한다.

  ```js
  ...(getStores ? { stores: { lunch: { ...storeHealth.lunch }, cafe: { ...storeHealth.cafe } } } : {}),
  ```

  모양: `"stores": { "lunch": { "count": 76, "loadedAt": "2026-12-15T02:10:00.000Z", "error": null }, "cafe": { "count": null, "loadedAt": null, "error": "ECONNREFUSED" } }`. `count`는 읽어 둔 가게 수(정수) 또는 `null`(아직 한 번도 못 읽음), `loadedAt`은 마지막으로 성공한 읽기의 ISO 시각 또는 `null`, `error`는 마지막 읽기가 실패했으면 `storeErrorLabel` 값, 성공했으면 `null`이다.
  - `db`가 없을 때 `stores` 키를 넣지 않는 이유: `tests/server-app.test.js:139`와 `:158`이 `/health` 본문 전체를 `deepEqual`로 검사하고 있어서, 키를 항상 넣으면 기존 테스트를 고쳐야 한다.
- 오류의 자세한 내용은 응답에 넣지 않는다. 응답 본문은 위 세 실패 모양(`bad-request`, `not-found`, `stores-unavailable`)뿐이다.

#### 4. `server/index.js`
- 설정 검증 조건 목록(지금 15~29행의 `||` 사슬)에 한 줄을 더한다: `|| (config.db !== undefined && !validDb(config.db))`. 실패하면 지금처럼 `추천 서버 설정 형식 오류`를 던지고 종료한다(설정 내용은 출력하지 않는다).
- `validDb(db)`(같은 파일 안의 작은 함수):
  - `db`가 `null`이 아닌 객체이고 배열이 아니다.
  - `host`, `database`, `user`는 빈 글자가 아닌 문자열이다.
  - `port`는 1~65535의 정수다.
  - `password`는 문자열이다.
- 드라이버는 **동적 import**로, `db`가 있을 때만 불러온다. `db`가 없는 설정에서는 `server/node_modules`가 없어도 서버가 떠야 하기 때문이다.

  ```js
  let readStoreRows;
  if (config.db !== undefined) {
    const { createStoreReader } = await import('./store-db.js');
    readStoreRows = createStoreReader(config.db);
  }
  const { handler, warmUp, preWarm } = createApp({ config, tagStore, aiLog, readStoreRows });
  ```

- 서버가 뜰 때 DB에 연결하거나 조회하지 않는다. 기동 로그에 `db`의 값을 찍지 않는다.

#### 5. `server/config.example.json`
마지막 항목으로 다음을 더한다(값은 설계서 4.3절과 같다. 비밀번호는 자리 표시). **`host` 값 `127.0.0.1`은 8절(호스트 네트워크)에 딸린다.**

```json
"db": {
  "host": "127.0.0.1",
  "port": 3306,
  "database": "ai_selector_db",
  "user": "lunch-selector-api",
  "password": "여기에_비밀번호"
}
```

#### 6. `server/package.json`과 잠금 파일 (새 파일)
- 내용은 다음 모양이다. **`"type": "module"`이 꼭 있어야 한다.** `server/` 안에 `package.json`이 생기면 `server/*.js`의 모듈 형식은 루트가 아니라 이 파일이 정한다. 루트 테스트가 `../server/app.js`를 import하므로 이 값이 빠지면 기존 서버 테스트가 깨질 수 있다.

  ```json
  {
    "name": "lunch-selector-server",
    "private": true,
    "type": "module",
    "dependencies": {
      "mysql2": "<설치 시점의 안정판 정확한 버전>"
    }
  }
  ```

- **순서**: 먼저 `server/package.json`을 `dependencies` 없이 `name`·`private`·`type` 세 항목만으로 만든다(위 예시의 `<…>` 자리표시를 그대로 적으면 설치가 실패한다). 그다음 `server/` 폴더에서 `npm install --save-exact mysql2`로 설치해 버전을 정확한 값으로 고정하고 `server/package-lock.json`을 만든다. 버전 숫자는 설치 결과를 그대로 쓴다(지시서에 적힌 숫자 없음). 설치한 버전을 완료 보고에 적는다.
- `npm install`이 루트 `package.json`이나 루트에 `node_modules`·잠금 파일을 만들지 않았는지 확인한다(`git diff --exit-code -- package.json`, `git status --short`).

#### 7. `server/Dockerfile`과 `.gitignore`
- `.gitignore`에 `/server/node_modules/`를 한 줄 더한다.
- 지금 Dockerfile에서 확인한 사실: 6행의 `install -d -o node -g node /app/server/data /home/node/.claude`는 마지막 폴더만 `node` 소유로 만들고 중간에 생기는 `/app`, `/app/server`는 root 소유로 남는다. 8행 `USER node` 뒤에는 `/app/server` 아래에 `node_modules`를 만들 수 없다. `COPY`로 넣은 파일도 root 소유다.
- 고칠 내용
  1. 6행의 `install -d` 대상에 `/app/server`를 더한다: `install -d -o node -g node /app/server /app/server/data /home/node/.claude`.
  2. Claude CLI 설치 `RUN`(15~18행) 뒤, 지금의 `COPY package.json ./` 앞에 다음을 넣는다. 패키지 설치 층을 소스 복사보다 앞에 두어 소스만 바뀔 때 다시 설치하지 않게 한다.

     ```dockerfile
     COPY server/package.json server/package-lock.json ./server/
     RUN cd server && npm ci --omit=dev
     ```

  3. 나머지 복사(`package.json`, `js/`, `server/*.js`, 태그 시드)는 지금 순서 그대로 둔다. `server/*.js`에 새 파일 `stores.js`·`store-db.js`가 함께 들어간다.
- 위 순서로 `npm ci`가 `node` 사용자로 `/app/server/node_modules`를 만들 수 있다고 판단했지만 **확신이 없다. 코덱스가 `docker build -f server/Dockerfile .`로 확인한다.** 실패하면 원인과 고친 순서를 보고에 적는다(예: `install -d`가 기대대로 소유자를 주지 않는 경우, `COPY`가 폴더 소유자를 바꾸는 경우. 그럴 때는 `COPY --chown=node:node`를 쓰는 방법이 있다).

#### 8. 컨테이너 네트워크 (`server/compose.example.yml`) — 확정(2026-12-15)

- 서비스 `lunch-recommend`에 `network_mode: host`를 넣고 `ports:` 항목(7~8행)을 지운다. 볼륨, `healthcheck`, `restart`는 그대로 둔다(`healthcheck`는 컨테이너 안에서 `localhost:<port>`를 부르므로 호스트 네트워크에서도 같다).
- 이유: 컨테이너가 호스트의 MariaDB(`127.0.0.1:3306`)에 닿아야 한다. 호스트 네트워크에서는 서버가 호스트의 `8787`을 직접 연다.
- `docs/SETUP.md`의 "AI 메뉴 추천 서버" 절 133행 "`port`를 변경하면 Compose의 포트 매핑도 맞춘다"는 호스트 네트워크에서는 맞지 않는다. "Compose는 호스트 네트워크를 쓰므로 `port`가 곧 호스트 포트다"로 고친다.
- 아래 10-1 SETUP의 "호스트 네트워크와 방화벽" 항목도 이 절에 딸린다.
- **네트워크 방식이 바뀌면 함께 바뀌는 곳이 두 군데 더 있다**: 5절 `server/config.example.json`의 `db.host` 값과, 10-1 SETUP의 조회 계정 SQL에서 호스트 부분(`@'127.0.0.1'`). 호스트 네트워크일 때만 `127.0.0.1`이 맞다(다른 방식이면 컨테이너 안의 `127.0.0.1`은 컨테이너 자신이다).

#### 9. 사이트
##### 9-1. `js/config.js`
`RECOMMEND_MODE` 다음 줄에 다음을 더한다.

```js
// 가게 목록을 받을 서버의 HTTPS 주소(끝 슬래시 없이). 비워두면 시트만 읽는다.
export const STORES_URL = 'https://colossuskim.duckdns.org:29187';
```

##### 9-2. `js/store-server.js` (새 파일, DOM 없는 순수 모듈)
`js/recommend.js`의 `parseRecommendation`·`fetchRecommendation`과 같은 성격이다. import는 없다.

- `export function buildStoresUrl(base, modeId)` → `` `${base}/stores?mode=${encodeURIComponent(modeId)}` ``
- `export function parseStoresResponse(json)` → `Store[] | null`
  - `json?.ok !== true`이거나 `json.stores`가 배열이 아니면 `null`.
  - 가게 하나라도 아래에 맞지 않으면 전체를 `null`로 본다(설계서 4.2절 기준).
    - 객체다(`null`·배열이 아니다).
    - `name`, `region`: 문자열.
    - `categories`, `groups`: 배열이고 모든 항목이 문자열.
    - `closedDays`: 배열이고 모든 항목이 0~6의 정수(`Number.isInteger`).
    - `crowd`: `'여유'`·`'보통'`·`'혼잡'` 중 하나이거나 `null`.
  - `memo`, `address`는 4.2절의 검사 대상이 아니다. 문자열이면 그대로, 아니면 빈 글자로 담는다(화면과 지도가 문자열을 기대한다).
  - 돌려주는 값은 새 배열과 새 객체다. 각 가게는 `{ name, categories, groups, closedDays, region, crowd, memo, address }` 여덟 필드만 담고 배열도 복사한다(응답 객체를 고쳐도 결과가 바뀌지 않는다).
  - 가게 0곳이면 `[]`를 돌려준다(0곳 판정은 아래 `fetchServerStores`가 한다).
  - `mode`, `updatedAt`은 검사하지 않는다.
- `export async function fetchServerStores(url, fetchFn = fetch, { timeout = 3000 } = {})` → `{ ok: true, stores: Store[] } | { ok: false, reason: string }`. **절대 throw하지 않는다.**
  - `fetchRecommendation`과 같은 구조로 `AbortController`와 마감 `Promise`를 `Promise.race`로 묶는다. 마감은 응답 본문 읽기(`response.json()`)까지 덮는다. 마감이 오면 `controller.abort()`를 부르고 `{ ok: false, reason: 'timeout' }`.
  - `fetchFn(url, { signal })`가 throw하면 `'network'`.
  - `response.ok`가 아니면 `` `http-${response.status}` ``.
  - `response.json()`이 throw하거나 `parseStoresResponse`가 `null`이면 `'shape'`.
  - 가게가 0곳이면 `'empty'`.
  - 그 밖에는 `{ ok: true, stores }`. 타이머는 `finally`에서 지운다.

##### 9-3. `js/data.js`
- import 추가: `import { buildStoresUrl, fetchServerStores } from './store-server.js?v=<지금 값>';`(값은 `npm run bump`가 맞춘다).
- 새 함수:

  ```js
  /**
   * 가게 목록 서버를 먼저 읽고, 쓰지 못하면 시트 CSV를 읽는다.
   * @param {{ serverUrl: string, modeId: string, sheetUrl: string, fetchFn?: typeof fetch,
   *   warn?: (message: string) => void, serverTimeout?: number }} options
   * @returns {Promise<Store[]>}
   */
  export async function loadStoresWithFallback({
    serverUrl, modeId, sheetUrl, fetchFn = fetch, warn = console.warn, serverTimeout = 3000,
  }) { … }
  ```

  1. `serverUrl`이 비어 있으면(falsy) 서버를 부르지 않고 `return loadStores(sheetUrl, fetchFn);`.
  2. `const result = await fetchServerStores(buildStoresUrl(serverUrl, modeId), fetchFn, { timeout: serverTimeout });`
  3. `result.ok`면 `result.stores`를 돌려준다(시트를 부르지 않는다).
  4. 아니면 `` warn(`가게 목록 서버를 쓰지 못해 시트를 읽습니다: ${result.reason}`) ``를 한 번 부르고 `return loadStores(sheetUrl, fetchFn);`. 시트도 실패하면 지금처럼 그 오류가 그대로 던져진다.
- 기존 `loadStores`, `fetchCsvRows`, `createRequestCounter`는 바꾸지 않는다. `server/sheet.js`가 `loadStores`를 쓰고 있다(`data.js`가 새로 `store-server.js`를 불러와도 Node에서 문제없다. `store-server.js`는 DOM을 쓰지 않는다).

##### 9-4. `js/app.js`
- import 바꾸기
  - `./config.js` import 목록에 `STORES_URL`을 더한다.
  - `./data.js` import를 `{ loadStoresWithFallback, fetchCsvRows, createRequestCounter }`로 바꾼다(`loadStores`는 `load()`에서만 쓰였다. 지우기 전에 `grep -n "loadStores" js/app.js`로 다시 확인한다).
- `load()`의 867행을 다음으로 바꾼다. 나머지(불러오는 중 문구, `loads` 번호 확인, 실패 시 `가게 목록을 불러오지 못했어요`와 다시 시도 버튼, `storeCache.set`, 지역 버튼)는 그대로다.

  ```js
  stores = storeCache.get(mode.id)
    ?? (await loadStoresWithFallback({ serverUrl: STORES_URL, modeId: mode.id, sheetUrl: dataUrl(mode) }));
  ```

- 880행 `setMessage('시트에 가게가 없어요');`를 `setMessage('가게가 없어요');`로 바꾼다. 다른 문구는 바꾸지 않는다.
- 바뀐 흐름: 모드의 목록이 `storeCache`에 있으면 그것을 쓴다. 없으면 서버(최대 3초) → 실패 시 콘솔 경고 한 줄 + 시트(지금의 10초 제한) → 시트도 실패하면 기존 오류 화면이다. 화면에는 출처를 따로 알리지 않는다.

##### 9-5. 버전
사이트 코드를 고친 뒤 `npm run bump`를 실행하고 생성된 변경(`index.html`과 `js/*.js`의 `?v=`)을 그대로 둔다. 새 파일 `js/store-server.js`를 import하는 `js/data.js`의 줄에도 같은 `?v=`가 붙었는지 확인한다. `server/`의 import는 bump 대상이 아니므로 바뀌지 않아야 한다.

#### 10. 문서
##### 10-1. `docs/SETUP.md`
"AI 메뉴 추천 서버" 절 바로 뒤에 `## 가게 목록 DB 연결` 절을 새로 둔다. 기존 SETUP의 문어체를 따르고 다음을 담는다.
- 하는 일: 추천 서버가 `ai_selector_db.store`에서 `active = 1`인 가게를 구분(`식사`→점심, `카페`→카페)별로 읽어 `GET /stores?mode=lunch|cafe`로 내어 준다. 사이트는 이 경로를 먼저 부르고, 3초 안에 답이 없거나 실패하면 시트 CSV를 읽는다.
- 조회 계정 만들기(사용자가 MariaDB에서 직접 실행, 설계서 4.3절 그대로. **계정의 호스트 부분 `@'127.0.0.1'`은 8절에 딸린다**):

  ```sql
  CREATE USER 'lunch-selector-api'@'127.0.0.1' IDENTIFIED BY '여기에_비밀번호';
  GRANT SELECT ON ai_selector_db.store TO 'lunch-selector-api'@'127.0.0.1';
  ```

- 설정: `server/config.json`에 `db`(`host`, `port`, `database`, `user`, `password`)를 넣는다. 형식이 틀리면 서버가 `추천 서버 설정 형식 오류`로 시작하지 않는다. `db`가 없으면 `/stores`는 404이고 사이트는 시트만 읽는다. 서버가 뜰 때 DB에 못 붙어도 서버는 뜬다(첫 조회 때 연결한다).
- 설치: 드라이버 `mysql2`는 `server/package.json`에 있고 Docker 이미지를 만들 때 설치된다. Docker 없이 실행하면 먼저 `npm ci --prefix server`를 실행한다.
- 호스트 네트워크와 방화벽(8절에 딸림): Compose는 `network_mode: host`를 쓰므로 컨테이너에서 DB가 `127.0.0.1:3306`으로 닿는다. 외부 HTTPS 주소를 `8787`로 넘겨 주는 리버스 프록시(운영 서버에서는 Caddy)의 넘겨 줄 주소를 함께 확인한다. 프록시가 같은 서버에서 호스트의 프로그램으로 돌고 `localhost:8787`로 넘기면 바꿀 것이 없다. 프록시가 컨테이너로 돌면서 추천 서버를 컨테이너 이름(예: `lunch-recommend:8787`)으로 가리키고 있었다면, 호스트 네트워크에서는 그 이름이 풀리지 않으므로 호스트의 주소로 바꿔야 한다. 프록시가 컨테이너이거나 다른 기기에 있으면 서버 방화벽(ufw)이 `8787`로 들어오는 요청을 막을 수 있으므로 그 출발지에 한해 `8787`을 연다(예: `sudo ufw allow from <프록시 주소 또는 대역> to any port 8787 proto tcp`). 연결이 바로 거부되면 넘겨 줄 주소를, 응답 없이 시간 초과가 나면 방화벽을 먼저 본다.
- 확인: `curl http://localhost:8787/health`의 `stores.lunch`·`stores.cafe`(`count`, `loadedAt`, `error`)와 `curl 'http://localhost:8787/stores?mode=lunch'`. `error`에는 `ECONNREFUSED`, `ER_ACCESS_DENIED_ERROR`, `STORE_DB_TIMEOUT` 같은 오류 코드만 나오고 자세한 내용은 `docker logs lunch-recommend`의 `[stores]` 줄에 있다.
- 캐시: 모드별로 5분 동안 읽어 둔 목록을 쓴다. DB를 고치면 길어야 5분 뒤에 사이트에 보인다. 다시 읽기에 실패하면 읽어 둔 목록을 6시간까지 내보내고 5분 뒤에 다시 시도한다.
- 서버가 멈추거나 DB가 답하지 않으면 사이트는 시트 CSV로 되돌아간다. 브라우저 콘솔에 경고가 한 줄 남는다.
- **시트를 고친 뒤 DB에 반영해야 사이트에 보인다.** 서버가 정상일 때는 DB의 목록이, 서버가 멈춘 동안에는 시트의 목록이 보인다. 가게 이름을 시트와 다르게 적으면 그 가게의 별점이 이어지지 않는다(별점은 모드·지역·가게 이름으로 묶인다).
- 사이트 주소 설정: `js/config.js`의 `STORES_URL`. 비우면 시트만 읽는다. 바꾼 뒤 `npm run bump`.
- 배포 순서: 서버 먼저, 사이트 나중.

##### 10-2. `README.md` — 사실과 달라지는 문장만 최소로 고친다
고칠 후보는 아래뿐이다. 이 밖의 절(고민했던 것들의 과거 이야기, mermaid 그림, 배지, `tests/ … 178개` 줄)은 건드리지 않는다. 문체는 README의 해요체를 따른다.
- 51행 `✏️ 누구나 고치는 목록`: "시트만 고치면 몇 분 안에 반영돼요"가 더는 맞지 않는다. 가게 목록은 추천 서버의 DB에서 읽고, 시트를 고친 내용은 DB에 반영해야 보이며, 서버가 멈추면 시트를 읽는다는 내용으로 고친다.
- 101행: "외부 npm 패키지는 필요 없어요"를 "DB 연결에 `mysql2` 하나를 써요"로 바꾸고, 서버가 가게 목록도 내어 준다는 한 문장을 더한다.
- 305행 `데이터` 줄: 가게 목록은 MariaDB(추천 서버 경유, 실패 시 시트 CSV)라는 내용을 더한다.
- 307행 `AI 추천 서버` 줄: `(외부 npm 패키지 없음)`을 `· mysql2`로 바꾼다.
- 구조(313~353행): `js/` 아래에 `store-server.js` 줄(예: `# 가게 목록 서버 응답 검사 · 3초 제한`)을 `recommend.js` 줄과 같은 형식으로 더하고, `data.js` 줄 설명에 "서버 → 시트 순서"를 더한다. `server/` 아래에 `stores.js`(DB 행 → 가게 표 변환), `store-db.js`(MariaDB 조회 · 3초 제한), `package.json`(서버 전용 의존성) 줄을 더하고, `app.js` 줄을 `/recommend · /stores · /health · CLI 대기열`로 고친다.

### 완료 조건 (DoD)
- 위 1~10이 구현되어 있다(8절은 지시를 보낼 때의 내용대로).
- **기존 245개 테스트는 고치지 않고 통과한다.** 고쳐야 하는 곳이 있으면 멈추고 이유를 보고에 적는다.
- 새 테스트(Node 내장 `node:test`, DOM 없음, 실제 DB·네트워크 없음):
  - `tests/server-stores.test.js` — 행 변환 순수 함수
    - `dbRowsToTable`: 첫 줄이 `가게명, 업종, 그룹, 정기휴무, 지역, 혼잡도, 메모, 주소` 순서, 칸 순서가 `name, categories, grp, closed_days, region, crowd, memo, address`, `null`·`undefined`는 빈 글자, 숫자는 문자열, 빈 배열이면 머리글 한 줄만, 배열이 아니면 throw, 입력을 고치지 않음.
    - `dbRowsToStores`: `categories: '돈까스, 우동'`, `grp: '3층,4층'`, `closed_days: '토,일'`, `crowd: '혼잡'`인 행이 `{ categories: ['돈까스','우동'], groups: ['3층','4층'], closedDays: [0, 6], crowd: '혼잡' … }`가 된다. 같은 내용을 CSV 표로 만든 `rowsToStores` 결과와 `deepEqual`이다. 모르는 혼잡도는 `null`.
  - `tests/server-stores-app.test.js` — `createApp`에 가짜 `readStoreRows`·`now`·`logger`를 넘긴다(`tests/server-app.test.js`의 가짜 요청·응답 방식. 설정은 `allowedOrigins: ['https://colossuscms.github.io']`(빠지면 `server/app.js`의 CORS 검사에서 `TypeError`가 난다), `classifier: 'off'`, `recommender: 'off'`, `regions: {}`, `lunchHours: [11]`, `sheetCsvUrl`은 예시 주소, `tagStore`는 `{ read: async () => ({}) }`, `db`에는 `password: 'secret-pw'`를 넣는다).
    - 정상: `/stores?mode=lunch` 200, 본문이 `{ ok: true, mode: 'lunch', stores: [...], updatedAt: <가짜 now의 ISO> }`, `readStoreRows`가 `'식사'`로 불림. `mode=cafe`는 `'카페'`. 허용 출처면 CORS 헤더, `Cache-Control: no-store`.
    - 모드 오류: `mode` 없음, `dinner`, `constructor`, `__proto__`가 400 `bad-request`이고 `readStoreRows`가 불리지 않음. `POST /stores`는 405.
    - 설정 없음: `readStoreRows`를 넘기지 않으면 `/stores?mode=lunch`와 `/stores`가 404 `not-found`이고 `/health`에 `stores` 키가 없음.
    - DB 실패(읽어 둔 값 없음): 503 `stores-unavailable`. 응답 본문에 `secret-pw`가 없음. 5분 안의 다음 요청도 503이고 `readStoreRows`가 다시 불리지 않음. 5분 뒤에는 다시 불림.
    - 캐시 재사용: 5분 안의 두 번째 요청은 `readStoreRows`를 부르지 않음. 동시에 온 두 요청은 한 번만 부름. `lunch`와 `cafe`는 따로 부름.
    - 오래된 값 내보내기: 성공 뒤 5분이 지나고 DB가 실패해도 200과 **옛 `updatedAt`**의 옛 목록이 나옴. 뒤의 다시 읽기가 실패한 뒤(`await setImmediate()`) `/health`의 `stores.lunch.error`가 그 오류 코드이고 `count`·`loadedAt`은 이전 값 유지. 다시 읽기가 실패한 뒤 5분 안의 요청은 `readStoreRows`를 부르지 않고 옛 목록을 준다. 처음 성공에서 **6시간을 1ms 이상 넘긴 뒤**(`server/cache.js`의 비교가 `age <= STALE_LIMIT`라서 정확히 6시간이면 아직 옛 값이 나온다) 다시 실패하면 503.
    - 다시 읽기 성공: 5분 뒤 DB 내용이 바뀌면 그 요청은 옛 목록, 다시 읽기가 끝난 다음 요청은 새 목록과 새 `updatedAt`.
    - `/health`: 첫 조회 전 `stores`가 `{ lunch: { count: null, loadedAt: null, error: null }, cafe: { count: null, loadedAt: null, error: null } }`. 성공 뒤 `count`·`loadedAt`. 오류 코드가 없는 오류(`new Error('x')`)는 `'store-read-failed'`. **`code`가 형식에 맞지 않는 오류도 `'store-read-failed'`다**: `code`가 `'secret-pw'`(소문자·하이픈), `'econnrefused'`(소문자), 41자짜리 대문자열, 숫자 `1045`인 경우를 각각 넣어 본다. `createCache`가 실패한 모드를 5분 동안 다시 읽지 않으므로, 실패 케이스마다 새 `createApp`을 만들거나 케이스 사이에 가짜 `now`를 5분 이상 넘긴다. **`message`와 `code` 양쪽에 `secret-pw`가 들어간 오류로 실패시킨 뒤 `JSON.stringify(/health 본문)`에 `secret-pw`가 없다.** 기존 필드(`ok`, `untagged`, `classifier`, `ai` 등)가 그대로 있음.
    - 로그: 실패 시 `logger.error`가 `[stores] lunch 읽기 실패:`로 시작하는 한 줄로 불리고, 오류 문장에 들어 있던 `secret-pw`가 `***`로 바뀌어 있음. `logger`에 `error`가 없어도 요청이 503으로 끝남.
  - `tests/store-server.test.js` — 사이트 응답 검사와 시트 되돌아가기
    - `parseStoresResponse`: 정상 응답을 여덟 필드로 복사(돌려받은 배열·객체가 응답과 다른 참조), `memo`·`address`가 없으면 빈 글자, `memo: 1`처럼 문자열이 아니어도 빈 글자, 가게 객체에 여분 키(예: `rowNumber: 3`)가 있어도 결과에는 여덟 필드만 있음, `crowd: null` 허용, 빈 `stores`는 `[]`. `null`, `ok: false`, `stores` 없음·배열 아님, 가게 하나의 `name`·`region`이 문자열 아님, `categories`·`groups`가 배열 아님·숫자 항목, `closedDays`에 `7`·`-1`·`1.5`·`'1'`, `crowd: '많음'`이면 각각 `null`.
    - `fetchServerStores`: 200 정상 → `ok: true`, 503 → `http-503`, 잘못된 JSON → `shape`, 모양 틀림 → `shape`, 0곳 → `empty`, `fetchFn` throw → `network`, 응답 없음(`timeout: 10`) → `timeout`이고 `signal.aborted`, 본문 대기 중 마감 → `timeout`. 어떤 경우에도 reject하지 않음.
    - `buildStoresUrl('https://x', 'cafe')` → `https://x/stores?mode=cafe`.
    - `loadStoresWithFallback`(가짜 `fetchFn`이 주소로 서버·시트를 구분, 가짜 `warn`):
      - `serverUrl: ''` → 서버를 부르지 않고 시트만 읽음, `warn` 0회.
      - 서버 정상 → 서버 목록을 돌려주고 시트를 부르지 않음, `warn` 0회.
      - 연결 실패, 시간 초과(`serverTimeout: 10`), 200이 아님, 모양이 다름, 가게 0곳 → 각각 시트 목록을 돌려주고 `warn`이 1회, 메시지에 사유(`network`, `timeout`, `http-503`, `shape`, `empty`)가 들어 있음.
      - 서버도 시트도 실패 → reject.
- 셀프리뷰에서 순서대로 실행하고 결과를 보고에 적는다.
  1. `server/`에서 `npm install --save-exact mysql2`(설치한 버전 기록).
  2. `npm run bump`
  3. `npm test` — 245 + 새 테스트 모두 통과, 실패·건너뜀 0개.
  4. `git diff --check`
  5. `git status --short` — 이번 변경과 착수 전 항목만 있는지, 루트에 `node_modules`·잠금 파일이 생기지 않았는지, `server/node_modules`가 목록에 나오지 않는지(무시됨).
  6. `git diff --exit-code -- package.json` — 출력 없이 종료 코드 0.
  7. `grep -rn "mysql2\|store-db" server/app.js server/stores.js tests js` — 결과가 없어야 한다(드라이버는 `server/index.js`의 동적 import와 `server/store-db.js`에만 있다).
  8. 루트 `npm test`가 `server/node_modules` 없이도 도는지: `server/node_modules`를 잠시 다른 이름으로 옮기고 `npm test`를 돌린 뒤 되돌린다.
- 임시 설정 기동 확인: 임시 폴더에 설정 파일을 만들고 `node server/index.js --config <임시 파일>`로 띄운다. 임시 설정은 035 지시서처럼 `classifier`·`recommender`를 `"off"`, `logDir`·`tagsFile`을 임시 폴더로 두고, `port`는 비어 있는 높은 포트, `regions`·`lunchHours`·`sheetCsvUrl`은 형식만 맞춘다(`recommender: "off"`라 기동 때 외부를 부르지 않는다). 각 결과를 표로 보고에 적는다.
  1. `db` 없음 → 서버가 뜨고 `/stores?mode=lunch`가 404 `not-found`, `/health`에 `stores` 키 없음.
  2. `db`가 **닫힌 로컬 포트**(예: `127.0.0.1`의 쓰지 않는 높은 포트. `3306`은 쓰지 않는다. 먼저 닫혀 있는지 확인한다)를 가리킴 → 서버가 뜨고(기동 로그에 DB 오류가 없음), `/stores?mode=lunch`가 몇 초 안에(3초 이내) 503 `stores-unavailable`, 이어서 `/health`의 `stores.lunch.error`가 오류 코드(예: `ECONNREFUSED`), 서버 출력의 `[stores]` 줄에 비밀번호 값이 없음. 걸린 시간을 적는다.
  3. `db` 형식 오류(`port: "3306"`, `host: ""`, `password` 없음, `db: []` 중 최소 두 가지) → `추천 서버 설정 형식 오류`로 종료(종료 코드 1).
- Docker가 있으면 `docker build -f server/Dockerfile .` 결과(성공 여부, 실패면 원인과 조치)를 적는다. 이미지 안에서 `node -e "import('mysql2/promise').then(() => console.log('ok'))"`를 `/app/server`에서 실행해 드라이버가 설치됐는지 확인할 수 있으면 함께 적는다. 컨테이너를 실제 DB에 붙여 띄우지는 않는다. Docker가 없으면 "확인하지 못함"이라고 적는다.
- 이 파일 아래에 "## 완료 보고 (Codex)"를 쓰고 `docs/agents/worklog.md`에 한 줄을 더한다. 보고에는 변경 파일 목록, 설치한 `mysql2` 버전, 위 명령과 결과, 명세와 달라진 점·판단한 점(없으면 "없음"), 미해결·확인 필요를 적는다.

### 주의
- 실제 DB 연결, 컨테이너 기동, 실사이트 동작은 사용자가 확인한다. 브라우저로 띄워 보지 못했으면 "됐다"고 쓰지 말고 확인하지 못했다고 적는다. 띄워 볼 때 포트는 5173 고정(`npx serve -l 5173 .`)이고 별점·의견 전송은 누르지 않는다. 로컬에서는 `STORES_URL`의 서버가 실제 운영 서버이므로, 띄워 보면 사이트가 운영 추천 서버의 `/stores`를 부른다(이 사이클 배포 전이면 404 → 시트로 되돌아감). 운영 서버를 부르는 것이 싫으면 띄워 보지 않는다.
- `createCache`가 실패를 5분간 기억하므로, 테스트에서 "다시 불리는지"를 볼 때는 가짜 `now`를 5분 이상 넘긴다.
- 오래된 값을 내보내는 요청은 다시 읽기를 기다리지 않고 곧바로 답한다. 뒤의 실패 결과(`/health` 오류)를 확인하려면 `await setImmediate()`(`node:timers/promises`)로 한 번 넘긴다.
- `js/stores.js`, `js/select.js`, `js/csv.js`는 바꾸지 않는다. 서버와 사이트가 같은 `rowsToStores`를 쓰는 것이 이번 설계의 요점이다.
- `/health`는 공개 경로다. 비밀번호, 접속 문자열, 계정 이름, 호스트를 넣지 않는다. 오류 코드만 넣는다.
- 사이트·문서 문구는 존댓말(해요체) 또는 기존 SETUP의 문어체를 따른다. 콘솔 경고는 기존 `js/stores.js`의 경고처럼 평서문(`…읽습니다`)이다.

## 완료 보고 (Codex)

가게 목록 조회를 서버에 연결했다. 점심·카페는 각각 5분 캐시를 사용하며, 서버 조회에 실패하거나 목록이 비어 있으면 사이트가 기존 시트 CSV를 읽는다. DB 행과 시트 행은 같은 `rowsToStores` 함수를 거친다.

### 변경 파일

- 서버 조회·기동 구성은 `server/stores.js`, `server/store-db.js`, `server/app.js`, `server/index.js`, `server/config.example.json`에 반영했다.
- 서버 전용 패키지·컨테이너 변경은 `server/package.json`, `server/package-lock.json`, `server/Dockerfile`, `server/compose.example.yml`, `.gitignore`에 반영했다.
- 사이트 조회·오류 처리는 `js/config.js`, `js/store-server.js`, `js/data.js`, `js/app.js`에 반영했다. bump가 이 중 모듈 참조와 `index.html`, `js/animation.js`, `js/dialogs.js`, `js/notice-markup.js`, `js/reveal.js`, `js/select.js`의 캐시 버전을 갱신했다.
- 테스트 파일은 `tests/server-stores.test.js`, `tests/server-stores-app.test.js`, `tests/store-server.test.js`를 추가했다.
- 운영 안내·작업 기록은 `README.md`, `docs/SETUP.md`, `docs/agents/worklog.md`, 이 지시서에 반영했다.

### 셀프리뷰

| 실행 명령 | 결과 |
|---|---|
| 서버 폴더에서 `npm install --save-exact mysql2` | 3.26.7 고정. 설치본 형 정의에서 연결·풀 옵션과 query timeout을 확인했다. |
| `npm run bump` | 최종 콘텐츠 해시 `d93b6550b80f`. |
| `npm test` | 기존 245개와 추가 56개가 통과했다. 실패·취소·건너뜀 0개. |
| `git diff --check` | 출력 없이 종료 코드 0. |
| `git status --short` | 작업 전 항목과 이번 변경만 확인했다. 루트에 node_modules·잠금 파일이 없고 서버 node_modules는 무시된다. |
| `git diff --exit-code -- package.json` | 출력 없이 종료 코드 0. |
| `grep -rn "mysql2\|store-db" server/app.js server/stores.js tests js` | 일치 0건, 종료 코드 1. |
| 서버 node_modules를 임시 폴더로 옮긴 뒤 `npm test` | 301개 통과, 실패·취소·건너뜀 0개. 검사 후 원위치로 복구했다. |
| `docker build --iidfile <임시 파일> -f server/Dockerfile .` | 성공. Dockerfile의 복사 대상만 임시 컨텍스트에 담아 실제 설정을 제외했다. |
| 이미지의 /app/server에서 `node -e "import('mysql2/promise').then(() => console.log('ok'))"` | 네트워크를 끈 컨테이너에서 `ok`, 종료 코드 0. |

### 임시 설정 기동 검사

각 경우에 `node server/index.js --config <임시 파일>`을 실행했다. 추천·분류는 off로 두고 임시 태그·로그 경로를 사용했다.

| 설정 | 결과 |
|---|---|
| db 생략 | 기동 성공. 점심 목록은 404 not-found, /health에서 stores 키 생략. |
| db가 닫힌 로컬 고포트를 가리킴 | 기동 시 DB 오류 없이 시작. 첫 점심 요청이 3.7ms 만에 503 stores-unavailable을 반환했다. /health에는 ECONNREFUSED가 기록됐고 서버 오류 로그에 비밀번호는 없었다. |
| port가 문자열 | 설정 형식 오류, 종료 코드 1. |
| host가 빈 문자열 | 설정 형식 오류, 종료 코드 1. |

### 판단 및 남은 확인

설계 4.2에 따라 HTTP 200만 목록으로 받아들인다. 201도 시트로 되돌아가는 경우에 포함해 검사했다. 배포 후 사용자가 실제 DB 계정으로 점심·카페의 목록과 가게 수, Caddy의 프록시 대상, 브라우저 동작을 확인해야 한다. 운영 DB·서비스를 사용하는 검사는 수행하지 않았다.

## 완료 확인 (PM)

2026-12-15에 수정 회차 없이 완료로 본다.

- PM 직접 확인: `npm test` 301개 통과, 루트 `package.json` 무변경, `git diff --check` 통과, 서버·사이트 변경분 전체를 읽었다.
- reviewer: Must·Should 없음. Nit 3건(아래 1번, `validDb`가 앞뒤 공백이 낀 값을 통과시키는 것, 지시서에 없는 테스트 1개 추가).
- supervisor 적대검증: PASS. 이상한 DB 행 11가지, 오류 객체 변형, 비밀번호 가리기, 마감 경쟁, 닫힌 포트와 응답 없는 가짜 DB로 실제 기동, 구현을 틀리게 바꾼 사본 16개(13개 검출, 나머지는 결과가 같은 변형), `server/node_modules` 없는 사본에서 301개 통과를 확인했다. Nit 2건은 고치지 않는다: 오류 객체의 `code`·`message` 접근이 throw하면 로그 한 줄과 `/health`의 오류 칸이 빠진다(응답은 503으로 정상, mysql2는 그런 객체를 던지지 않는다), 비밀번호 가운데에 제어문자가 끼어 나오는 오류 문장은 가려지지 않는다.
- supervisor DoD 판정: 13/13 도달.

PM이 정한 것:
1. 지시서 9-2는 서버 응답을 `response.ok`로 판정하라고 적었고 설계서 4.2절은 "200"이라고 적었다. 구현은 200만 받아들인다(201·204도 시트로 되돌아간다). **설계서 쪽이 맞다. 구현을 그대로 둔다.**
2. README 테스트 배지를 301로 고쳤다. `APP_VERSION`(v2.8)은 배포 때 올린다.

사용자가 확인할 것(배포 때): 조회 계정으로 실제 DB에 붙는지(`/health`의 `stores.lunch`·`stores.cafe`), 점심·카페 가게 수, Caddy가 추천 서버를 가리키는 주소, 실사이트에서 목록이 뜨는지와 서버를 멈췄을 때 시트로 되돌아가는지. 운영 MariaDB가 Docker의 포트 공개로 떠 있으면 `'lunch-selector-api'@'127.0.0.1'` 계정이 거부될 수 있다(확인하지 못한 추측이다). `/health`에 `ER_ACCESS_DENIED_ERROR`가 나오면 계정의 호스트 부분을 고친다.
