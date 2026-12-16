# 039 공지를 DB에서 읽기 (SQL + 서버 + 프론트)

## 지시 (PM)
- 설계서: `docs/design/2026-12-16/notice-db-backend-design.md`. 이번 범위는 **4절(DB)과 5절(사이클 039)**이다. 2절의 결정(N-1~N-6)과 10절의 확인 항목 9개는 사용자와 합의했다(2026-12-16).
- 앞선 작업: 037(가게 목록을 DB에서 읽기), 038(추천을 API에서 받기). 이번 작업은 037과 같은 구조를 공지에 적용한다. 다음 사이클 040에서 관리 포트·관리 기능·관리 페이지를 만든다. **이번에는 관리 쪽을 만들지 않는다.**
- 회차: 최초. 명세게이트(2026-12-16): PASS. Must 없음, Should 2건과 Nit 5건을 모두 반영했다.
- 작업 시작 시점의 저장소: `main` = `c3ca5eb`. 작업트리에는 착수 전부터 `docs/SETUP.md`와 `docs/agents/worklog.md`의 변경(v2.8 배포 뒤 PM이 고친 것), 추적되지 않는 `docs/design/2026-12-15/blueprint-app-and-db.md`와 `docs/design/2026-12-16/`, 그리고 이 지시서가 있다. 이 파일들의 기존 변경은 되돌리지 않는다. 기존 테스트는 295개다.

### 배경
지금 사이트는 구글 시트 공지관리 탭의 "웹에 게시" CSV에서 공지를 직접 읽는다(`js/app.js`의 `loadNotices`). 사용자는 공지를 홈서버 MariaDB의 **lunch-selector 전용 DB**(`lunch_selector_db`, 이번에 새로 만든다)로 옮기기로 했다. 추천 서버(`server/`)가 조회 계정으로 공지를 읽어 `GET /notices`로 내어 주고, 사이트는 이 경로를 먼저 부른다. 서버가 답하지 않을 때만 사이트가 지금처럼 시트를 읽는다. 시트의 공지 탭은 서버가 죽었을 때 쓰는 비상 연락 창구로 남는다(N-6).

가게 목록(037)과 다른 점이 하나 있다. **공지는 "없음"이 정상이다.** 서버가 빈 목록을 주면 사이트는 그대로 믿고 시트를 읽지 않는다. 빈 목록에서 시트로 돌아가면 DB에서 내린 공지가 시트에 남은 옛 공지로 되살아난다.

### 목표
1. 공지 테이블을 만드는 SQL 파일을 둔다(실행은 사용자).
2. 추천 서버에 `GET /notices`를 더한다. DB에서 켜진 공지를 읽어, 오늘(한국 날짜) 게시 기간 안의 것만 5분 캐시로 내어 준다.
3. 사이트는 공지를 서버 → (실패했을 때만) 시트 순서로 읽는다.
4. 루트 `npm test`는 지금처럼 아무것도 설치하지 않은 상태에서 통과한다.

### 하지 말 것
- 관리 포트, 관리 기능(`/api/…`), 관리 페이지, 쓰기 쿼리, 캐시를 비우는 기능을 만들지 않는다. 040의 일이다. `server/cache.js`를 고치지 않는다.
- `js/notice.js`, `js/notice-markup.js`, `js/dialogs.js`, `css/style.css`, `index.html`의 구조를 고치지 않는다(`index.html`은 `npm run bump`가 바꾸는 `?v=`만 바뀐다). 공지의 검사 규칙·표시 기간·숨김·정렬·팝업은 지금 코드를 그대로 쓴다.
- 가게 목록과 추천의 동작(`/stores`, `/recommend`, `server/stores.js`, `server/store-db.js`, `server/reco.js`, `js/store-server.js`, `js/data.js`)을 바꾸지 않는다. `server/app.js`에서는 아래 4번에 적은 곳만 고친다.
- 사이트의 시트 공지 읽기(`noticeUrl`, `NOTICE.gid`, `fetchCsvRows`)를 지우지 않는다. 비상 창구다.
- 저장소 루트 `package.json`을 고치지 않는다. `server/package.json`에 패키지를 더하지 않는다(`mysql2`만 그대로 쓴다).
- `js/config.js`의 `APP_VERSION`, README의 버전·테스트 배지와 구조 그림의 `tests/ … 178개` 줄을 바꾸지 않는다. PM이 릴리스 때 한다.
- `server/config.json`(사용자 실제 설정)을 읽지도 고치지도 않는다.
- **실제 DB(`192.168.0.200`, `127.0.0.1:3306`을 포함해 운영 DB가 있을 수 있는 모든 주소)나 ai-selector-module API에 접속하지 않는다.** SQL 파일을 실행하지 않는다. 테스트는 가짜 함수만 쓴다. 기동 확인은 닫힌 로컬 포트만 가리킨다.
- 실제 구글 폼으로 전송하지 않는다. 실제 구글 시트를 고치지 않는다.
- `projects/ai-selector-module`을 고치지 않는다. `store` 테이블을 옮기거나 그와 관련된 것을 만들지 않는다(N-5는 따로 한다).
- 커밋하지 않는다.

### 만들 것·고칠 것

#### 1. `server/sql/001-notice-tables.sql` (새 파일)
설계서 4.1절의 SQL을 그대로 담는다(`CREATE DATABASE IF NOT EXISTS lunch_selector_db …`와 `CREATE TABLE IF NOT EXISTS lunch_selector_db.notice …`). 여러 번 실행해도 되는 문장만 쓴다. 파일 맨 위에 주석으로 다음을 적는다: 사용자가 MariaDB에서 직접 실행한다는 것, 계정·권한 문장은 비밀번호가 들어가므로 이 파일에 없고 `docs/SETUP.md`에 있다는 것. **`CREATE USER`와 `GRANT`는 이 파일에 넣지 않는다.**

#### 2. `server/notices.js` (새 파일, DOM·DB 없는 순수 모듈)
DB 행을 시트와 같은 표(`string[][]`)로 바꿔 `js/notice.js`의 `parseNotices`에 그대로 넘긴다. ID 형식, 날짜, 제목·내용 필수, HTTPS 링크, 버튼 기본 글씨가 시트 경로와 같은 코드에서 나오게 하기 위해서다.

```js
import { parseNotices } from '../js/notice.js';

export const NOTICE_DB_NAME = /^[A-Za-z0-9_]{1,64}$/;
export const NOTICE_HEADER = Object.freeze(['ID', '사용', '시작일', '종료일', '제목', '내용', '버튼', '링크']);

export function noticeQuery(database) { /* string */ }
export function dbRowsToNoticeTable(rows) { /* string[][] */ }
export function dbRowsToNotices(rows) { return parseNotices(dbRowsToNoticeTable(rows)); }
export function publicNotices(notices, today) { /* 내보낼 공지 */ }
```

- import 경로는 `'../js/notice.js'`로 `?v=`를 붙이지 않는다(`server/stores.js`가 `'../js/stores.js'`를 부르는 것과 같다). `js/notice.js`는 다른 모듈을 import하지 않으므로 Node에서 그대로 불러올 수 있다.
- `noticeQuery(database)`
  - `typeof database !== 'string'`이거나 `NOTICE_DB_NAME`에 맞지 않으면 `Error('공지 DB 이름 형식 오류')`를 던진다.
  - 돌려주는 문장(한 줄, 값 자리표시자는 없다):
    ``SELECT id, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date, DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date, title, content, button, link FROM `<database>`.notice WHERE enabled = 1 ORDER BY seq``
  - DB 이름은 위 검사를 통과한 값만 백틱으로 감싸 넣는다. 날짜를 문자열로 받는 이유는 드라이버가 `DATE`를 날짜 객체로 바꾸면 시간대 때문에 하루가 밀릴 수 있어서다.
- `dbRowsToNoticeTable(rows)`
  - `rows`가 배열이 아니면 `Error('공지 행 형식 오류')`를 던진다.
  - 첫 줄은 `[...NOTICE_HEADER]`(새 배열). 이어서 행마다 `[id, 'TRUE', start_date, end_date, title, content, button, link]` 순서의 문자열 배열. 둘째 칸(`사용`)은 항상 `'TRUE'`다(쿼리가 켜진 공지만 읽는다). 나머지 칸은 `row[칸] == null ? '' : String(row[칸])`.
  - 입력 배열과 행 객체를 고치지 않는다.
- `publicNotices(notices, today)`
  - `notices`는 `parseNotices`의 결과, `today`는 `YYYY-MM-DD` 문자열이다.
  - `start <= today && (!end || today <= end)`인 공지만 남긴다(`js/notice.js`의 `activeNotices`와 같은 날짜 조건). 순서는 입력 순서 그대로다.
  - 공지마다 **일곱 칸만 담은 새 객체**를 돌려준다: `{ id, start, end, title, content, button, link }`. `enabled`와 `row`는 내보내지 않는다.
  - 숨김과 최대 3개 제한은 여기서 하지 않는다(사이트가 한다).

#### 3. `server/notice-db.js` (새 파일, 공지 쪽에서 `mysql2`를 쓰는 유일한 파일)
**테스트는 이 파일을 import하지 않는다.** `server/index.js`만 이 파일을 불러온다. `server/store-db.js`와 같은 모양으로 쓴다.

```js
import mysql from 'mysql2/promise';
import { noticeQuery } from './notices.js';

/** @returns {() => Promise<object[]>} */
export function createNoticeReader(db, { timeout = 3000 } = {}) { … }
```

- 풀 옵션은 `server/store-db.js`와 같되 **`database`를 넣지 않는다**(쿼리가 DB 이름을 붙여 부른다. 가게를 읽는 DB가 나중에 바뀌어도 공지 쪽이 영향을 받지 않게 한다): `host`, `port`, `user`, `password`, `connectionLimit: 2`, `maxIdle: 2`, `waitForConnections: true`, `queueLimit: 0`, `connectTimeout: timeout`, `charset: 'utf8mb4'`.
- 쿼리 문장은 `createNoticeReader`가 불릴 때 `noticeQuery(db.noticeDatabase)`로 한 번 만든다(이름이 틀리면 여기서 던진다).
- 돌려주는 함수 `readNoticeRows()`는 `pool.query({ sql, timeout })`의 행 배열을 돌려준다. 조회 전체를 `timeout`(3초) 마감과 `Promise.race`로 묶고, 마감이 먼저 오면 `Object.assign(new Error('공지 DB 응답 시간 초과'), { code: 'NOTICE_DB_TIMEOUT' })`로 실패한다. 타이머는 `finally`에서 지운다.
- 가게용 풀(`server/store-db.js`)을 고치거나 같이 쓰지 않는다. 풀이 둘이 된다(각각 연결 2개까지).

#### 4. `server/app.js`
- import 추가: `import { dbRowsToNotices, publicNotices } from './notices.js';`. **`mysql2`나 `./notice-db.js`를 import하지 않는다.**
- 모듈 상수: `const NOTICE_TTL = 5 * 60 * 1000;`
- `storeErrorLabel`을 두 곳에서 쓸 수 있게 바꾼다. 이름을 `dbErrorLabel(error, fallback)`로 바꾸고, 형식에 맞는 `error.code`가 없을 때 `fallback`을 돌려준다. 가게 쪽 호출은 `dbErrorLabel(error, 'store-read-failed')`로 바꾼다(동작은 지금과 같다).
- `createApp`의 인자에 의존성 `readNoticeRows`(선택, 기본값 없음)를 더한다. 모양은 `() => Promise<object[]>`이다. 함수가 아니면 `/notices`는 꺼진 것이다(`getNotices = null`).
- `readNoticeRows`가 함수일 때만 아래를 만든다.
  - 상태: `const noticeHealth = { count: null, loadedAt: null, error: null };`
  - `getNotices = createCache(async () => { … }, { ttl: NOTICE_TTL, now, isCurrent: (receivedAt, time) => seoulDate(receivedAt) === seoulDate(time) });` 로더는
    1. `const notices = publicNotices(dbRowsToNotices(await readNoticeRows()), seoulDate(now()));`
    2. 성공하면 `Object.assign(noticeHealth, { count: notices.length, loadedAt: new Date(now()).toISOString(), error: null })` 후 `notices`를 돌려준다.
    3. 실패하면 `noticeHealth.error = dbErrorLabel(error, 'notice-read-failed')`로 바꾸고(`count`·`loadedAt`은 이전 값을 그대로 둔다) 로그 한 줄을 남긴 뒤 같은 오류를 다시 던진다.
  - 로그 한 줄: `` `[notices] 읽기 실패: ${label} ${message}` ``. `message`는 가게 쪽(`server/app.js`의 `[stores]` 로그)과 **같은 순서**로 만든다: ① 원문에서 `config.db?.password`(빈 글자가 아닌 문자열일 때)를 모두 `***`로 바꾼다. ② 제어문자를 공백으로 바꾼다. ③ 앞 200자로 자른다. 호출은 `try { logger.error?.(line); } catch { }`로 감싼다. 가게 쪽과 겹치는 부분을 작은 함수로 묶어도 되고 그대로 두 번 써도 된다. 묶는다면 가게 쪽 로그의 글자가 한 글자도 바뀌지 않아야 한다(기존 테스트가 검사한다).
  - 캐시 키는 고정값 하나(`'all'`)다. `isCurrent` 때문에 한국 날짜가 바뀌면 읽어 둔 목록을 쓰지 않고 다시 읽는다(오늘 기준으로 거른 목록이기 때문이다). `seoulDate`는 이미 `./reco.js`에서 import하고 있다.
  - `createCache`의 동작은 037 지시서의 설명과 같다: 5분 미만이면 읽어 둔 값, 5분~6시간이면 읽어 둔 값을 바로 주고 뒤에서 다시 읽기, 다시 읽기가 실패하면 5분 동안 DB를 부르지 않음, 읽어 둔 값이 없으면 그 요청이 기다리고 실패하면 503.
- 핸들러: `/notices` 분기를 **`/stores` 분기 뒤, `if (url.pathname !== '/recommend') …` 바로 앞**에 넣는다. 메서드 검사, CORS 머리글, `Content-Type`, `Cache-Control: no-store`는 위에서 이미 처리된다.

  ```js
  if (url.pathname === '/notices') {
    if (!getNotices) return send(response, 404, failure('not-found'));
    let entry;
    try {
      entry = await getNotices('all');
    } catch {
      return send(response, 503, failure('notices-unavailable'));
    }
    return send(response, 200, {
      ok: true, notices: entry.value, updatedAt: new Date(entry.receivedAt).toISOString(),
    });
  }
  ```

  - 공지가 없으면 `notices: []`와 200이다. 빈 목록을 실패로 바꾸지 않는다.
  - 쿼리 문자열은 보지 않는다(`/notices?x=1`도 같은 응답).
- `/health`: 기존 필드는 이름·값·순서를 그대로 두고, **`getNotices`가 있을 때만** `stores` 다음, `recommend` 앞에 `notices` 키를 더한다: `...(getNotices ? { notices: { ...noticeHealth } } : {})`. `readNoticeRows`가 없을 때 키를 넣지 않는 이유는 기존 테스트가 `/health` 본문 전체를 `deepEqual`로 검사하기 때문이다.
- 오류의 자세한 내용은 응답에 넣지 않는다. `/notices`의 실패 응답은 `not-found`와 `notices-unavailable`뿐이다.

#### 5. `server/index.js`
- `import { NOTICE_DB_NAME } from './notices.js';`(순수 모듈이라 정적 import로 둔다).
- `validDb`에 조건을 더한다: `db.noticeDatabase`는 없어도 되고, 있으면 `NOTICE_DB_NAME`에 맞는 문자열이어야 한다. 틀리면 지금처럼 `추천 서버 설정 형식 오류`로 끝난다. **"없음"은 `undefined`(키가 없는 것)뿐이다.** `null`, 숫자, 빈 글자는 형식 오류다.
- `config.db !== undefined && config.db.noticeDatabase !== undefined`일 때만 `./notice-db.js`를 **동적 import**해 `readNoticeRows = createNoticeReader(config.db)`를 만들고 `createApp`에 넘긴다. `noticeDatabase`가 없으면 `readNoticeRows`를 넘기지 않는다.
- 서버가 뜰 때 DB에 연결하거나 조회하지 않는다. 기동 로그에 `db`의 값을 찍지 않는다.

#### 6. `server/config.example.json`
`db` 항목의 `database` 다음 줄에 `"noticeDatabase": "lunch_selector_db"`를 더한다. `admin` 항목은 넣지 않는다(040).

#### 7. 사이트
##### 7-1. `js/config.js`
`STORES_URL` 다음 줄에 더한다.

```js
// 공지를 받을 서버의 HTTPS 주소(끝 슬래시 없이). 비워두면 시트만 읽는다.
export const NOTICES_URL = 'https://colossuskim.duckdns.org:29187';
```

##### 7-2. `js/notice-server.js` (새 파일, DOM 없는 순수 모듈)
`js/store-server.js`와 같은 성격이다. `import { parseNotices } from './notice.js?v=<지금 값>';`(값은 `npm run bump`가 맞춘다). 아래의 `Notice`는 `parseNotices`가 돌려주는 객체 하나를 가리키는 이름이다. 타입 주석이 필요하면 이 파일 안에 `@typedef`로 둔다. `js/notice.js`에는 더하지 않는다.

- `export function buildNoticesUrl(base)` → `` `${base}/notices` ``
- `export function parseNoticesResponse(json)` → `Notice[] | null`
  - `json?.ok !== true`이거나 `json.notices`가 배열이 아니면 `null`.
  - 공지 하나라도 아래에 맞지 않으면 전체를 `null`로 본다.
    - 객체다(`null`·배열이 아니다).
    - `id`, `start`, `title`, `content`: 문자열.
    - `end`, `button`, `link`: 문자열이거나 `null`·`undefined`(이때는 빈 글자로 본다). 그 밖의 형(숫자 등)이면 틀린 것이다.
  - 모양이 맞으면 받은 공지를 **시트와 같은 표로 바꿔 `parseNotices`에 넣은 결과**를 돌려준다. 머리글은 `['ID', '사용', '시작일', '종료일', '제목', '내용', '버튼', '링크']`, 행은 받은 순서대로 `[id, 'TRUE', start, end, title, content, button, link]`다. 이렇게 하면 ID 형식·날짜·HTTPS 링크 검사와 버튼 기본 글씨가 시트 경로와 같은 코드를 거치고, `row`(정렬에 쓰는 순번)가 받은 순서로 매겨진다. 검사에 걸린 공지는 시트에서처럼 조용히 빠진다(전체를 `null`로 만들지 않는다).
  - 빈 `notices`면 `[]`를 돌려준다. `updatedAt`은 검사하지 않는다.
- `export async function fetchServerNotices(url, fetchFn = fetch, { timeout = 3000 } = {})` → `{ ok: true, notices: Notice[] } | { ok: false, reason: string }`. **절대 throw하지 않는다.**
  - `fetchServerStores`와 같은 구조다(`AbortController`와 마감을 `Promise.race`로 묶고, 마감은 본문 읽기까지 덮는다).
  - 마감 → `'timeout'`(그리고 `controller.abort()`), `fetchFn`이 throw → `'network'`, 상태가 200이 아님 → `` `http-${status}` ``, `response.json()`이 throw하거나 `parseNoticesResponse`가 `null` → `'shape'`.
  - **공지가 0개여도 `{ ok: true, notices: [] }`다.** 가게 목록의 `'empty'` 사유는 여기에 없다.
- `export async function loadNoticesWithFallback({ serverUrl, readSheet, fetchFn = fetch, warn = console.warn, serverTimeout = 3000 })` → `Promise<Notice[]>`
  1. `serverUrl`이 비어 있지 않으면 `fetchServerNotices(buildNoticesUrl(serverUrl), fetchFn, { timeout: serverTimeout })`를 부른다. `ok`면 `result.notices`를 돌려준다(**빈 배열이어도 돌려주고, `readSheet`를 부르지 않는다**). 아니면 `` warn(`공지 서버를 쓰지 못해 시트를 읽습니다: ${result.reason}`) ``를 한 번 부른다.
  2. `readSheet`가 함수가 아니면 `[]`를 돌려준다.
  3. `return parseNotices(await readSheet());`. `readSheet`가 실패하면 그 오류가 그대로 던져진다.
  - `readSheet`는 시트의 표(`string[][]`)를 돌려주는 함수다. 이 모듈이 `js/data.js`를 import하지 않게 하려고 밖에서 넘겨받는다.

##### 7-3. `js/app.js`
- `./config.js` import 목록에 `NOTICES_URL`을 더한다.
- `import { loadNoticesWithFallback } from './notice-server.js?v=<지금 값>';`을 더한다.
- `./notice.js` import에서 `parseNotices`를 뺀다(`loadNotices`에서만 쓰였다. 빼기 전에 `grep -n "parseNotices" js/app.js`로 다시 확인한다).
- `let noticesLoading = Boolean(noticeUrl);`를 `let noticesLoading = Boolean(NOTICES_URL || noticeUrl);`로 바꾼다.
- `loadNotices`를 다음 흐름으로 바꾼다. `catch`의 경고 문구, `finally`의 `noticesLoading = false; flushDialogs();`는 그대로 둔다.

  ```js
  async function loadNotices() {
    if (!NOTICES_URL && !noticeUrl) return;
    try {
      const list = await loadNoticesWithFallback({
        serverUrl: NOTICES_URL,
        readSheet: noticeUrl ? () => fetchCsvRows(noticeUrl, fetch, { timeout: 4000 }) : undefined,
      });
      const date = todayInSeoul();
      notices = activeNotices(list, date, readNoticePreferences(date));
      if (notices.length) ratingsAfterNotices = true;
    } catch (error) { … 지금 그대로 … } finally { … 지금 그대로 … }
  }
  ```

- 그 밖의 공지 코드(`flushDialogs`, `readNoticePreferences`, 숨김 저장, `noticeUrl` 계산)는 바꾸지 않는다.
- 바뀐 흐름: 서버(최대 3초) → 실패 시 콘솔 경고 한 줄 + 시트(4초 제한) → 시트도 실패하면 지금처럼 `공지를 불러오지 못했어요` 경고만 남고 공지 없이 넘어간다. 서버가 빈 목록을 주면 시트를 읽지 않는다.

##### 7-4. 버전
사이트 코드를 고친 뒤 `npm run bump`를 실행하고 생성된 변경(`index.html`과 `js/*.js`의 `?v=`)을 그대로 둔다. 새 파일 `js/notice-server.js`의 import 줄과, 그것을 import하는 `js/app.js`의 줄에 같은 `?v=`가 붙었는지 확인한다. `server/`의 import는 bump 대상이 아니므로 바뀌지 않아야 한다.

#### 8. 문서
##### 8-1. `docs/SETUP.md`
"가게 목록 DB 연결" 절 바로 뒤, "공지 팝업" 절 앞에 `## 공지 DB 연결` 절을 새로 둔다. 기존 SETUP의 문어체를 따르고 다음을 담는다.
- 하는 일: 추천 서버가 `lunch_selector_db.notice`에서 켜진 공지를 읽어, 오늘(한국 날짜) 게시 기간 안의 것만 `GET /notices`로 내어 준다. 사이트는 이 경로를 먼저 부르고, 3초 안에 답이 없거나 요청이 실패하면 시트의 공지관리 탭 CSV를 읽는다. **서버가 빈 목록을 주면 공지가 없는 것이고 시트를 읽지 않는다.**
- DB와 테이블: 사용자가 MariaDB에서 `server/sql/001-notice-tables.sql`을 직접 실행한다.
- 조회 권한(사용자가 직접 실행. 계정은 가게 목록과 같은 것을 쓴다):

  ```sql
  GRANT SELECT ON lunch_selector_db.notice TO 'lunch-selector-api'@'127.0.0.1';
  ```

- 설정: `server/config.json`의 `db`에 `"noticeDatabase": "lunch_selector_db"`를 더한다. 영문·숫자·밑줄 1~64자여야 하고 틀리면 서버가 `추천 서버 설정 형식 오류`로 시작하지 않는다. 이 값이 없으면 `/notices`는 404이고 사이트는 시트만 읽는다.
- 공지 넣기: 관리 페이지(다음 작업)가 생기기 전에는 SQL로 넣는다. 견본 `INSERT` 한 개를 적는다(칸: `id`, `enabled`, `start_date`, `end_date`, `title`, `content`, `button`, `link`. 내용의 줄바꿈은 문자열 안에 그대로 넣는다). 칸의 뜻과 문법은 "공지 팝업" 절과 `NOTICE-GUIDE.md`를 가리킨다.
- 확인: `curl http://localhost:8787/health`의 `notices`(`count`, `loadedAt`, `error`)와 `curl http://localhost:8787/notices`. 공지가 없으면 `{"ok":true,"notices":[],…}`이 정상이다. `error`에는 `ECONNREFUSED`, `ER_ACCESS_DENIED_ERROR`, `ER_TABLEACCESS_DENIED_ERROR`, `NOTICE_DB_TIMEOUT` 같은 오류 코드만 나오고 자세한 내용은 `docker logs lunch-recommend`의 `[notices]` 줄에 있다.
- 캐시: 5분 동안 읽어 둔 목록을 쓴다. DB를 고치면 길어야 5분 뒤에 사이트에 보인다. 한국 날짜가 바뀌면 다시 읽는다. 다시 읽기에 실패하면 읽어 둔 목록을 6시간까지(같은 날짜 안에서) 내보내고 5분 뒤에 다시 시도한다.
- 밖에 나가는 것: 켜져 있고 오늘 게시 기간 안인 공지만 나간다. 꺼 둔 공지와 시작일이 오지 않은 공지는 나가지 않는다.
- 비상 창구: 서버가 멈추거나 DB가 답하지 않으면 사이트는 시트의 공지를 읽는다. 평소에는 시트의 공지를 전부 꺼 둔다. 서버가 죽었을 때 알릴 것이 있으면 시트에 공지를 쓰고 켠다. 서버가 돌아오면 사이트는 다시 DB의 공지를 보여 주므로 시트의 공지는 꺼 둔다.
- 사이트 주소 설정: `js/config.js`의 `NOTICES_URL`. 비우면 시트만 읽는다. 바꾼 뒤 `npm run bump`.
- 배포 순서: SQL 실행·권한 → 서버 설정과 재배포 → 확인 → 사이트.

"공지 팝업" 절은 첫 문단만 고친다: 공지는 서버(DB)에서 먼저 읽고 시트의 공지관리 탭은 서버가 답하지 않을 때 쓰는 비상 창구라는 것, DB 연결은 "공지 DB 연결" 절을 보라는 것을 적는다. 열 설명 표와 마지막 문단의 규칙(최대 3개, 숨김은 ID에 연결 등)은 시트와 DB에 똑같이 해당하므로 그대로 둔다. 마지막 문단의 "시작일이 같으면 시트 아래쪽 행이 우선이다"에 "DB에서는 나중에 만든 공지가 우선이다"를 덧붙인다.

##### 8-2. `README.md` — 사실과 달라지는 문장만 최소로 고친다
고칠 후보는 아래뿐이다. 이 밖의 절(기능 표의 공지 설명, 고민했던 것들의 과거 이야기, mermaid 그림, 배지, `tests/ … 178개` 줄)은 건드리지 않는다. 그 부분은 관리 페이지가 생기는 040에서 한꺼번에 고친다. 문체는 README의 해요체를 따른다.
- 101행: "평점·공지는 구글 시트가"에서 공지를 빼고, 공지도 추천 서버가 MariaDB에서 읽어 내어 주며 서버가 답하지 않으면 시트를 읽는다는 내용을 한 문장으로 더한다.
- 구조: `js/` 아래에 `notice-server.js` 줄(예: `# 공지 서버 응답 검사 · 서버 → 시트 순서`)을 더한다. `server/` 아래에 `notices.js`(DB 행 → 공지 표 변환 · 게시 기간), `notice-db.js`(MariaDB 공지 조회 · 3초 제한), `sql/`(테이블을 만드는 SQL) 줄을 더하고, `app.js` 줄에 `/notices`를 더한다.

`docs/NOTICE-GUIDE.md`는 이번에 고치지 않는다(040에서 고친다).

### 완료 조건 (DoD)
- 위 1~8이 구현되어 있다.
- **기존 295개 테스트는 고치지 않고 통과한다.** 고쳐야 하는 곳이 있으면 멈추고 이유를 보고에 적는다.
- 새 테스트(Node 내장 `node:test`, DOM 없음, 실제 DB·네트워크 없음):
  - `tests/server-notices.test.js` — 순수 함수
    - `noticeQuery`: `'lunch_selector_db'`를 넣으면 위 문장 그대로(백틱, `enabled = 1`, `ORDER BY seq`, 두 `DATE_FORMAT`)다. `'lunch-db'`, `'a b'`, ``'a`b'``, `'a;b'`, `''`, 65자, `undefined`, 숫자는 throw.
    - `dbRowsToNoticeTable`: 첫 줄이 `ID, 사용, 시작일, 종료일, 제목, 내용, 버튼, 링크` 순서, 둘째 칸이 항상 `'TRUE'`, `null`·`undefined`는 빈 글자, 빈 배열이면 머리글 한 줄만, 배열이 아니면 throw, 입력을 고치지 않음.
    - `dbRowsToNotices`: 같은 내용을 CSV 표로 만든 `parseNotices` 결과와 `deepEqual`이다(줄바꿈이 든 내용, 링크만 있고 버튼이 빈 공지 → `'자세히 보기'`, 종료일 `null`, `http://` 링크는 빈 링크). ID 형식이 틀린 행, 날짜가 틀린 행(`'2026-02-30'`), 종료일이 시작일보다 앞선 행, 제목이 빈 행은 빠진다.
    - `publicNotices`: 오늘이 시작일 전·시작일 당일·기간 중·종료일 당일·종료일 다음 날인 경우, 종료일이 없는 경우. 결과 객체의 키가 정확히 `id, start, end, title, content, button, link` 일곱 개다. 입력 순서 유지, 입력을 고치지 않음.
  - `tests/server-notices-app.test.js` — `createApp`에 가짜 `readNoticeRows`·`now`·`logger`를 넘긴다(`tests/server-stores-app.test.js`의 가짜 요청·응답 방식. 설정은 `allowedOrigins: ['https://colossuscms.github.io']`, `db: { password: 'secret-pw' }`).
    - 정상: `/notices` 200, 본문이 `{ ok: true, notices: [...일곱 칸...], updatedAt: <가짜 now의 ISO> }`. 허용 출처면 CORS 머리글, `Cache-Control: no-store`.
    - **빈 목록: 행이 0개여도 200과 `notices: []`.** 켜진 공지가 모두 기간 밖이어도 200과 `[]`.
    - 날짜: 가짜 `now`가 한국 시각으로 시작일 전날 23:59이면 그 공지가 없고, 자정을 넘기면 있다(UTC가 아니라 한국 날짜로 거른다는 것을 확인한다).
    - 설정 없음: `readNoticeRows`를 넘기지 않으면 `/notices`가 404 `not-found`이고 `/health`에 `notices` 키가 없다. `POST /notices`는 405.
    - DB 실패(읽어 둔 값 없음): 503 `notices-unavailable`. 응답 본문에 `secret-pw`가 없다. 5분 안의 다음 요청도 503이고 `readNoticeRows`가 다시 불리지 않는다. 5분 뒤에는 다시 불린다.
    - 캐시: 5분 안의 두 번째 요청은 `readNoticeRows`를 부르지 않는다. 동시에 온 두 요청은 한 번만 부른다. 5분 뒤 DB 내용이 바뀌면 그 요청은 옛 목록, 다시 읽기가 끝난 다음 요청(`await setImmediate()` 뒤)은 새 목록과 새 `updatedAt`이다.
    - 날짜가 바뀌면 버림: 성공 뒤 가짜 `now`를 한국 날짜가 바뀌는 시각으로 넘기면(5분이 지나지 않았어도) 옛 목록을 주지 않고 `readNoticeRows`를 다시 부른다. 그때 DB가 실패하면 503이다(어제 거른 목록을 내보내지 않는다).
    - 오래된 값: 같은 날짜 안에서 성공 뒤 5분이 지나고 DB가 실패하면 200과 옛 목록이 나온다. 그 200을 받은 뒤 `await setImmediate()`를 하고 나서 `/health`를 보면 `notices.error`가 그 오류 코드이고 `count`·`loadedAt`은 이전 값이다(다시 읽기가 뒤에서 돌기 때문에 오류는 다음 틱에 기록된다).
    - `/health`: 첫 조회 전 `notices`가 `{ count: null, loadedAt: null, error: null }`. 성공 뒤 `count`(내보낸 공지 수)와 `loadedAt`. 오류 코드가 없는 오류는 `'notice-read-failed'`. `code`가 형식에 맞지 않는 오류(`'secret-pw'`, 소문자, 41자, 숫자)도 `'notice-read-failed'`. `message`와 `code` 양쪽에 `secret-pw`가 든 오류 뒤에도 `JSON.stringify(/health 본문)`에 `secret-pw`가 없다. `readStoreRows`도 함께 넘겼을 때 키 순서가 `ok, stores, notices`다.
    - 로그: 실패 시 `logger.error`가 `[notices] 읽기 실패:`로 시작하는 한 줄로 불리고 `secret-pw`가 `***`로 바뀌어 있다. `logger`에 `error`가 없어도 요청이 503으로 끝난다.
    - 가게 쪽 회귀: `readStoreRows`만 넘긴 앱에서 오류 코드가 없는 가게 오류의 `/health` 값이 여전히 `'store-read-failed'`다(기존 테스트가 이미 보면 따로 쓰지 않아도 된다. 어느 테스트가 보는지 보고에 적는다).
  - `tests/notice-server.test.js` — 사이트 응답 검사와 시트 되돌아가기
    - `parseNoticesResponse`: 정상 응답이 `parseNotices`와 같은 모양(`id, enabled: true, start, end, title, content, row, link, button`)으로 나오고 `row`가 받은 순서대로 커진다. `end`·`button`·`link`가 없거나 `null`이면 빈 글자. 링크만 있으면 버튼이 `'자세히 보기'`. `http://` 링크는 빈 링크와 빈 버튼. ID 형식이나 날짜가 틀린 공지는 그 공지만 빠진다. 빈 `notices`는 `[]`. `null`, `ok: false`, `notices` 없음·배열 아님, 공지가 `null`·배열, `id`·`start`·`title`·`content`가 문자열이 아님, `end`·`button`·`link`가 숫자이면 각각 `null`.
    - `buildNoticesUrl('https://x')` → `https://x/notices`.
    - `fetchServerNotices`: 200 정상 → `ok: true`, **200이고 빈 목록 → `{ ok: true, notices: [] }`**, 503 → `http-503`, 잘못된 JSON → `shape`, 모양 틀림 → `shape`, `fetchFn` throw(동기·비동기) → `network`, 응답 없음(`timeout: 10`) → `timeout`이고 `signal.aborted`, 본문 대기 중 마감 → `timeout`. 어떤 경우에도 reject하지 않는다.
    - `loadNoticesWithFallback`(가짜 `fetchFn`, 가짜 `readSheet`, 가짜 `warn`):
      - `serverUrl: ''` → 서버를 부르지 않고 `readSheet`의 표를 `parseNotices`한 결과, `warn` 0회.
      - 서버 정상 → 서버 공지를 돌려주고 `readSheet`를 부르지 않음, `warn` 0회.
      - **서버가 빈 목록 → `[]`를 돌려주고 `readSheet`를 부르지 않음, `warn` 0회.** `readSheet`에 켜진 공지가 있어도 마찬가지다.
      - 연결 실패, 시간 초과(`serverTimeout: 10`), 200이 아님, 모양이 다름 → 각각 `readSheet`의 공지를 돌려주고 `warn`이 1회, 메시지에 사유(`network`, `timeout`, `http-503`, `shape`)가 들어 있다.
      - 서버 실패이고 `readSheet`가 없음 → `[]`, `warn` 1회.
      - 서버도 `readSheet`도 실패 → reject.
      - `serverUrl: ''`이고 `readSheet`도 없음 → `[]`.
- 셀프리뷰에서 순서대로 실행하고 결과를 보고에 적는다.
  1. `npm run bump`
  2. `npm test` — 295 + 새 테스트 모두 통과, 실패·건너뜀 0개.
  3. `git diff --check`
  4. `git status --short` — 이번 변경과 착수 전 항목만 있는지, 루트에 `node_modules`·잠금 파일이 생기지 않았는지.
  5. 건드리면 안 되는 파일 확인. 둘로 나눠 실행한다.
     - (a) `git diff --exit-code -- package.json server/package.json server/package-lock.json server/cache.js server/stores.js server/store-db.js server/reco.js js/notice.js css/style.css` — 출력 없이 종료 코드 0이어야 한다(`js/notice.js`는 import가 없어 bump에도 바뀌지 않는다).
     - (b) `git diff -U0 -- js/notice-markup.js js/dialogs.js js/store-server.js js/data.js | grep '^[-+][^-+]' | grep -v '?v='` — 출력이 없어야 한다. 이 네 파일은 bump가 `?v=` 줄만 바꾼다(`js/store-server.js`는 JSDoc 안의 `import('./stores.js?v=…')`가 바뀐다).
  6. `grep -rn "mysql2\|notice-db\|store-db" server/app.js server/notices.js server/stores.js tests js` — 결과가 없어야 한다. 새 테스트의 코드·테스트 이름·주석에도 이 세 문자열을 쓰지 않는다(쓰면 이 검사에 스스로 걸린다).
  7. 루트 `npm test`가 `server/node_modules` 없이도 도는지: `server/node_modules`가 있으면 잠시 다른 이름으로 옮기고 `npm test`를 돌린 뒤 되돌린다. 없으면 없다고 적는다.
- 임시 설정 기동 확인: 임시 폴더에 설정 파일을 만들고 `node server/index.js --config <임시 파일>`로 띄운다(`server/node_modules`가 없으면 먼저 `npm ci --prefix server`). 임시 설정은 `port`(비어 있는 높은 포트), `allowedOrigins: []`와 아래 `db`만 둔다(`recoApi`는 넣지 않는다). `db`를 넣는 경우에는 `server/index.js`의 `validDb`를 통과하도록 다음 모양을 쓴다: `{ "host": "127.0.0.1", "port": <닫힌 포트>, "database": "ai_selector_db", "user": "probe", "password": "temp-secret-pw" }`(3번은 여기에 `"noticeDatabase": "lunch_selector_db"`를 더한다). `db`가 있으면 가게 읽기도 함께 켜지므로 `/stores?mode=lunch`도 503이고 `/health`의 `stores` 쪽에도 `ECONNREFUSED`가 나온다. 정상이다. 각 결과를 표로 보고에 적는다.
  1. `db` 없음 → 서버가 뜨고 `/notices`가 404 `not-found`, `/health`에 `notices` 키 없음.
  2. `db`가 있고 `noticeDatabase` 없음 → `/notices`가 404, `/health`에 `notices` 키 없음(`stores` 키는 있음).
  3. `db`가 **닫힌 로컬 포트**(`3306`은 쓰지 않는다. 먼저 닫혀 있는지 확인한다)를 가리키고 `noticeDatabase: "lunch_selector_db"` → 서버가 뜨고(기동 로그에 DB 오류가 없음), `/notices`가 3초 이내에 503 `notices-unavailable`, 이어서 `/health`의 `notices.error`가 오류 코드(예: `ECONNREFUSED`), 서버 출력의 `[notices]` 줄에 비밀번호 값이 없음. 걸린 시간을 적는다.
  4. `noticeDatabase` 형식 오류(`"lunch-db"`, `"a;b"`, `""`, 숫자, `null` 중 최소 두 가지) → `추천 서버 설정 형식 오류`로 종료(종료 코드 1).
- Docker가 있으면 `docker build -f server/Dockerfile .` 결과를 적는다(`server/Dockerfile`은 이번에 고치지 않는다. `server/*.js`를 복사하므로 새 파일 둘이 이미지에 들어가는지 `docker run --rm <이미지> ls server`로 확인한다. `server/sql/`은 이미지에 들어가지 않아도 된다). 컨테이너를 실제 DB에 붙여 띄우지 않는다. Docker를 쓸 수 없으면 "확인하지 못함"이라고 적는다.
- 이 파일 아래에 "## 완료 보고 (Codex)"를 쓰고 `docs/agents/worklog.md`에 한 줄을 더한다. 보고에는 변경 파일 목록, 위 명령과 결과, 명세와 달라진 점·판단한 점(없으면 "없음"), 미해결·확인 필요를 적는다.

### 주의
- 실제 DB 연결, 컨테이너 기동, 실사이트 동작은 사용자가 확인한다. 브라우저로 띄워 보지 못했으면 "됐다"고 쓰지 말고 확인하지 못했다고 적는다. 띄워 볼 때 포트는 5173 고정(`npx serve -l 5173 .`)이고 별점·의견 전송은 누르지 않는다. 로컬에서는 `NOTICES_URL`의 서버가 실제 운영 서버이므로, 띄워 보면 사이트가 운영 추천 서버의 `/notices`를 부른다(이 사이클 배포 전이면 404 → 시트로 되돌아감). 운영 서버를 부르는 것이 싫으면 띄워 보지 않는다.
- `createCache`가 실패를 5분간 기억하므로, 테스트에서 "다시 불리는지"를 볼 때는 가짜 `now`를 5분 이상 넘긴다. 오래된 값을 내보내는 요청은 다시 읽기를 기다리지 않으므로 뒤의 결과를 보려면 `await setImmediate()`(`node:timers/promises`)로 한 번 넘긴다.
- `createCache`는 `isCurrent`가 거짓이면 읽어 둔 값을 쓰지 않는다. 다만 직전 실패를 기억하는 5분 동안에는 다시 읽지 않고 저장된 오류로 실패한다. "날짜가 바뀌면 버림" 테스트를 쓸 때 앞선 실패가 없는 상태에서 시작한다.
- 가짜 `now`로 한국 날짜 경계를 만들 때: 한국 시각 자정은 UTC 15:00이다(예: `2026-12-15T15:00:00.000Z`가 한국 2026-12-16 00:00).
- `/health`와 `/notices`는 공개 경로다. 비밀번호, 접속 문자열, 계정 이름, 호스트, DB 이름을 응답에 넣지 않는다.
- `parseNotices`는 칸의 앞뒤 공백을 지운다(내용의 앞뒤 빈 줄 포함). 시트 경로와 같은 동작이므로 따로 처리하지 않는다.
- 사이트·문서 문구는 존댓말(해요체) 또는 기존 SETUP의 문어체를 따른다. 콘솔 경고는 기존 경고처럼 평서문(`…읽습니다`)이다.

## 완료 보고 (Codex)

사이트는 서버의 공지를 먼저 읽는다. 200과 빈 목록을 받으면 공지 없이 계속하고, 조회 실패나 잘못된 응답일 때만 비상 시트를 읽는다. 서버는 사용 중이고 한국 날짜 기준 게시 기간에 해당하는 공지만 공개한다.

### 변경 파일

- `server/sql/001-notice-tables.sql`에 4.1절의 DDL을 담았다. `server/notices.js`는 조회문 생성과 공지 변환·기간 검사를, `server/notice-db.js`는 공지 전용 조회 풀과 3초 마감을 담당한다.
- `server/app.js`에 /notices와 /health의 notices 상태를 추가했다. 캐시는 5분이며 한국 날짜가 바뀌면 전날 목록을 사용할 수 없다. `server/index.js`와 `server/config.example.json`에 선택 설정 db.noticeDatabase를 연결했다.
- `js/app.js`, `js/config.js`, `js/notice-server.js`에 서버 우선 조회를 연결했다. bump가 추가로 `index.html`, `js/{animation,data,dialogs,notice-markup,reveal,select,store-server}.js`의 참조 해시를 갱신했다.
- `tests/{server-notices,server-notices-app,notice-server}.test.js`를 추가했다. `README.md`, `docs/SETUP.md`, `docs/agents/worklog.md`와 이 지시서에 사용법·결과를 기록했다.

### 셀프리뷰

| 명령 또는 검사 | 결과 |
|---|---|
| 착수 전 `npm test` | 기존 295개 통과. |
| `npm run bump` | 해시 1f4b81b71c36, 11개 파일 갱신. 재실행 시 0개 변경. |
| `npm test` | 기존 295개와 새 테스트 47개, 총 342개 통과. 실패·취소·건너뜀 0개. |
| `git diff --check`, `git status --short` | 공백 오류 없음. 기존 작업과 이번 변경만 확인했고 루트 node_modules·잠금 파일 없음. |
| DoD 5(a)의 `git diff --exit-code`, 기존 테스트 대상 `git diff --exit-code -- tests` | 모두 출력 없이 종료 코드 0. |
| DoD 5(b)의 네 파일 diff에서 ?v= 줄 제외 | 출력 없음. |
| DoD 6의 mysql2·notice-db·store-db 참조 검색 | 일치 0건. |
| 서버 node_modules를 임시 경로로 옮긴 뒤 `npm test` | 342개 통과, 실패·취소·건너뜀 0개. 검사 뒤 복구. |
| `docker build --iidfile <임시 파일> -f server/Dockerfile .` | 성공. 실제 설정을 제외하고 Dockerfile의 복사 대상만 임시 컨텍스트에 넣었다. |
| `docker run --rm --network none <이미지> ls server` | notices.js와 notice-db.js 모두 확인. |

가게 조회 오류에 코드가 없을 때 store-read-failed를 유지하는 회귀 검사는 기존 `tests/server-stores-app.test.js`의 “health는 허용된 오류 코드만 공개하고 오류 문장과 비밀번호는 숨긴다”에서 통과했다.

### 임시 설정 기동 검사

`node server/index.js --config <임시 파일>`로 실행했다. 접속 대상은 먼저 닫힘을 확인한 로컬 고포트로 한정했다.

| 설정 | 결과 |
|---|---|
| db 없음 | 기동 성공. /notices는 404 not-found, /health는 {"ok":true}. |
| db만 설정 | 기동 성공. /notices는 404, /health에는 stores만 추가됐다. 가게 조회는 닫힌 포트에서 503이고 stores.lunch.error는 ECONNREFUSED였다. |
| db.noticeDatabase 설정 | 기동 시 오류 없이 시작했다. /notices가 3.2ms 만에 503 notices-unavailable을 반환했다. /health의 notices.error 및 가게 요청 후 stores.lunch.error는 ECONNREFUSED였다. 공지 로그를 확인했고 임시 비밀번호 노출은 없었다. |
| 잘못된 noticeDatabase | 하이픈, 세미콜론, 빈 문자열, 숫자, null 다섯 경우 모두 설정 형식 오류로 종료 코드 1. |

### 판단 및 남은 확인

명세와 달라진 점은 없다. DDL 실행과 운영 계정 권한 부여는 사용자 작업이다. 배포 후 운영 DB의 공지와 실제 브라우저에서의 표시·숨김을 확인해야 한다.

## 완료 확인 (PM)

2026-12-16에 수정 회차 없이 완료로 본다.

- PM 직접 확인: `npm test` 342개 통과, 변경 파일 목록이 지시 범위와 맞는다.
- reviewer: Must·Should 없음. Nit 2건(자정 경계에서 로더와 캐시의 날짜 기준이 어긋날 수 있다는 것, `server/index.js`의 `noticeDatabase` 검사에 자동 테스트가 없는 것).
- supervisor 적대검증: PASS. reviewer의 자정 경계 지적은 재현으로 반증됐다. `server/app.js`의 로더는 `await readNoticeRows()`가 끝난 뒤에 `seoulDate(now())`를 구하므로, 한국 23:59:59에 시작해 자정 뒤에 끝난 읽기도 새 날짜로 거른다. 가짜 읽기 함수를 실제 HTTP 서버에 붙여 `fetchServerNotices`·`loadNoticesWithFallback`으로 왕복을 확인했다(정상, 빈 목록, 503, 깨진 JSON, HTML 응답, 머리글 지연, 본문 지연, 닫힌 포트). 구현을 틀리게 바꾼 사본 30여 개 중 핵심 규칙(게시 기간, 한국 날짜, 빈 목록, 시트로 돌아가는 조건, 일곱 칸, 비밀번호 가림, 모양 검사, 다시 검사)에 해당하는 것은 모두 검출됐다. 검출되지 않은 것은 결과가 같은 변형 1개, 테스트가 import하지 않기로 한 `server/notice-db.js`와 `server/index.js`의 변형, `js/app.js` 연결부의 변형, "날짜를 읽기 전에 구하기" 변형이다.
- supervisor DoD 판정: 모든 항목 도달.

PM이 정한 것:
1. "날짜를 읽기 전에 구하기" 변형을 잡는 테스트(자정을 걸치는 읽기)는 040에서 `server/app.js`를 다시 고칠 때 함께 더한다.
2. 실패 로그(`[notices]`)에 DB 주소와 포트가 남는다(비밀번호는 가려진다). `[stores]` 로그와 같은 동작이고 공개 응답과 `/health`에는 나가지 않는다. 그대로 둔다.
3. `js/app.js` 연결부에는 동작 테스트가 없다. 이 프로젝트는 DOM 테스트를 두지 않으므로 사용자의 실사이트 확인으로 본다.
4. README의 테스트 배지와 `APP_VERSION`은 040까지 끝낸 뒤 v2.9 릴리스 때 한 번에 고친다. 그때 `npm run bump`도 다시 돌린다.

사용자가 확인할 것(배포 때): `server/sql/001-notice-tables.sql` 실행과 조회 권한 부여 뒤 `/health`의 `notices.error`가 `null`인지, `/notices`가 `{"ok":true,"notices":[]}`을 주는지, 켠 공지가 실사이트에 뜨고 숨김이 되는지, 서버를 멈췄을 때 시트의 공지로 넘어가는지. `/health`에 `ER_TABLEACCESS_DENIED_ERROR`가 나오면 조회 권한(`GRANT SELECT ON lunch_selector_db.notice`)이 빠진 것이다.
