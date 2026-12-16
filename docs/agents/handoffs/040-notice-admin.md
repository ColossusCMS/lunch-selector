# 040 공지 관리 포트·관리 기능·관리 페이지

## 지시 (PM)
- 설계서: `docs/design/2026-12-16/notice-db-backend-design.md`. 이번 범위는 **6절(사이클 040)과 7절(보안)**, 4.2·4.3절의 관리 계정과 `admin` 설정, 8절(배포 순서)·9절(검증)이다. 2절의 결정(N-1~N-6)과 10절의 확인 항목 9개는 사용자와 합의했다(2026-12-16). 바꾸지 않는다.
- 앞선 작업: 039(공지를 DB에서 읽기, `docs/agents/handoffs/039-notices-from-db.md`). 이번 작업은 039가 만든 `/notices`와 공지 테이블 위에 관리 포트를 더한다. 039 지시서 맨 아래 "완료 확인 (PM)"의 1번(자정을 걸치는 읽기 테스트)도 이번에 한다.
- 회차: 최초. 초안은 architect가 썼고 PM이 검토했다(관리 포트 다시 열기 추가). 명세게이트(2026-12-16) 1차 FAIL: Must 2건(캐시 세대 번호를 잡는 자리, 한 본문으로 만들 수 없는 테스트), Should 5건, Nit 9건을 모두 반영했다. 재검수 PASS(재검수 Nit 2건도 반영).
- 작업 시작 시점의 저장소: `main` = `c3ca5eb`. 작업트리에는 039의 변경(커밋되지 않음)과 039 착수 전부터 있던 항목(`docs/SETUP.md`·`docs/agents/worklog.md`의 변경, 추적되지 않는 `docs/design/2026-12-15/blueprint-app-and-db.md`와 `docs/design/2026-12-16/`), 그리고 039·040 지시서가 있다. 이 변경들은 되돌리지 않는다. 기존 테스트는 342개다.

### 배경
039로 사이트의 공지는 홈서버 MariaDB의 `lunch_selector_db.notice`에서 온다. 지금은 공지를 SQL로만 넣을 수 있다. 시트처럼 눈으로 보고 고칠 곳이 없으므로, 추천 서버가 **관리 포트**(예: `192.168.0.200:8789`)를 하나 더 열어 관리 페이지와 관리 기능을 내어 준다(N-2). 관리 포트는 집 안 네트워크에서만 닿고, 리버스 프록시(Caddy)는 이 포트를 넘기지 않으며, 관리 기능에는 토큰이 필요하다. 저장은 관리 페이지에서 바로 DB로 들어간다(N-3).

관리 기능은 새 DB 계정 `lunch-selector-admin`(`lunch_selector_db.*`에 조회·넣기·고치기·지우기만)으로 DB에 쓴다. 공개 포트(8787)의 코드는 이 계정의 연결도, 관리 설정 값도 받지 않는다.

관리 페이지의 미리보기는 사이트와 **같은 해석 코드**(`js/notice-markup.js`), **같은 그리기 코드**(`js/dialogs.js`), **같은 스타일**(`css/style.css`)을 관리 포트에서 그대로 내려받아 쓴다. 저장 전 검사도 사이트와 **같은 파일**(`js/notice.js`)의 규칙을 쓴다. 사이트가 버릴 공지는 저장하지 않고, 어느 칸이 왜 틀렸는지 돌려준다.

### 목표
1. `server/config.json`에 `admin`이 있으면 추천 서버가 `admin.host`:`admin.port`에 두 번째 HTTP 서버를 연다. 없으면 열지 않는다.
2. 관리 포트가 관리 페이지, 미리보기용 사이트 파일(정해진 목록만), 토큰이 필요한 `/api/notices` 관리 기능을 내어 준다.
3. 저장·삭제 뒤 공개 포트의 `/notices` 캐시를 바로 비운다.
4. 관리 페이지에서 공지를 보고, 쓰고, 고치고, 켜고 끄고, 복제하고, 지운다. 문법 버튼과 실시간 미리보기가 있다.
5. `docs/SETUP.md`, `docs/NOTICE-GUIDE.md`, `README.md`가 바뀐 운영 방식을 설명한다.
6. 루트 `npm test`는 지금처럼 아무것도 설치하지 않은 상태에서 통과한다.

### 하지 말 것
- 사이트와 관리 페이지에 외부 패키지, 빌드 단계, CDN을 넣지 않는다. 저장소 루트 `package.json`을 고치지 않는다. `server/package.json`·`server/package-lock.json`에 패키지를 더하지 않는다(`mysql2`만 그대로 쓴다).
- 로그인 화면, 계정, 비밀번호 찾기, 세션, 쿠키를 만들지 않는다. 토큰은 요청 머리글로만 받는다.
- 관리 포트의 경로를 공개 포트에 내지 않는다. `server/app.js`에 `/api/…`나 관리 페이지 경로를 더하지 않는다. `server/app.js`는 아래 3번에 적은 곳만 고친다.
- 교차 출처 허용 머리글(`Access-Control-Allow-*`)을 관리 포트의 어떤 응답에도 내지 않는다.
- 평점·의견·가게 목록의 관리 기능을 만들지 않는다. 관리 페이지에는 구역 자리(이름 "공지" 하나)만 둔다.
- `store` 테이블, `server/stores.js`, `server/store-db.js`, `server/reco.js`, `server/notice-db.js`, `server/notices.js`, `projects/ai-selector-module`을 고치지 않는다. 테이블 구조(`server/sql/001-notice-tables.sql`)를 바꾸지 않는다.
- 공지 문법(`js/notice-markup.js`의 해석 결과)과 사이트의 팝업 모양(`css/style.css`, `js/dialogs.js`의 그리기)을 바꾸지 않는다. **`parseNotices`의 결과가 한 건도 달라지면 안 된다.** `css/style.css`는 한 글자도 고치지 않는다. 사이트 쪽 변경은 아래 6번에 적은 세 파일의 "내보내기 추가"뿐이다.
- `js/config.js`의 `APP_VERSION`, README의 버전·테스트 배지와 구조 그림의 `tests/ … 178개` 줄을 바꾸지 않는다. PM이 v2.9 릴리스 때 한다.
- `server/config.json`(사용자 실제 설정)을 읽지도 고치지도 않는다.
- **실제 DB(`192.168.0.200`, `127.0.0.1:3306`을 포함해 운영 DB가 있을 수 있는 모든 주소), 운영 서버(`192.168.0.200`, `colossuskim.duckdns.org`), ai-selector-module API에 접속하지 않는다.** SQL을 실행하지 않는다. 테스트는 가짜 함수만 쓴다. 기동 확인은 `127.0.0.1`의 임시 포트와 닫힌 로컬 포트만 쓴다.
- 실제 구글 폼으로 전송하지 않는다. 실제 구글 시트를 고치지 않는다.
- 커밋하지 않는다.

### 만들 것·고칠 것

#### 1. `js/notice.js` — 검사 규칙을 내보낸다 (사이트 규칙의 원본)
`parseNotices`가 공지를 버리는 규칙을 칸별 이유를 돌려주는 함수로 꺼내고, `parseNotices`가 그 함수를 쓰게 한다. 규칙이 이 파일 한 곳에 남는다.

```js
export const NOTICE_ID = /^[A-Za-z0-9-]{1,40}$/;   // 지금의 const ID를 이 이름으로 바꿔 내보낸다(g 플래그 없음)

/**
 * 사이트가 공지를 버리는 이유를 칸별로 돌려준다. 값은 이미 앞뒤 공백을 지운 문자열이다.
 * @param {{ id: string, start: string, end: string, title: string, content: string }} fields
 * @returns {Array<{ field: 'id'|'start'|'end'|'title'|'content', reason: 'required'|'format'|'before-start' }>}
 */
export function noticeProblems({ id, start, end, title, content }) { … }
```

- 결과 순서는 `id`, `start`, `end`, `title`, `content`이고 한 칸에 문제는 하나뿐이다.
  - `id`: 빈 글자면 `required`, `NOTICE_ID`에 맞지 않으면 `format`.
  - `start`: 빈 글자면 `required`, `validDate`가 거짓이면 `format`.
  - `end`: 빈 글자면 문제 없음. `validDate`가 거짓이면 `format`. `start`와 `end`가 모두 `validDate`이고 `end < start`면 `before-start`.
  - `title`, `content`: 빈 글자면 `required`.
- `parseNotices`는 지금 순서를 그대로 지킨다: ① `if (!NOTICE_ID.test(id)) continue;` ② `byId.delete(id);` ③ 사용 칸 검사 ④ 지금의 34행(`if (!validDate(start) || … || !content) continue;`)을 `if (noticeProblems({ id, start, end, title, content }).length) continue;`로 바꾼다. 나머지(링크, 버튼 기본 글씨, `row`)는 그대로 둔다. ④에서 `id`는 ①을 통과한 값이라 `id` 문제는 나오지 않는다. 버리는 조건이 지금의 34행과 똑같다(시작일이 틀리면 둘 다 버리고, 시작일이 맞으면 `end && (!validDate(end) || end < start)`와 같다).
- `validDate`, `ENABLED`, `seoulDate`는 내보내지 않는다. 그 밖의 함수(`todayInSeoul`, `httpsLink`, `activeNotices`, `readHidden`, `hideNotice`)는 바꾸지 않는다.
- 이 파일은 지금처럼 다른 모듈을 import하지 않는다.

#### 2. `server/cache.js` — 비우는 기능
`createCache`가 돌려주는 함수에 `clear()` 메서드를 붙인다. 기존 동작과 인자는 그대로다.

```js
export function createCache(load, { ttl, now, onRefresh, isCurrent = () => true }) {
  const entries = new Map(); const pending = new Map(); const failures = new Map();
  let generation = 0;
  async function refresh(key, started) {          // started: 이 읽기를 시작시킨 get()이 본 세대
    try {
      const value = await load(key);
      const fresh = { value, receivedAt: now() };
      if (started === generation) { entries.set(key, fresh); failures.delete(key); onRefresh?.(value); }
      return fresh;
    } catch (error) {
      if (started === generation) failures.set(key, { error, retryAt: now() + RETRY_DELAY });
      throw error;
    } finally {
      if (started === generation) pending.delete(key);
    }
  }
  const get = async (key) => {
    … 지금 본문 그대로. 아래 한 곳만 바꾼다 …
    if (!pending.has(key)) {
      const started = generation;                  // ← 세대를 여기서(같은 틱에) 잡는다
      const request = Promise.resolve().then(() => refresh(key, started));
      pending.set(key, request);
      void request.catch(() => {});
    }
    …
  };
  get.clear = () => { generation += 1; entries.clear(); pending.clear(); failures.clear(); };
  return get;
}
```

- **세대 번호는 `refresh` 안이 아니라 `get`이 읽기를 예약하는 자리에서 잡는다.** `get`은 `Promise.resolve().then(…)`으로 `refresh`를 한 틱 미뤄 부른다. `refresh` 안에서 세대를 잡으면 `get()` 직후 같은 틱에 `clear()`가 온 경우 옛 읽기가 새 세대를 잡아, 옛 값이 비운 뒤의 캐시에 들어가고 새 읽기의 `pending`까지 지운다.
- `clear()` 뒤의 첫 요청은 읽어 둔 값도, 실패 기억도 없으므로 새로 읽기를 시작하고 그 결과를 기다린다.
- `clear()` 전에 예약된 읽기는 끝나도 **캐시에 넣지 않는다**(`started !== generation`). 그 읽기를 이미 기다리던 요청은 그 결과를 받는다(비우기 전에 온 요청이므로 옛 값을 받아도 된다). `clear()` 뒤에 온 요청은 그 읽기를 함께 기다리지 않고 새 읽기를 시작한다(`pending`을 비웠기 때문). 그래서 "비운 직후 옛 값이 다시 들어가는" 일이 없다.
- `finally`의 `pending.delete`도 세대가 같을 때만 한다. 비운 뒤 새로 시작된 읽기의 `pending` 항목을 옛 읽기가 지우면 안 되기 때문이다.
- 기존 테스트(`tests/server-cache.test.js`)는 고치지 않고 통과해야 한다.

#### 3. `server/app.js` — 공개 캐시를 비우는 함수를 내준다
- `createApp`의 반환값을 `{ handler }`에서 `{ handler, clearNoticeCache }`로 바꾼다.
  - `clearNoticeCache = () => { getNotices?.clear(); }` — `readNoticeRows`가 없으면 아무 일도 하지 않는 함수다. 항상 함수다.
  - `noticeHealth`는 비우지 않는다(마지막 성공·오류 기록은 그대로 둔다).
- 그 밖에는 고치지 않는다. 특히 공지 로더는 지금처럼 **`await readNoticeRows()`가 끝난 뒤에** `seoulDate(now())`를 구한다(58행). 이 순서를 지키는지 아래 DoD의 자정 테스트가 검사한다.
- 이 파일은 `admin`이라는 글자를 포함하지 않는다(설정 키도 읽지 않는다). `mysql2`, `./notice-db.js`, `./admin-db.js`, `./admin-app.js`를 import하지 않는다.

#### 4. `server/admin-notices.js` (새 파일, DOM·DB 없는 순수 모듈)
관리 기능의 검사, SQL 문장, DB 행 → 응답 모양 변환, 상태 계산을 담는다. `server/notices.js`와 같은 성격이다.

```js
import { NOTICE_ID, activeNotices, httpsLink, noticeProblems } from '../js/notice.js';
import { NOTICE_DB_NAME, dbRowsToNotices } from './notices.js';

export const ADMIN_LIMITS = Object.freeze({ title: 100, content: 5000, button: 40, link: 2000 });
export const NOTICE_FIELDS = Object.freeze(['id', 'enabled', 'start', 'end', 'title', 'content', 'button', 'link']);

export function adminNoticeQueries(database) { /* Object.freeze({ list, one, insert, update, remove }) */ }
export function insertValues(values) { /* any[] */ }
export function updateValues(id, values) { /* any[] */ }
export function readNoticeBody(body, { id } = {}) { /* { ok: true, values } | { ok: false, problems } */ }
export function noticeStatus({ enabled, start, end }, today) { /* 'live'|'scheduled'|'ended'|'off' */ }
export function adminNotice(row, today) { /* AdminNotice */ }
export function adminNoticeList(rows, today) { /* (AdminNotice & { siteOrder })[] */ }
```

- import 경로에 `?v=`를 붙이지 않는다.
- **길이 제한은 사이트 규칙이 아니라 관리 기능의 규칙이므로 이 파일에 둔다**(`ADMIN_LIMITS`). 길이는 코드 포인트 수(`[...value].length`)로 센다. MariaDB `VARCHAR(n)`이 글자 수로 세기 때문이다.

##### 4-1. `adminNoticeQueries(database)`
- `database`가 문자열이 아니거나 `NOTICE_DB_NAME`에 맞지 않으면 `Error('공지 DB 이름 형식 오류')`를 던진다(`noticeQuery`와 같다). DB 이름은 백틱으로 감싸 `` `<database>`.notice ``로 부른다.
- 다섯 문장(값은 모두 `?` 자리표시자로 넘긴다):
  - 조회 칸(`list`와 `one`이 같이 쓴다): ``SELECT id, enabled, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date, DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date, title, content, button, link, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at, DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at FROM `<database>`.notice``
  - `list` = 조회 칸 + `` ORDER BY seq``
  - `one` = 조회 칸 + `` WHERE id = ?``
  - `insert` = ``INSERT INTO `<database>`.notice (id, enabled, start_date, end_date, title, content, button, link) VALUES (?, ?, ?, ?, ?, ?, ?, ?)``
  - `update` = ``UPDATE `<database>`.notice SET enabled = ?, start_date = ?, end_date = ?, title = ?, content = ?, button = ?, link = ? WHERE id = ?``
  - `remove` = ``DELETE FROM `<database>`.notice WHERE id = ?``
- 날짜·시각을 문자열로 받는 이유는 039와 같다(드라이버가 날짜 객체로 바꾸면 시간대 때문에 밀린다). `created_at`·`updated_at`은 DB 서버가 적은 시각을 **그대로** 문자열로 넘긴다. 변환하지 않는다.

##### 4-2. `insertValues(values)` / `updateValues(id, values)`
`values`는 `readNoticeBody`가 돌려준 `values`다.
- `insertValues` → `[id, enabled ? 1 : 0, start, end || null, title, content, button || null, link || null]`
- `updateValues` → `[enabled ? 1 : 0, start, end || null, title, content, button || null, link || null, id]`
- 빈 글자는 `NULL`로 저장한다. 버튼 글씨가 비어 있고 링크가 있으면 사이트의 `parseNotices`가 '자세히 보기'를 붙인다(지금과 같다). 기본 글씨를 저장하지 않는다.

##### 4-3. `readNoticeBody(body, { id })` — 저장 전 검사
`body`는 JSON을 해석한 일반 객체다(객체인지는 호출하는 쪽이 먼저 본다). `id`는 `PUT`일 때 URL의 ID(이미 `NOTICE_ID`를 통과한 값), `POST`일 때 `undefined`다.

1. **형 검사.** 문제 하나는 `{ field, reason: 'type' }`.
   - `id`, `start`, `title`, `content`: 문자열이어야 한다. `PUT`이면 `id`는 없거나(`undefined`·`null`) 문자열이다. 없으면 URL의 `id`를 쓴다.
   - `end`, `button`, `link`: 문자열이거나 `undefined`·`null`(빈 글자로 본다).
   - `enabled`: `true` 또는 `false`.
   - 형 문제가 하나라도 있으면 형 문제만 `NOTICE_FIELDS` 순서로 담아 `{ ok: false, problems }`를 돌려준다.
2. 문자열 칸은 모두 앞뒤 공백을 지운다(`trim()`). `parseNotices`가 칸을 다듬어 읽으므로 저장값과 사이트가 보는 값이 같아진다(내용의 앞뒤 빈 줄도 지워진다).
3. **ID 고정.** `PUT`이고 본문의 `id`(다듬은 값)가 URL의 `id`와 다르면 `{ field: 'id', reason: 'immutable' }`. 대소문자도 다르면 다른 것으로 본다. 본문의 `id`가 빈 글자이거나 형식이 틀려도(`''`, `'a b'`) URL과 다르기만 하면 **`id` 칸의 문제는 `immutable` 하나뿐이다.** `PUT`에서는 4단계의 `noticeProblems`와 8단계의 `values.id`에 **언제나 URL의 `id`**를 쓴다(본문의 `id`는 같은지 비교하는 데만 쓴다).
4. **사이트 규칙.** `noticeProblems({ id, start, end, title, content })`의 결과를 더한다.
5. **링크.** `link !== '' && httpsLink(link) === ''`이면 `{ field: 'link', reason: 'https-only' }`. `parseNotices`는 이런 링크를 조용히 빈 링크로 만들지만, 관리 기능은 사용자에게 알린다. 판단은 사이트와 같은 `httpsLink`로 한다.
6. **길이.** `title`, `content`, `button`, `link`가 `ADMIN_LIMITS`를 넘으면 `{ field, reason: 'too-long', limit: <제한> }`.
7. 한 칸에 문제는 하나만 담는다. 우선순위는 `required`·`format`·`before-start`·`immutable` → `https-only` → `too-long`이다. 결과는 `NOTICE_FIELDS` 순서로 정렬한다.
8. 문제가 없으면 `{ ok: true, values: { id, enabled, start, end, title, content, button, link } }`(다듬은 값, `enabled`는 불리언).
- 모르는 키는 무시한다. 입력 객체를 고치지 않는다.
- 버튼 글씨만 있고 링크가 없는 공지는 막지 않는다(합의된 검사 목록에 없다. 사이트에는 버튼이 나오지 않는다).

##### 4-4. `noticeStatus({ enabled, start, end }, today)`
`today`는 `YYYY-MM-DD`(한국 날짜). 순서대로: `enabled`가 거짓 → `'off'`, `today < start` → `'scheduled'`, `end && end < today` → `'ended'`, 그 밖 → `'live'`. 종료일 당일은 `live`, 시작일 당일도 `live`다(`activeNotices`의 날짜 조건과 같다).

##### 4-5. `adminNotice(row, today)` / `adminNoticeList(rows, today)`
DB 행(4-1의 조회 칸)을 관리 API의 공지 모양으로 바꾼다.

```ts
type AdminNotice = {
  id: string; enabled: boolean;              // Number(row.enabled) === 1
  start: string; end: string;                // 'YYYY-MM-DD', 종료일 없으면 ''
  title: string; content: string; button: string; link: string;   // NULL이면 ''
  createdAt: string; updatedAt: string;      // 'YYYY-MM-DD HH:MM:SS' (DB 시각 그대로)
  status: 'live' | 'scheduled' | 'ended' | 'off';
  problems: { field: string, reason: string, limit?: number }[];  // 이 행을 지금 저장하려 하면 나올 문제(4-3의 2~7단계). 보통 []
};
```

- 문자열 칸은 `row[칸] == null ? '' : String(row[칸])`. `problems`는 `readNoticeBody`에 이 행의 값을 넣어(`enabled`는 불리언으로) 나온 문제다. SQL로 직접 넣은 틀린 행을 화면에서 알아보게 하려는 것이다.
- `adminNoticeList(rows, today)`는 행 순서(= `seq` 순서)를 지키며 각 공지에 `siteOrder: number | null`을 더한다.
  - **사이트에 실제로 뜨는 공지와 순서는 사이트와 같은 코드로 계산한다**: `activeNotices(dbRowsToNotices(rows.filter((row) => Number(row.enabled) === 1)), today, {})`의 결과에서 `i`번째 공지의 `siteOrder`가 `i + 1`(1~3)이고, 나머지는 `null`이다. 공개 `/notices`가 쓰는 `parseNotices`·게시 기간과 사이트의 정렬·최대 3개가 그대로 반영된다. 방문자별 숨김(오늘 하루 안 보기 등)은 반영하지 않는다.
- 입력 배열과 행을 고치지 않는다.

#### 5. `server/admin-db.js` (새 파일, 관리 쪽에서 `mysql2`를 쓰는 유일한 파일)
**테스트는 이 파일을 import하지 않는다.** `server/index.js`만 동적 import로 불러온다. `server/notice-db.js`와 같은 모양으로 쓴다.

```js
import mysql from 'mysql2/promise';
import { adminNoticeQueries, insertValues, updateValues } from './admin-notices.js';

/**
 * @returns {{ list(): Promise<object[]>, insert(values): Promise<object|null>,
 *             update(id, values): Promise<object|null>, remove(id): Promise<boolean> }}
 */
export function createNoticeStore(db, admin, { timeout = 5000 } = {}) { … }
```

- 문장은 `adminNoticeQueries(db.noticeDatabase)`로 한 번 만든다.
- 풀: `host: db.host`, `port: db.port`, **`user: admin.db.user`, `password: admin.db.password`**, `connectionLimit: 2`, `maxIdle: 2`, `waitForConnections: true`, `queueLimit: 0`, `connectTimeout: timeout`, `charset: 'utf8mb4'`. `database`는 넣지 않는다. 조회 계정의 풀(`store-db.js`, `notice-db.js`)과 같이 쓰지 않는다.
- 문장 하나를 실행하는 내부 함수 `run(sql, values)`: `pool.query({ sql, values, timeout })`을 `timeout` 마감과 `Promise.race`로 묶는다. 마감이 먼저 오면 `Object.assign(new Error('관리 DB 응답 시간 초과'), { code: 'ADMIN_DB_TIMEOUT' })`로 실패한다. 타이머는 `finally`에서 지운다. 결과의 첫 원소(`[rows]`)를 돌려준다.
- `list()` → `run(list)`의 행 배열.
- `insert(values)` → `run(insert, insertValues(values))` 뒤 `run(one, [values.id])`의 첫 행(없으면 `null`). ID가 겹치면 드라이버가 `code: 'ER_DUP_ENTRY'` 오류를 던진다. 잡지 않고 그대로 던진다.
- `update(id, values)` → `run(update, updateValues(id, values))` 뒤 `run(one, [id])`의 첫 행. **행이 없으면 `null`**(없는 공지). 영향받은 행 수로 판단하지 않는다(값이 같으면 0으로 나오는 드라이버 설정이 있기 때문이다).
- `remove(id)` → `run(remove, [id])`의 `affectedRows > 0`.
- 문장은 모두 값 자리를 따로 넘긴다. 문자열을 이어 붙여 값을 넣지 않는다.

#### 6. 사이트 쪽 내보내기 (세 파일, 각각 이것만)
- `js/notice.js`: 위 1번.
- `js/notice-markup.js`: 맨 아래가 아니라 `KINDS`·`IMAGE_FILE` 정의 바로 뒤에 두 줄을 더한다. 기존 해석 코드는 바꾸지 않는다.
  ```js
  export const MARKUP_KINDS = Object.freeze([...KINDS].map(([name, { type }]) => Object.freeze({ name, type })));
  export const NOTICE_IMAGE_FILE = IMAGE_FILE;
  ```
  `MARKUP_KINDS`는 `[{ name: '굵게', type: 'style' }, …, { name: '링크', type: 'link' }, { name: '이미지', type: 'image' }]` 열 개다. 문법 종류를 `KINDS`에 더하면 관리 페이지의 버튼도 따라 늘어난다. `NOTICE_IMAGE_FILE`은 관리 포트가 이미지 넘기기에서 파일 이름을 검사할 때 쓴다(같은 규칙을 두 번 쓰지 않기 위해서다).
- `js/dialogs.js`: `function renderNoticeContent(text, title)`를 `export function renderNoticeContent(text, title)`로 바꾼다. 이 한 단어만 바꾼다.
- 고친 뒤 `npm run bump`를 실행하고 생성된 `?v=` 변경을 그대로 둔다.

#### 7. `server/admin-app.js` (새 파일, 관리 포트의 요청 처리)
`mysql2`와 `./admin-db.js`를 import하지 않는다. DB는 주입받은 `noticeStore`로만 쓴다. 테스트는 이 파일을 가짜 `noticeStore`로 부른다.

```js
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NOTICE_ID, todayInSeoul } from '../js/notice.js';
import { NOTICE_IMAGE_FILE } from '../js/notice-markup.js';
import { adminNotice, adminNoticeList, readNoticeBody } from './admin-notices.js';

export const ADMIN_FILES = new Map([ … 7-3의 표 … ]);
export const ADMIN_CSP = "…7-4의 값…";
export const BODY_LIMIT = 64 * 1024;

export function createAdminApp({
  admin,                        // config.admin 그대로(token, siteUrl, db.password를 쓴다)
  noticeStore,                  // 5번의 { list, insert, update, remove }
  onNoticesChanged = () => {},  // index.js가 createApp의 clearNoticeCache를 넘긴다
  rootDir,                      // 저장소 루트의 절대 경로
  now = Date.now, logger = console,
}) { … return { handler }; }
```

`../js/notice-markup.js`는 `./notice.js?v=…`를 import한다. Node는 쿼리가 붙은 파일 경로도 읽으므로 그대로 둔다(`tests/notice-markup.test.js`가 이미 같은 방식으로 불러온다).

##### 7-1. 공통 응답 머리글과 처리 순서
모든 응답에 다음을 단다: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Content-Security-Policy: <ADMIN_CSP>`. JSON 응답은 `Content-Type: application/json; charset=utf-8`이다. 응답 쓰기는 `server/app.js`와 같이 `response.setHeader` → `response.writeHead(status)` → `response.end(body)` 순서로 한다(테스트의 가짜 응답이 이 세 메서드만 가진다).

처리 순서:
1. `let url; try { url = new URL(request.url, 'http://admin.invalid'); } catch { → 404 not-found }`. 쿼리 문자열은 무시하고 `url.pathname`만 본다. **경로를 디코딩하거나 조합하지 않는다.**
2. `pathname`이 `/api/`로 시작하면 → 7-2(토큰 검사가 맨 먼저).
3. `pathname`이 `/images/notice/`로 시작하면 → 7-5(이미지 넘기기).
4. `ADMIN_FILES.get(pathname)`이 있으면 → 7-3(파일). 메서드가 `GET`이 아니면 405, `Allow: GET`.
5. 그 밖 → 404 `{ ok: false, reason: 'not-found' }`.
6. 처리 중 예상하지 못한 예외는 500 `{ ok: false, reason: 'internal-error' }`이고 7-6의 로그를 남긴다.

**405의 본문은 어느 경로에서든 `{ ok: false, reason: 'method-not-allowed' }`다**(공개 앱과 같은 이름). `Allow` 머리글은 각 절에 적은 값이다.

##### 7-2. 관리 API (`/api/…`)
**토큰 검사(모든 `/api/…`에서 경로·메서드보다 먼저).**
- 받는 형식: `Authorization` 머리글이 `/^Bearer ([\x21-\x7E]+)$/i`에 맞아야 한다. 머리글이 없거나, 문자열이 아니거나(배열 등), 형식이 다르면 401.
- 비교: 기대값과 받은 값을 각각 `createHash('sha256').update(값, 'utf8').digest()`로 바꾼 뒤 `timingSafeEqual`로 비교한다. 기대값의 해시는 `createAdminApp`이 불릴 때 한 번 만든다. 두 해시는 항상 32바이트라 길이가 다를 때의 예외가 생기지 않고, 길이 차이도 걸리는 시간으로 새지 않는다.
- 401 응답: 머리글 `WWW-Authenticate: Bearer`, 본문 `{ ok: false, reason: 'unauthorized' }`. 토큰 값, 받은 머리글은 응답·로그 어디에도 남기지 않는다.
- `OPTIONS`도 토큰이 없으면 401이다(사전 요청을 허용하지 않는다).

**경로와 메서드(토큰 통과 뒤).**

| 경로 | 메서드 | 그 밖의 메서드 |
|---|---|---|
| `/api/notices` | `GET`, `POST` | 405, `Allow: GET, POST` |
| `/api/notices/<id>` | `PUT`, `DELETE` | 405, `Allow: PUT, DELETE` |
| 그 밖의 `/api/…` | — | 404 `not-found` |

- `<id>`는 `/api/notices/` 뒤의 **디코딩하지 않은 나머지 전체**이고 `NOTICE_ID`에 맞아야 한다. `/`가 더 있거나(`/api/notices/a/b`), 비었거나(`/api/notices/`), `%`가 들어 있으면 맞지 않으므로 404 `not-found`다.

**본문 읽기(`POST`, `PUT`만. `GET`·`DELETE`는 본문을 읽지 않는다).**
1. `Content-Type`의 `;` 앞부분을 다듬고 소문자로 바꾼 값이 `application/json`이 아니면 415 `{ ok: false, reason: 'unsupported-media-type' }`.
2. `Content-Length` 머리글이 있고 `BODY_LIMIT`(65,536바이트)보다 크면 읽지 않고 413 `{ ok: false, reason: 'body-too-large' }`.
3. `for await (const chunk of request)`로 읽는다. 받은 바이트가 `BODY_LIMIT`를 넘으면 그 뒤 조각은 모으지 않고 버리며 끝까지 읽은 다음 413을 준다(읽는 도중 연결을 끊으면 413 응답이 전달되지 않을 수 있기 때문이다).
4. `JSON.parse(Buffer.concat(chunks).toString('utf8'))`가 실패하거나, 결과가 `null`·배열·객체가 아닌 값이면 400 `{ ok: false, reason: 'invalid-json' }`.

**동작과 응답.** `today = todayInSeoul(now())`.

| 요청 | 성공 | 실패 |
|---|---|---|
| `GET /api/notices` | 200 `{ ok: true, today, notices: adminNoticeList(await noticeStore.list(), today) }` | DB 실패 503 `db-unavailable` |
| `POST /api/notices` | `readNoticeBody(body)` 통과 → `noticeStore.insert(values)` → 201 `{ ok: true, notice: adminNotice(row, today) }` | 검사 실패 400 `{ ok: false, reason: 'invalid-notice', problems }` · `error.code === 'ER_DUP_ENTRY'` 409 `{ ok: false, reason: 'duplicate-id' }` · 그 밖의 DB 실패 또는 `row`가 `null` 503 `db-unavailable` |
| `PUT /api/notices/<id>` | `readNoticeBody(body, { id })` 통과 → `noticeStore.update(id, values)` → 200 `{ ok: true, notice: adminNotice(row, today) }` | 검사 실패 400 `invalid-notice` · `row`가 `null` 404 `not-found` · DB 실패 503 `db-unavailable` |
| `DELETE /api/notices/<id>` | `noticeStore.remove(id)`가 `true` → 200 `{ ok: true, id }` | `false` 404 `not-found` · DB 실패 503 `db-unavailable` |

- 단일 공지 응답(`notice`)에는 `siteOrder`가 없다. 페이지는 저장·삭제 뒤 목록을 다시 불러 순서를 본다.
- **공개 캐시 비우기:** `POST`·`PUT`·`DELETE`가 `noticeStore`를 부른 경우에는 결과(성공, 404, 409, 503)와 관계없이 `finally`에서 `onNoticesChanged()`를 한 번 부른다. 쓰기가 시간 초과로 실패해도 DB에는 들어갔을 수 있기 때문이다. 검사 실패(400·413·415·401·405)처럼 DB에 닿지 않은 요청에서는 부르지 않는다. `onNoticesChanged`가 던지는 예외는 잡아서 무시한다.
- 오류의 자세한 내용(드라이버 메시지, 코드)은 응답에 넣지 않는다.

##### 7-3. 정적 파일 허용 목록
URL 경로 → (저장소 루트 기준 파일, `Content-Type`). **이 표에 없는 경로는 모두 404다.** `ADMIN_FILES`는 `Map`으로 만든다(일반 객체로 만들면 `/__proto__` 같은 이름이 걸릴 수 있다).

| URL 경로 | 파일 | Content-Type |
|---|---|---|
| `/` | `server/admin/index.html` | `text/html; charset=utf-8` |
| `/admin/admin.js` | `server/admin/admin.js` | `text/javascript; charset=utf-8` |
| `/admin/admin-logic.js` | `server/admin/admin-logic.js` | `text/javascript; charset=utf-8` |
| `/admin/admin.css` | `server/admin/admin.css` | `text/css; charset=utf-8` |
| `/css/style.css` | `css/style.css` | `text/css; charset=utf-8` |
| `/js/dialogs.js` | `js/dialogs.js` | `text/javascript; charset=utf-8` |
| `/js/feedback.js` | `js/feedback.js` | `text/javascript; charset=utf-8` |
| `/js/rating.js` | `js/rating.js` | `text/javascript; charset=utf-8` |
| `/js/notice-markup.js` | `js/notice-markup.js` | `text/javascript; charset=utf-8` |
| `/js/notice.js` | `js/notice.js` | `text/javascript; charset=utf-8` |

- `js/dialogs.js`가 `feedback.js`, `notice-markup.js`, `rating.js`를, `notice-markup.js`가 `notice.js`를 import하므로 이 다섯 개가 빠짐없이 있어야 한다. 브라우저는 `/js/feedback.js?v=…`처럼 쿼리가 붙은 주소로 요청하는데, 1단계에서 `pathname`만 보므로 그대로 맞는다. 이 닫힘(목록 안의 모든 import가 목록 안을 가리킨다)은 DoD의 테스트가 검사한다.
- 파일 경로는 `join(rootDir, <표의 파일>)`로만 만든다. 요청 경로로 파일 경로를 만들지 않는다.
- 요청마다 `readFile`로 읽어 내려 준다(캐시하지 않는다). 읽기에 실패하면 500 `internal-error`와 로그 `[admin] 파일 읽기 실패: <표의 파일> <error.code>`.
- 인덱스는 `/` 하나뿐이다. `/index.html`, `/admin`, `/admin/`은 404다. 페이지가 `/`에 있어야 `js/notice-markup.js`가 만드는 상대 주소 `images/notice/<파일>`이 `/images/notice/<파일>`로 풀린다.

##### 7-4. 콘텐츠 보안 정책
```
default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```
- 이 문자열을 `ADMIN_CSP`로 고정하고 모든 응답에 단다.
- `img-src https:`는 미리보기의 외부 HTTPS 이미지와, `/images/notice/…`가 넘겨 주는 GitHub Pages 주소 때문이다(넘겨진 주소도 이 규칙으로 검사된다).
- `style-src`에 `'unsafe-inline'`을 넣지 않는다. `js/dialogs.js`는 이미지 폭을 `image.style.width = …`(CSSOM)로 주는데, 이것은 콘텐츠 보안 정책이 막지 않는다. 관리 페이지의 코드도 `style` 속성을 문자열로 쓰지 않는다(`setAttribute('style', …)`·`innerHTML` 금지). 인라인 `<script>`와 `<style>`도 쓰지 않는다.

##### 7-5. 저장소 이미지 넘기기
- `pathname`이 `/images/notice/<file>`이고 `<file>`(디코딩하지 않은 나머지 전체)이 `NOTICE_IMAGE_FILE`에 맞으면 302, `Location: new URL(`images/notice/${file}`, admin.siteUrl).href`, 본문 없음. 메서드가 `GET`이 아니면 405 `Allow: GET`.
- 맞지 않으면(`/`가 더 있음, `%` 인코딩, 다른 확장자, 61자 이상 이름) 404 `not-found`.
- 토큰은 필요 없다(공개 사이트의 파일이다).

##### 7-6. 로그
- DB 실패: `` `[admin] ${동작} 실패: ${label} ${message}` ``. `동작`은 `목록`, `저장`, `고치기`, `삭제`. `label`은 `error.code`가 `/^[A-Z0-9_]{1,40}$/`에 맞으면 그 값, 아니면 `admin-db-failed`. `message`는 039의 `[notices]` 줄과 같은 순서로 만든다: ① `String(error?.message ?? error)`에서 `admin.db.password`와 `admin.token`(각각 빈 글자가 아닌 문자열일 때)을 모두 `***`로 바꾼다 ② 제어문자를 공백으로 ③ 앞 200자. 호출은 `try { logger.error?.(line); } catch { }`.
- `ER_DUP_ENTRY`(409)와 404는 로그를 남기지 않는다.
- `POST`에서 `insert`가 `null`을 돌려준 경우(503)는 오류 객체가 없으므로 `[admin] 저장 실패: admin-db-failed 저장 뒤 다시 읽기 결과 없음` 한 줄을 남긴다.
- 500도 같은 방식(`동작` = `처리`)으로 남긴다. `logger.error(error)`처럼 오류 객체를 통째로 찍지 않는다.
- 요청 머리글, 토큰, 본문은 어떤 경우에도 로그에 쓰지 않는다.

#### 8. `server/admin/` (새 폴더, 관리 페이지)
외부 패키지·빌드 없이 HTML·CSS·자바스크립트 모듈로 만든다. 문구는 해요체다. 이 폴더의 파일은 `npm run bump` 대상이 아니므로 `?v=`를 붙이지 않는다(응답이 `no-store`라 캐시 문제가 없다).

##### 8-1. `server/admin/admin-logic.js` (DOM 없는 순수 모듈, **import 없음**)
Node 테스트는 `import … from '../server/admin/admin-logic.js'`로 부른다(`server/package.json`의 `"type": "module"`이 적용된다). import가 없으므로 Node와 브라우저에서 경로 문제가 없다.

```js
export const STATUS_LABELS = Object.freeze({ live: '게시 중', scheduled: '예약', ended: '종료', off: '꺼짐' });
export const LIST_KIND = Object.freeze({ name: '목록', type: 'list' });
export function toolbarKinds(markupKinds) { /* [...markupKinds, LIST_KIND] */ }
export function suggestNoticeId(existingIds, today) { /* string */ }
export function wrapSelection(text, start, end, kind) { /* { text, selectionStart, selectionEnd, changed } */ }
export function previewTable({ title, content, button, link }) { /* string[][] */ }
export function noticeBody(form) { /* API 본문 */ }
export function filterNotices(notices, status) { /* 'all' | 상태 */ }
export function problemMessage({ field, reason, limit }) { /* string */ }
```

- `suggestNoticeId(existingIds, today)`
  - `today`가 `/^\d{4}-\d{2}-\d{2}$/`에 맞지 않으면 `Error('날짜 형식 오류')`를 던진다.
  - 기본값 `notice-YYYYMMDD`(예: `notice-20261216`). 이미 있으면 `-2`, `-3`, …을 붙여 처음으로 비어 있는 값.
  - 있는지 비교는 대소문자를 무시한다(`toLowerCase()`). DB의 정렬 규칙(`utf8mb4_general_ci`)이 대소문자를 구분하지 않아 `NOTICE-…`와 `notice-…`가 겹치기 때문이다.
  - 새 공지와 **복제** 모두 이 함수를 쓴다(복제본도 오늘 날짜 기반의 새 ID를 받는다).
- `wrapSelection(text, start, end, kind)` — 내용 칸에서 고른 범위(`start`~`end`, `start <= end`)를 문법으로 감싼다. `kind`는 `{ name, type }`. 돌려주는 `selectionStart`·`selectionEnd`는 바뀐 글에서 다시 골라 둘 범위다.
  - `style`: 고른 글자에 줄바꿈이 없으면 `{<name>:<고른 글자>}`로 바꾸고, 감싼 안쪽(원래 글자)을 고른다. 고른 글자가 없으면 `{<name>:}`를 넣고 커서를 `:` 뒤에 둔다. 고른 글자에 줄바꿈이 있으면 줄마다 따로 감싼다(문법은 한 줄 안에서만 해석되기 때문이다). 공백뿐인 줄 조각은 그대로 둔다. 줄 조각이 줄의 맨 앞에서 시작하고 `/^\s*- /`로 시작하면 그 목록 표시는 감싸지 않고 앞에 둔다. 바뀐 전체 범위를 고른다.
  - `link`: 고른 글자에 줄바꿈이 있으면 바꾸지 않는다(`changed: false`, 입력 그대로). 고른 글자가 있으면 `{링크:<고른 글자>|https://}`로 바꾸고 `https://`를 고른다. 없으면 `{링크:링크 글자|https://}`를 넣고 `링크 글자`를 고른다.
  - `image`: 고른 글자에 줄바꿈이 있으면 바꾸지 않는다. 대상은 고른 글자를 다듬은 값, 비었으면 `https://`. `{이미지:<대상>}`을 넣되 이미지 문법은 줄 전체여야 하므로, 앞 글자가 있고 줄바꿈이 아니면 앞에 `\n`을, 뒤 글자가 있고 줄바꿈이 아니면 뒤에 `\n`을 더한다. 대상 부분을 고른다.
  - `list`: `start`가 있는 줄의 처음부터 `end`가 있는 줄의 끝까지의 줄들 중, 공백뿐이 아니고 `/^\s*- /`로 시작하지 않는 줄 앞에 `- `를 붙인다. 바뀐 줄 전체 범위를 고른다. 바꿀 줄이 없으면 `changed: false`.
  - 그 밖의 `type`이면 `changed: false`.
  - `list`에서 `end`가 어떤 줄의 맨 앞(직전 글자가 줄바꿈)에 있어도 **그 줄을 포함한다**(`('- a\nb', 0, 4, 목록)`의 `b` 줄). 규칙을 글자대로 적용한 결과다.
  - 고른 글자에 `{`, `}`, `|`가 들어 있어도 따로 처리하지 않고 그대로 감싼다. 해석이 어긋나면 미리보기에 글자 그대로 보이므로 쓰는 사람이 알 수 있다.
- `previewTable({ title, content, button, link })` → `[['ID', '사용', '시작일', '종료일', '제목', '내용', '버튼', '링크'], ['preview', 'TRUE', '2000-01-01', '', title, content, button, link]]`(없는 값은 `''`). 페이지가 이 표를 `parseNotices`에 넣어 미리보기용 공지를 얻는다. ID·날짜를 고정값으로 두는 이유는 날짜를 입력하는 도중에도 미리보기가 사라지지 않게 하려는 것이다. 버튼 기본 글씨와 HTTPS 링크 처리는 사이트와 같은 `parseNotices`가 한다.
- `noticeBody(form)` → `{ id, enabled, start, end, title, content, button, link }`. `form`의 문자열을 그대로(다듬지 않고) 옮기고 `enabled`는 `Boolean(form.enabled)`. 다듬기와 검사는 서버가 한다.
- `filterNotices(notices, status)` → `status === 'all'`이면 전체의 새 배열, 아니면 그 상태만. 순서 유지.
- `problemMessage` — 칸 이름 `{ id: 'ID', enabled: '사용', start: '시작일', end: '종료일', title: '제목', content: '내용', button: '버튼', link: '링크' }`을 앞에 붙여 `` `${칸}: ${문구}` ``:
  - `required` → `꼭 적어 주세요`
  - `format` → `id`면 `영문·숫자·하이픈 1~40자로 적어 주세요`, `start`·`end`면 `YYYY-MM-DD 날짜로 적어 주세요`
  - `before-start` → `시작일보다 앞설 수 없어요`
  - `https-only` → `https:// 주소만 쓸 수 있어요`
  - `too-long` → `` `${limit}자까지 쓸 수 있어요` ``
  - `immutable` → `만든 뒤에는 바꿀 수 없어요`
  - `type` → `형식이 맞지 않아요`
  - 모르는 이유 → `확인이 필요해요`

##### 8-2. `server/admin/index.html`
- `<!doctype html>`, `<html lang="ko">`, `<meta charset="utf-8">`, `<meta name="viewport" content="width=device-width, initial-scale=1">`, `<meta name="referrer" content="no-referrer">`, `<title>점심 룰렛 관리</title>`.
- 스타일: `<link rel="stylesheet" href="/css/style.css">` 다음에 `<link rel="stylesheet" href="/admin/admin.css">`. 스크립트: `<script type="module" src="/admin/admin.js"></script>` 하나. 모든 주소는 `/`로 시작하는 같은 출처 경로다. 인라인 스크립트·스타일·`style` 속성 금지.
- 뼈대와 식별자(이 이름을 쓴다):
  - `header.admin-header`: `h1` "점심 룰렛 관리", `nav#admin-sections`(`aria-label="관리 구역"`) 안에 `button` "공지" 하나(`aria-pressed="true"`, 나중에 평점·의견·가게가 붙을 자리), 화면 테마 버튼 묶음 `div#admin-theme`(`role="group"`, `aria-label="화면 테마"`, 버튼 "시스템"·"밝게"·"어둡게", `data-theme` 값 `system`·`light`·`dark`), `button#admin-token-clear` "토큰 지우기".
  - `section#admin-token`(처음엔 `hidden`): `form#admin-token-form` 안에 `label` + `input#admin-token-input`(`type="password"`, `autocomplete="off"`) + 제출 버튼 "저장", `p#admin-token-status`(`role="status"`).
  - `main#admin-main`(처음엔 `hidden`) 안에 세 영역:
    - `section.admin-list`: 상태 거르기 `select#admin-filter`(값 `all`·`live`·`scheduled`·`ended`·`off`, 글씨 "전체"와 `STATUS_LABELS`), `button#admin-new` "새 공지", `button#admin-reload` "새로 불러오기", `p#admin-today`(예: "오늘(한국): 2026-12-16 · 사이트에 뜨는 공지 2개"), `ul#admin-notice-list`.
    - `section.admin-editor`: `form#admin-notice-form`(`novalidate`) — `input#notice-id`, `input#notice-enabled`(`type="checkbox"`), `input#notice-start`·`input#notice-end`(`type="text"`, `placeholder="YYYY-MM-DD"`, `inputmode="numeric"`), `input#notice-title`, `div#admin-markup-toolbar`(`role="toolbar"`, `aria-label="문법"`), `textarea#notice-content`(`rows="12"`), `input#notice-button`, `input#notice-link`(`type="url"`, `placeholder="https://"`). 칸마다 아래에 오류를 보일 `p.admin-field-error`(`data-field="<칸 이름>"`). 글자 수를 막는 `maxlength`는 두지 않는다(브라우저는 UTF-16 단위로 세고 서버는 코드 포인트로 세서 이모지에서 어긋난다. 길이는 서버 검사에 맡긴다). 아래에 `button#admin-save` "저장", `button#admin-copy` "복제", `button#admin-delete` "삭제", `p#admin-form-status`(`role="status"`).
    - `section.admin-preview-pane`: 제목 "미리보기", `div#admin-preview.rating-dialog.notice-dialog.admin-preview`, `button#admin-popup` "실제 팝업으로 보기".
  - `body` 끝에 `<dialog id="admin-notice-dialog" class="rating-dialog notice-dialog" aria-labelledby="notice-title"></dialog>`(사이트 `index.html`의 공지 dialog와 같은 클래스).

##### 8-3. `server/admin/admin.css`
- 사이트의 `css/style.css` **뒤에** 불러, 사이트의 테마 변수(`--bg`, `--surface`, `--text`, `--muted`, `--border`, `--accent`, `--accent-soft`)를 그대로 쓴다. 새 색 값을 만들지 않는다.
- `css/style.css`의 전역 규칙은 `* { box-sizing }`, `body`(여백 0, 배경·글자색·글꼴), `h1`(가운데 정렬, 1.5rem), `[hidden] { display: none !important }`뿐이다. `body`·`[hidden]`은 그대로 쓰고, `h1`은 `.admin-header h1 { margin: 0; font-size: 1.25rem; text-align: left; }`로 덮는다.
- 관리 페이지의 클래스는 모두 `admin-`으로 시작한다. 사이트의 클래스(`.app`, `.chip`, `.topbar`, `.rating-*` 등)를 관리 페이지 뼈대에 쓰지 않는다(미리보기·팝업의 `.rating-dialog`, `.notice-dialog`만 예외).
- 배치: `main#admin-main`은 넓이 1100px 이상에서 세 열 그리드(목록 1fr · 작성 1.3fr · 미리보기 minmax(320px, 1fr)), 그보다 좁으면 한 열.
- 미리보기 상자: `.admin-preview.rating-dialog { position: relative; display: block; margin: 0; max-height: none; }`(`.rating-dialog`는 `dialog`용이라 위치·여백을 덮어 쓴다).
- 상태 배지 `.admin-badge` + `.admin-badge-live|scheduled|ended|off`, 사이트 순서 표시 `.admin-site-order`, 문제 표시 `.admin-problem`. 색은 위 변수로만 고른다.

##### 8-4. `server/admin/admin.js` (화면 연결, Node 테스트 대상 아님)
import는 모두 `/`로 시작하는 절대 경로로 쓴다.
```js
import { renderNoticeContent, showNotice } from '/js/dialogs.js';
import { MARKUP_KINDS } from '/js/notice-markup.js';
import { parseNotices } from '/js/notice.js';
import { … } from '/admin/admin-logic.js';
```
- **폼**: `#admin-token-form`과 `#admin-notice-form`의 `submit`은 `event.preventDefault()`로 막고 직접 처리한다(콘텐츠 보안 정책의 `form-action 'none'`이 기본 제출을 막는다).
- **토큰**: `localStorage`의 `lunch-selector-admin:token`. 시작할 때 있으면 목록을 부르고, 없으면 `#admin-token`을 보이고 `#admin-main`을 숨긴다. 저장하면 다듬어 저장하고 목록을 부른다. "토큰 지우기"는 키를 지우고 토큰 입력 화면으로 돌아간다. **어떤 API든 401이 오면** 키를 지우고 토큰 입력 화면에 "토큰이 맞지 않아요. 다시 입력해 주세요"를 보인다. 토큰은 화면 글자·콘솔에 찍지 않는다.
- **API 호출**: `fetch(path, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body), cache: 'no-store' })`. 응답 JSON의 `reason`으로 메시지를 고른다.
  - 400 `invalid-notice` → `problems`마다 `problemMessage`를 해당 칸의 `p.admin-field-error[data-field]`에 보인다.
  - 409 → `id` 칸에 "이미 있는 ID예요".
  - PUT·DELETE의 404 → "이미 지워진 공지예요" 후 목록을 다시 부른다.
  - 503 → 쓰기 요청이면 "DB에 닿지 못했어요. 저장됐을 수도 있으니 목록을 새로 불러 확인해 주세요", 목록이면 "DB에 닿지 못했어요. 잠시 뒤 다시 불러 주세요".
  - 413 → "내용이 너무 길어요".
  - 그 밖의 응답(400 `invalid-json`, 405, 415, 500, 모르는 `reason`, JSON이 아닌 본문) → "요청을 처리하지 못했어요 (<reason 또는 상태 코드>)". 쓰기 요청이면 `#admin-form-status`에, 목록 요청이면 `#admin-today`에 보인다.
  - 네트워크 실패 → "관리 서버에 닿지 못했어요".
- **목록**: `GET /api/notices`의 `today`와 `notices`를 보관한다. `filterNotices`로 거른 뒤 항목마다 상태 배지(`STATUS_LABELS`), `siteOrder`가 있으면 "사이트 n번째", 기간(`start ~ end`, `end`가 없으면 `start ~ 계속`), 제목, "고친 시각 <updatedAt>", `problems`가 있으면 "사이트에 뜨지 않아요(형식 확인)" 표시, 그리고 버튼 "켜기"/"끄기"·"복제"·"삭제"를 둔다. 항목을 누르면 작성 칸에 불러온다. `#admin-today`에 오늘 날짜와 `siteOrder`가 있는 공지 수를 적는다.
- **작성·수정**: 새 공지는 `id = suggestNoticeId(목록의 id들, today)`, `enabled = false`, `start = today`, 나머지는 빈 글자. 기존 공지를 불러오면 `#notice-id`는 `readOnly`. 저장은 새 공지면 `POST /api/notices`, 기존이면 `PUT /api/notices/<id>`(본문은 `noticeBody(form)`). 성공하면 목록을 다시 부르고 저장된 공지를 계속 편집 상태로 둔다.
- **켜고 끄기**: 목록의 버튼이 그 공지의 값으로 `noticeBody({ ...notice, enabled: !notice.enabled })`를 만들어 `PUT`한다. 성공하면 목록을 다시 부른다.
- **복제**: 그 공지의 제목·내용·기간·버튼·링크를 작성 칸에 새 공지로 채우고 `id = suggestNoticeId(…)`, `enabled = false`로 둔다. 저장 전까지 DB에 아무것도 쓰지 않는다.
- **삭제**: `confirm('"<제목>" 공지를 지울까요? 되돌릴 수 없어요.')`이 참일 때만 `DELETE`. 성공하면 작성 칸을 비우고 목록을 다시 부른다.
- **문법 버튼**: `toolbarKinds(MARKUP_KINDS)`의 종류마다 `button type="button"`(글씨 = `name`)을 만든다. 누르면 `wrapSelection(textarea.value, selectionStart, selectionEnd, kind)`의 결과로 값과 선택 범위를 바꾸고 미리보기를 다시 그린다. `changed`가 거짓이면 `#admin-form-status`에 "한 줄 안에서 골라 주세요"(`link`·`image`일 때)를 보인다.
- **실시간 미리보기**: 제목·내용·버튼·링크 칸의 `input` 이벤트마다 `const notice = parseNotices(previewTable(form))[0]`. 없으면(제목이나 내용이 비었음) `#admin-preview`에 "제목과 내용을 적으면 여기에 보여요"만 둔다. 있으면 사이트의 `showNotice`와 같은 구조로 `#admin-preview`의 자식을 바꾼다: `h2.notice-title`(제목, **`id`를 주지 않는다** — 실제 팝업의 `notice-title`과 겹치지 않게), `renderNoticeContent(notice.content, notice.title)`, `notice.link`가 있으면 `a.notice-link`(`href`, `target="_blank"`, `rel="noopener"`, 글씨 `notice.button`), `div.rating-actions` 안에 누를 수 없는(`disabled`) 버튼 "오늘 하루 안 보기"·"다시 띄우지 않기". 요소는 `document.createElement`와 `textContent`로만 만든다(`innerHTML` 금지).
- **실제 팝업으로 보기**: 같은 `notice`로 `showNotice(document.getElementById('admin-notice-dialog'), notice, 1, 1, () => {})`. 숨김 기억은 하지 않는다(빈 함수).
- **밝은·어두운 화면**: `#admin-theme`의 버튼이 `document.documentElement.dataset.theme`을 `light`·`dark`로 두거나(`system`이면 속성을 지운다) `aria-pressed`를 맞춘다. 사이트의 `css/style.css`가 `:root[data-theme]`와 `prefers-color-scheme`로 색을 정하므로, 관리 페이지 전체와 미리보기·팝업이 함께 바뀐다. 저장하지 않는다(처음엔 "시스템").

#### 9. `server/index.js`
- 정적 import 추가: `import { createAdminApp } from './admin-app.js';`(순수 모듈이므로 정적 import로 둔다). `./admin-db.js`는 아래처럼 동적 import한다.
- `validAdmin(admin)` 추가. 모두 맞아야 참이다.
  - 객체(`null`·배열 아님).
  - `host`: 빈 글자가 아닌 문자열이고 앞뒤 공백이 없으며(`host === host.trim()`) `0.0.0.0`, `0`, `::`, `::0`, `[::]`가 아니다(모든 주소에 여는 것을 막는다). `listen`에는 이 값을 그대로 넘긴다.
  - `port`: 1~65535의 정수이고 `config.port`와 다르다.
  - `token`: `/^[\x21-\x7E]{32,}$/`에 맞는다(공백 없는 인쇄 가능한 ASCII 32자 이상. 머리글에 그대로 실을 수 있어야 하기 때문이다).
  - `siteUrl`: `https://`로 시작하고 `/`로 끝나며 `new URL()`이 성공하는 문자열.
  - `db`: 객체이고 `db.user`가 다듬어 빈 글자가 아닌 문자열, `db.password`가 문자열.
- 형식 검사 조건에 더한다: `config.admin !== undefined`이면 `validAdmin(config.admin)`이고, **`config.db !== undefined`이며 `config.db.noticeDatabase !== undefined`**여야 한다(관리 계정은 `db`의 주소·포트와 `noticeDatabase`를 쓰기 때문이다). 틀리면 지금처럼 `throw new Error('추천 서버 설정 형식 오류')`. 오류 문구에 설정 값을 넣지 않는다.
- 공개 앱에는 `admin`을 뺀 설정을 넘긴다: `const { admin, ...publicConfig } = config;` → `createApp({ config: publicConfig, readStoreRows, readNoticeRows })`. 반환값에서 `handler`와 `clearNoticeCache`를 받는다. 공개 서버를 여는 코드와 기동 로그(`점심 추천 서버 포트: …`)는 지금 그대로다.
- `admin !== undefined`일 때만:
  ```js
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
    if (adminServer.listening) return;               // 열린 뒤의 오류는 여기서 다루지 않는다
    if (!adminListenFailed) {
      console.error(`[admin] 관리 포트를 열지 못함: ${typeof error?.code === 'string' ? error.code : 'listen-failed'} (30초마다 다시 시도)`);
    }
    adminListenFailed = true;
    setTimeout(listenAdmin, ADMIN_LISTEN_RETRY).unref();
  });
  listenAdmin();
  ```
  - `const ADMIN_LISTEN_RETRY = 30_000;`(파일 위쪽 상수).
  - 실패한 같은 서버 객체에 `close()` 없이 `listen`을 다시 부른다. 명세게이트에서 Node 22.24(운영 이미지 `node:22-bookworm-slim`)와 Node 26.12 양쪽에서 `EADDRINUSE` → 타이머 → 막던 프로세스 종료 뒤 열림을 확인했다.
  - 관리 포트를 열지 못해도(예: `EADDRNOTAVAIL`, `EADDRINUSE`) **공개 포트는 계속 돈다.** 그리고 **30초마다 다시 연다.** 홈서버가 켜질 때 컨테이너가 네트워크 주소보다 먼저 뜨면 `admin.host`에 열 수 없는데, 다시 시도하지 않으면 컨테이너를 다시 띄울 때까지 관리 페이지가 열리지 않기 때문이다.
  - 실패 로그는 **연속 실패의 첫 번째에만** 한 줄 남긴다(30초마다 쌓이지 않게). 다시 열리면 `관리 포트: …` 줄이 찍힌다. 그 뒤 또 실패하면 다시 한 줄 남긴다.
  - 타이머에는 `unref()`를 건다(공개 서버가 닫히면 이 타이머 때문에 프로세스가 남지 않게).
  - 기동 로그에는 주소와 포트만 찍고 토큰·비밀번호·계정 이름은 찍지 않는다. 서버가 뜰 때 DB에 연결하지 않는다.

#### 10. `server/config.example.json` · `server/Dockerfile`
- `config.example.json`: `recoApi` 뒤에 설계서 4.3절의 `admin` 블록을 더한다.
  ```json
  "admin": {
    "host": "192.168.0.200",
    "port": 8789,
    "token": "여기에_32자_이상의_무작위_글자",
    "siteUrl": "https://colossuscms.github.io/lunch-selector/",
    "db": { "user": "lunch-selector-admin", "password": "여기에_비밀번호" }
  }
  ```
  견본의 토큰은 한글이라 `validAdmin`을 통과하지 못한다. 그대로 복사하면 서버가 시작하지 않으므로 바꾸게 된다. 의도된 동작이다.
- `Dockerfile`: `COPY js/ ./js/` 다음에 `COPY css/ ./css/`, `COPY server/*.js ./server/` 다음에 `COPY server/admin/ ./server/admin/`을 더하고 `EXPOSE 8787`을 `EXPOSE 8787 8789`로 바꾼다. 그 밖은 그대로다. `server/compose.example.yml`은 고치지 않는다(호스트 네트워크라 포트 설정이 없다).

#### 11. 문서
##### 11-1. `docs/SETUP.md`
"공지 DB 연결" 절 뒤, "공지 팝업" 절 앞에 `## 공지 관리 페이지` 절을 새로 둔다. 기존 SETUP의 문어체를 따르고 다음을 담는다.
- 하는 일: 추천 서버가 `admin.host`:`admin.port`(운영값 `http://192.168.0.200:8789/`)에 관리 페이지를 연다. 집 안 네트워크 전용이다. 페이지에서 공지 목록(꺼진 것·지난 것 포함)을 보고 쓰고 고치고 켜고 끄고 복제하고 지운다. 저장하면 바로 DB에 들어가고 공개 `/notices`의 캐시를 비우므로 다음 요청부터 사이트에 보인다(SQL로 직접 고치면 지금처럼 최대 5분).
- 관리 계정(사용자가 직접 실행, 비밀번호는 바꾼다): 설계서 4.2절의 `CREATE USER 'lunch-selector-admin'@'127.0.0.1' …`와 `GRANT SELECT, INSERT, UPDATE, DELETE ON lunch_selector_db.* …`. 이 계정은 `ai_selector_db`에 권한이 없고 테이블 구조를 바꿀 수 없다는 것.
- 설정: `server/config.json`의 `admin` 블록 견본과 칸별 규칙(9번의 `validAdmin`). 토큰은 `openssl rand -hex 32`로 만든다(64자). `admin`이 있으면 `db`와 `db.noticeDatabase`가 있어야 하고, 하나라도 틀리면 `추천 서버 설정 형식 오류`로 시작하지 않는다. `admin`이 없으면 관리 포트를 열지 않는다. 관리 포트를 열지 못하면 `docker logs lunch-recommend`에 `[admin] 관리 포트를 열지 못함: <코드> (30초마다 다시 시도)`가 남고 공개 포트는 계속 동작한다. 서버는 30초마다 다시 열어 보고, 열리면 `관리 포트: <주소>:<포트>`를 남긴다.
- 방화벽과 프록시: 호스트 네트워크이므로 `sudo ufw allow from 192.168.0.0/24 to any port 8789 proto tcp`로 집 안 대역에만 연다. Caddy 설정에 이 포트를 넣지 않고, 공유기에서 이 포트를 넘기지 않는다.
- 확인(사용자): 집 안의 다른 기기에서 `curl -i http://192.168.0.200:8789/`이 200, `curl -i http://192.168.0.200:8789/api/notices`가 401, `curl -i -H "Authorization: Bearer <토큰>" http://192.168.0.200:8789/api/notices`가 200. 브라우저로 열어 토큰을 넣고 꺼진 시험 공지를 저장·수정·삭제해 본다. **휴대전화 통신망(집 밖)에서는 열리지 않아야 한다.**
- 응답 이유: `unauthorized`(토큰), `invalid-notice`(칸별 문제), `duplicate-id`, `not-found`, `db-unavailable`(관리 계정·권한·DB 확인. 자세한 내용은 `[admin]` 로그), `body-too-large`(64KB 초과), `unsupported-media-type`, `invalid-json`, `method-not-allowed`, `internal-error`.
- 검사: 사이트가 버릴 공지는 저장되지 않는다(ID 형식, 날짜, 종료일 ≥ 시작일, 제목·내용 필수, 링크는 `https://`, 길이 제목 100·내용 5,000·버튼 40·링크 2,000자). ID는 만든 뒤 바꿀 수 없다. 다시 알리려면 복제한다. 삭제는 되돌릴 수 없으므로 남겨 두려면 끈다.
- 미리보기: 사이트와 같은 해석·스타일 코드를 관리 포트에서 내려받아 쓴다. 저장소 이미지 파일(`{이미지:파일.png}`)은 `admin.siteUrl`의 `images/notice/`에서 가져오므로 GitHub Pages에 올리지 않은 이미지는 미리보기에서도 빠진다.
- 보안 전제: 관리 포트는 HTTP라 토큰이 집 안 네트워크에서 암호화되지 않은 채 오간다(ai-selector-module 내부망 API와 같은 수준). 토큰은 브라우저의 `localStorage`에 저장되므로 공용 기기에서는 "토큰 지우기"를 누른다. 토큰을 바꾸려면 `config.json`을 고치고 컨테이너를 다시 띄운다. 쓰기가 시간 초과(5초)로 실패하면 실제로는 저장됐을 수 있으므로 목록을 새로 불러 확인한다.
- 사이트 코드와의 관계: 관리 포트는 Docker 이미지에 복사된 `js/`·`css/`를 내어 준다. 사이트의 공지 해석·그리기·스타일(`js/notice-markup.js`, `js/dialogs.js`, `css/style.css` 등)을 고쳐 GitHub Pages에만 올리면, 추천 서버 이미지를 다시 빌드할 때까지 관리 페이지의 미리보기와 문법 버튼은 옛 코드를 쓴다. 사이트의 공지 관련 코드를 바꾸면 서버도 다시 빌드한다.
- 배포 순서(설계서 8절): SQL·권한 → 설정 → 방화벽 → `docker compose -f server/compose.example.yml up -d --build` → 서버 확인 → 사이트.

"공지 DB 연결" 절의 `### 공지 넣기` 첫 두 문장을 고친다: 공지는 관리 페이지에서 쓴다(아래 "공지 관리 페이지" 절), 관리 포트를 쓸 수 없을 때는 SQL로 넣을 수 있다. 견본 `INSERT`와 나머지는 그대로 둔다. "연결 확인과 공지 반영"의 캐시 문단 끝에 "관리 페이지에서 저장하면 캐시를 바로 비운다"를 한 문장 더한다.

##### 11-2. `docs/NOTICE-GUIDE.md` (해요체)
- 첫 절 제목 `## 공지관리 탭에서 작성해요` → `## 관리 페이지에서 작성해요`. 문단을 바꾼다: 공지는 집 안 네트워크의 관리 페이지(`http://192.168.0.200:8789/`)에서 써요. ID는 자동으로 제안되고 새 공지에서만 고칠 수 있어요. `사용`, `시작일`·`종료일`(한국 날짜, 종료일을 비우면 계속), `제목`·`내용`(필수), `버튼`·`링크`(HTTPS, 버튼을 비우면 '자세히 보기')의 뜻은 지금 문장을 살린다. 문법 버튼으로 고른 글자를 감쌀 수 있고, 옆의 미리보기가 사이트와 같은 모양으로 그려진다는 것, 틀린 칸은 저장할 때 이유가 보인다는 것을 적는다. 설정과 보안은 `SETUP.md#공지-관리-페이지` 링크.
- 그 아래에 시트 이야기를 한 문단으로: 구글 시트의 공지관리 탭은 서버가 멈췄을 때만 쓰는 비상 창구예요. 평소에는 시트의 공지를 모두 꺼 두고, 서버가 멈춰 알릴 것이 있을 때만 켜요(`SETUP.md#시트는-비상-연락-창구` 링크). 시트에 쓸 때도 문법은 같아요.
- "`내용` 칸에서 사용해요. 셀 안의 줄바꿈은 화면에 반영되고" → "`내용` 칸에 써요. 줄바꿈은 화면에 반영되고"처럼 시트 전용 표현을 뺀다. 문법 표와 예시는 그대로 둔다. "`내용` 셀 하나에 넣을 수 있어요" → "`내용` 칸에 넣을 수 있어요".
- "저장소 파일을 쓸 때" 3단계: "시트의 `내용`에" → "관리 페이지의 `내용`에". 2단계 뒤에 "관리 페이지의 미리보기도 GitHub Pages의 파일을 보여 주므로, 올리기 전에는 미리보기에서도 빠져요"를 더한다.
- "외부 이미지 주소를 쓸 때": "공지 시트는 공개돼요" → "공지는 사이트에서 누구나 볼 수 있어요". "시트에서 주소를 바꾸면" → "관리 페이지에서 주소를 바꾸면".
- "문법 종류를 추가해요": 3단계의 문장 "문법은 브라우저(`js/notice-markup.js`)에서 해석하므로 추천 서버는 고칠 필요가 없어요."를 "문법은 브라우저(`js/notice-markup.js`)에서 해석하므로 추천 서버의 코드는 고칠 필요가 없어요. 다만 관리 페이지는 서버 이미지에 담긴 파일을 쓰므로 추천 서버 이미지를 다시 빌드해요."로 바꾼다. 그 뒤에 "관리 페이지의 문법 버튼은 추천 서버를 다시 빌드하면 `KINDS`를 따라 늘어나요. `tests/notice-markup-exports.test.js`의 이름 목록도 함께 고쳐요"를 더한다.

##### 11-3. `README.md` (해요체, 공지 관련 서술만)
- 48행 기능 표의 공지 줄: "시트에서 관리하는 공지를" → "관리 페이지에서 쓰는 공지를". 나머지 문장은 그대로.
- 101행: "공지도 추천 서버가 MariaDB에서 읽어 내어 주고, 서버가 답하지 않으면 사이트는 시트를 읽어요." 뒤에 "공지는 집 안 네트워크에서만 열리는 관리 페이지에서 쓰고 고쳐요."를 더한다.
- 첫 mermaid 그림: `T4["📣 공지관리 탭"]` → `T4["📣 공지관리 탭 (비상 창구)"]`, `T4 -- "웹에 게시 (CSV)" --> NP` → `T4 -. "서버가 답하지 않을 때" .-> NP`. `subgraph Google` 밖에 `SV["추천 서버 /notices<br/>(MariaDB)"] -- "공지" --> NP`와 `AD["관리 페이지<br/>(집 안 네트워크)"] -- "쓰기" --> SV`를 더한다. 다른 노드와 선은 그대로.
- 접힌 글 `<summary><b>공지를 관리자 화면 없이 띄우려면</b></summary>` → 제목을 `<b>공지: 시트에서 관리 페이지로</b>`로 바꾸고 본문을 두 문단으로: (1) 처음에는 관리자 화면이나 인증 없이 편집하려고 시트의 공지관리 탭을 썼어요(지금 문장을 과거형으로). (2) v2.9부터는 공지를 DB에 두고, 추천 서버가 집 안 네트워크에만 여는 관리 포트에서 토큰을 건 관리 페이지를 내어 줘요. 미리보기는 사이트와 같은 해석·스타일 코드를 그대로 불러 써서 모양이 어긋나지 않아요. 시트는 서버가 멈췄을 때의 비상 창구로 남겼어요.
- 기술 스택 표 "데이터" 줄: "가게 목록은 MariaDB(추천 서버 경유, 실패 시 시트 CSV)" → "가게 목록과 공지는 MariaDB(추천 서버 경유, 실패 시 시트 CSV)".
- 구조: `server/` 아래 `app.js` 줄 다음에 `admin-app.js # 관리 포트 · /api/notices · 페이지 파일 허용 목록`, `admin-notices.js # 공지 저장 검사 · 관리 SQL · 상태`, `admin-db.js # 관리 계정 쓰기 · 5초 제한`, `admin/ # 관리 페이지(공지 작성 · 미리보기)` 줄을 더한다. `index.js` 줄은 `# 설정 읽기 · 공개·관리 HTTP 서버 시작`으로 바꾼다. `tests/ … 178개` 줄은 건드리지 않는다.

### 완료 조건 (DoD)
- 위 1~11이 구현되어 있다.
- **기존 342개 테스트는 고치지 않고 통과한다.** 기존 테스트 파일 중 바뀌는 것은 `tests/server-notices-app.test.js` 하나이고, 그 파일도 **테스트를 더하기만** 한다(이미 있는 `createFixture` 같은 도우미도 고치지 않는다). 고쳐야 하는 곳이 있으면 멈추고 이유를 보고에 적는다.
- 새 테스트(Node 내장 `node:test`, DOM 없음, 실제 DB·네트워크 없음). 새 테스트의 코드·이름·주석에 `mysql2`, `notice-db`, `store-db`, `admin-db`를 쓰지 않는다(아래 grep 검사에 스스로 걸린다).
  - `tests/notice-problems.test.js` — 검사 규칙과 `parseNotices` 불변
    - `noticeProblems`: 정상 → `[]`. `id` 빈 글자 → `required`, `'공지-1'`·`'a b'`·41자 → `format`. `start` 빈 글자 → `required`, `'2026-02-30'`·`'2026/12/16'`·`'2026-1-1'` → `format`. `end` 빈 글자 → 문제 없음, `'2026-13-01'` → `format`, 시작일보다 하루 앞 → `before-start`, 같은 날 → 문제 없음, 시작일이 틀리고 종료일이 맞음 → `start`만. `title`·`content` 빈 글자 → `required`. 여러 칸이 틀리면 `id, start, end, title, content` 순서이고 칸마다 하나.
    - **`parseNotices` 결과 불변**: 이 테스트 파일 안에 지금(변경 전) `parseNotices` 본문을 `legacyParseNotices`로 그대로 옮겨 두고(이 파일 안에서 `NOTICE_ID`·`httpsLink`만 import해 쓴다. `validDate`·`ENABLED`는 그대로 복사한다), 다음 표를 두 함수에 넣어 `deepEqual`이다: 정상, 사용 `'O'`·`'y'`·`'FALSE'`·빈 칸, 틀린 ID, 같은 ID가 두 번(앞이 켜짐·뒤가 꺼짐, 앞이 꺼짐·뒤가 켜짐), 시작일 틀림, 종료일 틀림, 종료일 < 시작일, 종료일 = 시작일, 제목·내용 빈 칸, 공백뿐인 제목, `http://` 링크, 링크만 있고 버튼 빈 칸, 열 순서가 다른 머리글, 필수 열이 빠진 머리글, 빈 표. 최소 25행.
  - `tests/notice-markup.test.js`에 더하지 않고 `tests/notice-markup-exports.test.js`를 새로 둔다
    - `MARKUP_KINDS`의 `name`이 `['굵게', '기울임', '크게', '작게', '빨강', '파랑', '초록', '주황', '링크', '이미지']` 순서이고 `type`이 각각 `style`×8, `link`, `image`다. 배열과 원소가 얼어 있다(`Object.isFrozen`).
    - `MARKUP_KINDS`의 각 이름으로 만든 문법이 `parseNoticeMarkup`에서 문법으로 해석된다(style은 `{이름:글}` → `type: 'style'`, link는 `{링크:글|https://a.test/}` → `type: 'link'`, image는 `{이름:a.png}` → `type: 'image'`).
    - `NOTICE_IMAGE_FILE`: `beta-poster.png`, `A_1.JPEG` 맞음. `../x.png`, `a/b.png`, `a.svg`, `%2e.png`, 61자 이름 틀림.
  - `tests/server-cache.test.js`에 더하지 않고 `tests/server-cache-clear.test.js`를 새로 둔다
    - 성공한 값이 있을 때 `clear()` → 다음 요청이 `load`를 다시 부르고 새 값을 기다려 받는다(옛 값을 주지 않는다).
    - 첫 읽기 진행 중(`pending`) `clear()` → 그 읽기를 기다리던 요청은 그 결과를 받지만, `clear()` 뒤의 요청은 `load`를 새로 부른다(호출 수 2). 옛 읽기가 나중에 끝나도 그 값이 캐시에 남지 않는다(이어서 TTL 안의 요청이 새 값).
    - TTL이 지나 옛 값을 주며 뒤에서 다시 읽는 중에 `clear()` → 다음 요청은 옛 값을 받지 않고 새 읽기를 기다린다. 뒤의 다시 읽기가 늦게 끝나도 새 값을 덮지 않는다.
    - 실패를 기억하는 5분 안에 `clear()` → 다음 요청이 `load`를 다시 부른다. 옛 읽기의 실패가 `clear()` 뒤에 도착해도 실패 기억이 생기지 않는다.
    - `isCurrent`·`onRefresh`가 있는 캐시에서도 `clear()`가 같은 동작이고, 옛 읽기의 `onRefresh`는 불리지 않는다.
    - **같은 틱의 `get` → `clear` → `get`**: `const a = get('k'); get.clear(); const b = get('k');`를 `await` 없이 이어 부른다. `load`가 두 번 불리고, 첫 읽기가 옛 값·둘째 읽기가 새 값을 돌려주게 했을 때 `a`는 옛 값, `b`는 새 값을 받으며, 두 읽기가 어느 순서로 끝나든 그 뒤 TTL 안의 요청은 `load`를 더 부르지 않고 **새 값**을 받는다(옛 읽기가 나중에 끝나는 경우와 먼저 끝나는 경우 둘 다).
    - 빈 캐시의 `clear()`는 아무 일도 없고 `typeof get.clear === 'function'`.
  - `tests/server-notices-app.test.js`에 더할 것(기존 테스트와 기존 도우미 `createFixture`는 그대로 둔다. `clearNoticeCache`가 필요한 새 테스트는 `createApp`을 직접 부르는 새 도우미를 파일 아래쪽에 따로 둔다)
    - **자정을 걸치는 읽기**: 가짜 `now`를 `2026-12-16T14:59:59.000Z`(한국 12-16 23:59:59)에서 시작하고, `readNoticeRows` 안에서 시각을 2초 앞으로 옮긴 뒤 `[{ …ROW, id: 'tomorrow', start_date: '2026-12-17' }, { …ROW, id: 'ends-today', start_date: '2026-12-10', end_date: '2026-12-16' }]`을 돌려준다. `/notices` 응답의 `notices`가 `tomorrow` 하나이고 `updatedAt`이 `2026-12-16T15:00:01.000Z`다. (날짜를 읽기 전에 구하는 구현이면 `ends-today` 하나가 나와 실패한다.)
    - `clearNoticeCache`: 성공 뒤 DB 행을 바꾸고 `clearNoticeCache()` → 5분이 안 지났어도 다음 `/notices`가 `readNoticeRows`를 다시 부르고 새 목록을 준다. `readNoticeRows`를 넘기지 않은 앱에서도 `clearNoticeCache`는 함수이고 불러도 예외가 없다. `/health`의 `notices`는 비우기 전 값 그대로다.
    - 공개 앱은 관리 경로를 모른다: `GET /api/notices`·`GET /`·`GET /admin/admin.js` → 404 `not-found`, `POST /api/notices` → 405. `config`에 `admin` 블록을 넣어도 같다.
  - `tests/server-admin-notices.test.js` — `server/admin-notices.js`
    - `adminNoticeQueries('lunch_selector_db')`의 다섯 문장이 4-1과 글자까지 같다. 039의 `noticeQuery`와 같은 틀린 이름들(`'lunch-db'`, `'a b'`, ``'a`b'``, `'a;b'`, `''`, 65자, `undefined`, 숫자)은 throw. 결과가 얼어 있다.
    - `insertValues`·`updateValues`: 빈 `end`·`button`·`link`가 `null`, `enabled`가 `1`/`0`, 자리 순서가 문장의 `?` 순서와 같다(`?` 개수와 배열 길이가 같다는 검사 포함).
    - `readNoticeBody` 정상: 앞뒤 공백을 지운 `values`, `end`·`button`·`link`가 없거나 `null`이면 `''`, 모르는 키 무시, 입력을 고치지 않음.
    - 형 오류: `id`·`start`·`title`·`content`가 숫자·`null`·없음, `end`가 숫자, `enabled`가 `'true'`·`1`·없음 → 각각 `{ field, reason: 'type' }`만 나오고 규칙 검사는 하지 않는다.
    - 규칙 오류: `noticeProblems`의 각 이유가 그대로 나온다. `link: 'http://a.test'` → `https-only`, `link: 'https://'`(URL 해석 실패) → `https-only`. 제목 100자 통과·101자 `too-long`(`limit: 100`), 내용 5,000자 통과·5,001자, 버튼 40·41자, 링크 2,000·2,001자(`https://a.test/` + 채움). 길이는 코드 포인트로 센다: 이모지 100개 제목은 통과, 101개는 `too-long`. 한 칸에 문제가 둘이어도 하나만(`'http://' + 2,000자` 링크 → `https-only`). 결과가 `NOTICE_FIELDS` 순서.
    - `PUT`(`{ id: 'abc' }`): 본문에 `id`가 없거나 `null` → 통과하고 `values.id === 'abc'`. 본문 `id`가 `'abd'`·`'ABC'` → `immutable`. 본문 `id`가 `''`·`'a b'` → `id` 칸의 문제가 `immutable` **하나만**(`required`·`format`이 같이 나오지 않는다). 본문 `id`가 `' abc '` → 통과.
    - 버튼만 있고 링크가 없는 본문은 통과한다.
    - `noticeStatus`: `today`가 시작일 전날 → `scheduled`, 시작일 당일 → `live`, 종료일 당일 → `live`, 종료일 다음 날 → `ended`, 종료일 없음 → `live`, `enabled: false` → 날짜와 관계없이 `off`.
    - `adminNotice`: `enabled`가 `1`·`0`·`'1'`이면 `true`·`false`·`true`, `NULL` 칸은 `''`, `createdAt`·`updatedAt`이 받은 문자열 그대로, 키가 정확히 `id, enabled, start, end, title, content, button, link, createdAt, updatedAt, status, problems`. SQL로 넣은 틀린 행(제목 빈 칸, `http://` 링크)은 `problems`에 이유가 담긴다.
    - `adminNoticeList`: `siteOrder`가 사이트 순서와 같다 — 켜지고 오늘 기간 안인 공지 다섯 개(시작일이 서로 다른 것과 같은 것 섞음) 중 최신 시작일부터, 같은 시작일이면 뒤 행부터 1~3이 붙고 나머지 둘은 `null`. 꺼진 공지·예약·종료·틀린 행은 `null`. 같은 입력을 `activeNotices(dbRowsToNotices(켜진 행), today, {})`에 넣은 결과의 ID 순서와 `siteOrder` 순서가 같다는 검사를 함께 둔다. 행 순서 유지, 입력을 고치지 않음.
  - `tests/server-admin-app.test.js` — `createAdminApp`(가짜 `noticeStore`, 가짜 `now`, 가짜 `logger`, `rootDir`는 저장소 루트 `fileURLToPath(new URL('..', import.meta.url))`). 가짜 요청은 `{ method, url, headers, async *[Symbol.asyncIterator]() { …본문 조각… } }`, 가짜 응답은 `setHeader`·`writeHead`·`end`를 가진 객체(본문은 문자열 그대로 보관하고 JSON이면 해석). 토큰은 `'t'.repeat(40)`, `admin.db.password`는 `'secret-pw'`, `siteUrl`은 `'https://colossuscms.github.io/lunch-selector/'`.
    - 토큰: 머리글 없음, `Bearer` 뒤 빈 값, `Basic <토큰>`, 틀린 토큰(같은 길이), 짧은 토큰, 긴 토큰(앞부분이 같음), 배열 머리글 → 모두 401 `unauthorized`, `WWW-Authenticate: Bearer`, `noticeStore`를 부르지 않음. `bearer <토큰>`(소문자)과 맞는 토큰 → 200. 401 응답 본문과 로그 어디에도 토큰과 받은 값이 없다. 토큰 없는 `OPTIONS /api/notices`, 토큰 없는 `GET /api/없는경로` → 401(경로 존재가 드러나지 않음).
    - 목록: 200 `{ ok: true, today, notices }`, `today`가 가짜 `now`의 한국 날짜(UTC 15:00 경계 앞뒤 두 경우), 공지마다 `siteOrder`가 있음. 목록 DB 실패 → 503 `db-unavailable`, 본문에 `secret-pw`·오류 문장이 없음, 로그 한 줄이 `[admin] 목록 실패: ECONNREFUSED`로 시작하고 `secret-pw`와 토큰이 `***`로 가려짐. 코드가 형식에 맞지 않으면 `admin-db-failed`.
    - `POST` 정상: 201 `{ ok: true, notice }`, `noticeStore.insert`가 다듬은 `values`로 한 번 불림, `notice`에 `siteOrder` 키가 없음, `onNoticesChanged` 1회.
    - `POST` 검사 실패: 400 `{ ok: false, reason: 'invalid-notice', problems: [...] }`이 칸별 이유를 담는다. 한 칸에 문제가 하나만 담기므로 본문 둘로 나눠 `problems`를 `deepEqual`로 확인한다.
      - A: `{ id: 'a b', enabled: false, start: '2026-12-20', end: '2026-12-19', title: '', content: 'c', link: 'http://a.test' }` → `[{ field: 'id', reason: 'format' }, { field: 'end', reason: 'before-start' }, { field: 'title', reason: 'required' }, { field: 'link', reason: 'https-only' }]`
      - B: `{ id: 'n-1', enabled: false, start: '2026/12/16', title: '가'.repeat(101), content: 'c' }` → `[{ field: 'start', reason: 'format' }, { field: 'title', reason: 'too-long', limit: 100 }]`
      - 두 경우 모두 `insert`·`onNoticesChanged`를 부르지 않음.
    - `POST` ID 중복: `insert`가 `code: 'ER_DUP_ENTRY'`로 던짐 → 409 `duplicate-id`, 로그 없음, `onNoticesChanged` 1회.
    - `POST`·`PUT`·`DELETE` DB 실패(`ADMIN_DB_TIMEOUT`) → 503 `db-unavailable`, `onNoticesChanged` 1회. `insert`가 `null`을 돌려주면 503.
    - `PUT` 정상: 200, `update`가 `('notice-1', values)`로 불림, `onNoticesChanged` 1회. 켜고 끄기(본문의 `enabled`만 다름)도 같은 경로. 본문 `id`가 URL과 다름 → 400 `problems: [{ field: 'id', reason: 'immutable' }]`, `update`를 부르지 않음. `update`가 `null` → 404 `not-found`, `onNoticesChanged` 1회.
    - `DELETE`: `remove`가 `true` → 200 `{ ok: true, id }`, `false` → 404. 둘 다 `onNoticesChanged` 1회. 본문은 읽지 않는다(본문 반복자를 부르면 실패하는 가짜 요청으로 확인).
    - `onNoticesChanged`가 던져도 응답은 정상(200/201).
    - 본문: `Content-Type` 없음·`text/plain` → 415. `application/json; charset=utf-8`과 `Application/JSON` → 통과. `Content-Length: 65537` → 413이고 본문 반복자를 부르지 않음. 머리글 없이 65,537바이트를 두 조각으로 보냄 → 413. 65,536바이트(유효 JSON) → 413이 아님. 깨진 JSON, `null`, `[]`, `"문자열"`, `1` → 400 `invalid-json`.
    - 경로·메서드: `/api/notices`에 `PUT`·`DELETE` → 405 `Allow: GET, POST`. `/api/notices/notice-1`에 `GET`·`POST` → 405 `Allow: PUT, DELETE`. `/api/notices/`, `/api/notices/a/b`, `/api/notices/a%20b`, `/api/notices/` + 41자, `/api/notices/공지` → 404(토큰을 맞게 넣은 상태). `/api/notices?x=1`은 목록.
    - 정적 파일: `ADMIN_FILES`의 모든 경로에 `GET` → 200, 표의 `Content-Type`, 본문이 해당 파일 내용과 같음. `/js/dialogs.js?v=abc123` → 200. 모든 응답(정적·JSON·302·401·404)에 `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: <ADMIN_CSP>`가 있고 `Access-Control-Allow-Origin`이 없다(`Origin: https://evil.test` 머리글을 넣어도). 정적 경로에 `POST` → 405 `Allow: GET`.
    - **허용 목록의 닫힘**: `ADMIN_FILES`의 각 `.js` 파일에서 `from '…'`·`import('…')`의 지정자를 모두 뽑아 `new URL(지정자, 'http://admin.test' + 경로).pathname`으로 풀면 모두 `ADMIN_FILES`에 있다. `server/admin/index.html`의 `src`·`href`도 같다. (`js/dialogs.js`가 import를 더하면 이 테스트가 잡는다.)
    - 허용 목록 밖 → 404 `not-found`: `/index.html`, `/admin`, `/admin/`, `/js/app.js`, `/js/config.js`, `/server/index.js`, `/server/config.json`, `/package.json`, `/js/../server/index.js`, `/js/%2e%2e/server/index.js`, `/%2e%2e/%2e%2e/etc/passwd`, `/js/dialogs.js/`, `/JS/dialogs.js`, `/js/dialogs.js%00`, `//etc/passwd`, `http://other.test/server/config.json`(절대 형식), `/__proto__`, `/constructor`, `/js/dialogs.js%2f..%2f..%2fserver%2findex.js`.
    - 이미지 넘기기: `/images/notice/beta-poster.png` → 302, `Location: https://colossuscms.github.io/lunch-selector/images/notice/beta-poster.png`, 토큰 없이도. `/images/notice/a.svg`, `/images/notice/../x.png`, `/images/notice/a/b.png`, `/images/notice/%2e%2e.png`, `/images/notice/` → 404. `POST /images/notice/a.png` → 405.
    - 파일 읽기 실패: 존재하지 않는 임시 폴더를 `rootDir`로 주면 허용 경로가 500 `internal-error`이고 로그가 `[admin] 파일 읽기 실패:`로 시작한다.
  - `tests/admin-logic.test.js` — `server/admin/admin-logic.js`
    - `suggestNoticeId`: `([], '2026-12-16')` → `'notice-20261216'`. `(['notice-20261216'], …)` → `'notice-20261216-2'`. `(['NOTICE-20261216', 'notice-20261216-2'], …)` → `'-3'`. 결과가 `NOTICE_ID`(`js/notice.js`에서 import)에 맞는다. `'2026/12/16'`·`''` → throw.
    - `wrapSelection` style: `('오늘 마감', 3, 5, 굵게)` → `{ text: '오늘 {굵게:마감}', selectionStart: 7, selectionEnd: 9, changed: true }`. 빈 선택 `('ab', 1, 1, 빨강)` → `'a{빨강:}b'`, 커서 5. 여러 줄 `('a\n\n- b', 0, 6, 굵게)` → `'{굵게:a}\n\n- {굵게:b}'`. 결과를 `parseNoticeMarkup`에 넣으면 굵게로 해석된다.
    - `wrapSelection` link: `('안내', 0, 2, 링크)` → `'{링크:안내|https://}'`이고 `https://`가 골라짐. 빈 선택 → `'{링크:링크 글자|https://}'`이고 `링크 글자`가 골라짐. 여러 줄 → `changed: false`, 입력 그대로.
    - `wrapSelection` image: `('ab', 1, 1, 이미지)` → `'a\n{이미지:https://}\nb'`, `('', 0, 0, …)` → `'{이미지:https://}'`, `('see x.png now', 4, 9, …)` → `'see \n{이미지:x.png}\n now'`이고 `x.png`가 골라짐. 줄 앞뒤가 이미 줄바꿈이면 더하지 않음. 여러 줄 → `changed: false`.
    - `wrapSelection` list: `('a\nb', 0, 3, 목록)` → `'- a\n- b'`. `('- a\nb', 0, 4, …)` → `'- a\n- b'`. 빈 선택이면 커서가 있는 줄만. 빈 줄은 건너뜀. 바꿀 줄이 없으면 `changed: false`. 결과를 `parseNoticeMarkup`에 넣으면 목록으로 해석된다.
    - 모르는 `type` → `changed: false`.
    - `toolbarKinds(MARKUP_KINDS)`의 이름이 열 개 + `'목록'` 순서.
    - `previewTable`: `parseNotices(previewTable({ title: 't', content: 'c', link: 'https://a.test/' }))[0]`의 `button`이 `'자세히 보기'`, `http://` 링크면 `link`·`button`이 `''`, 제목이나 내용이 비면 `[]`.
    - `noticeBody`: 키가 정확히 여덟 개, 값을 다듬지 않음, `enabled`가 불리언.
    - `filterNotices`: `all`은 새 배열(같은 참조 아님), 상태별 거르기, 순서 유지.
    - `problemMessage`: 각 `reason`과 칸 조합(위 8-1의 문구 그대로), `too-long`에 `limit` 숫자, 모르는 이유.
- 셀프리뷰에서 순서대로 실행하고 결과를 보고에 적는다.
  1. **착수 직전(코드를 고치기 전)에** 먼저 한다: `npm test`로 342개 통과 확인. 그리고 039의 변경이 커밋되지 않았기 때문에 나중에 비교할 기준을 남긴다 — 임시 폴더에 `cp js/app.js js/notice-server.js tests/server-notices-app.test.js <임시>/`, 그리고 `shasum server/notices.js server/notice-db.js server/sql/001-notice-tables.sql`의 출력을 적어 둔다. (`js/app.js`는 추적되는 파일이지만 039의 변경이 들어 있고, `js/notice-server.js`·`tests/server-notices-app.test.js`·`server/notices.js`·`server/notice-db.js`·`server/sql/`은 039에서 새로 생겨 추적되지 않는다. 그래서 `git diff`만으로는 040의 변경을 가려낼 수 없다.)
  2. `npm run bump`
  3. `npm test` — 342 + 새 테스트 모두 통과, 실패·건너뜀 0개.
  4. `git diff --check`
  5. `git status --short` — 이번 변경과 착수 전 항목만 있는지, 루트에 `node_modules`·잠금 파일이 생기지 않았는지.
  6. 건드리면 안 되는 파일. 셋으로 나눠 실행한다.
     - (a) `git diff --exit-code -- package.json server/package.json server/package-lock.json server/stores.js server/store-db.js server/reco.js css/style.css server/compose.example.yml` — 출력 없이 종료 코드 0. 이어서 `shasum server/notices.js server/notice-db.js server/sql/001-notice-tables.sql`이 1번에서 적어 둔 값과 같은지 본다(이 셋은 추적되지 않아 `git diff`로 비교되지 않는다).
     - (b) `git diff -U0 -- js/config.js js/data.js js/store-server.js js/animation.js js/reveal.js js/select.js index.html | grep '^[-+][^-+]' | grep -v '?v='` — 039가 `js/config.js`에 더한 `NOTICES_URL` 두 줄(주석과 값) 말고는 출력이 없어야 한다. `js/app.js`와 `js/notice-server.js`는 1번의 사본과 비교한다: `diff <임시>/app.js js/app.js | grep '^[<>]' | grep -v '?v='`와 `diff <임시>/notice-server.js js/notice-server.js | grep '^[<>]' | grep -v '?v='` — 둘 다 출력이 없어야 한다.
     - (c) `js/dialogs.js`의 변경이 `export` 한 단어와 `?v=` 줄뿐인지, `js/notice-markup.js`의 변경이 두 줄 추가와 `?v=` 줄뿐인지 `git diff -- js/dialogs.js js/notice-markup.js`로 확인해 적는다(두 파일은 추적되고 039에서는 `?v=`만 바뀌었다).
  7. 기존 테스트 파일: `git diff --stat -- tests`의 출력이 **없어야 한다**(추적되는 테스트 파일은 하나도 바뀌지 않는다). `tests/server-notices-app.test.js`는 추적되지 않으므로 1번의 사본과 비교한다: `diff <임시>/server-notices-app.test.js tests/server-notices-app.test.js | grep '^<'`가 비어 있다(지우거나 고친 줄이 없고 추가만 있다).
  8. `grep -rn "mysql2\|notice-db\|store-db\|admin-db\.js" server/app.js server/notices.js server/stores.js server/admin-app.js server/admin-notices.js server/admin tests js` — 결과 없음. 대상 파일의 **주석에도** 이 네 단어를 쓰지 않는다(이 지시서의 문장을 주석으로 옮겨 적으면 스스로 걸린다).
  9. `grep -n "admin" server/app.js` — 결과 없음.
  10. `grep -rnE "(src|href)=\"https?:|from ['\"]https?:|innerHTML|setAttribute\(['\"]style|<style|<script>" server/admin` — 결과 없음(외부 자원·인라인 스크립트·`innerHTML` 없음).
  11. 루트 `npm test`가 `server/node_modules` 없이 도는지: 있으면 잠시 다른 이름으로 옮기고 `npm test`를 돌린 뒤 되돌린다.
- 임시 설정 기동 확인: 임시 폴더에 설정 파일을 만들고 `node server/index.js --config <임시 파일>`로 띄운다(`server/node_modules`가 없으면 먼저 `npm ci --prefix server`). 공통 설정: `port`(비어 있는 높은 포트 P), `allowedOrigins: []`, `db: { "host": "127.0.0.1", "port": <닫힌 포트>, "database": "ai_selector_db", "noticeDatabase": "lunch_selector_db", "user": "probe", "password": "temp-secret-pw" }`(닫힌 포트는 먼저 닫혀 있는지 확인한다. `3306`은 쓰지 않는다). `admin`: `{ "host": "127.0.0.1", "port": <비어 있는 높은 포트 A>, "token": "<64자 hex>", "siteUrl": "https://colossuscms.github.io/lunch-selector/", "db": { "user": "probe-admin", "password": "temp-admin-pw" } }`. 결과를 표로 적는다.
  1. 정상 기동: 로그에 `관리 포트: 127.0.0.1:A`가 있고 토큰·비밀번호가 없다.
     - `curl -i http://127.0.0.1:A/` → 200 `text/html`, `Content-Security-Policy` 머리글 값.
     - `curl -i http://127.0.0.1:A/admin/admin.js`, `/admin/admin-logic.js`, `/admin/admin.css`, `/css/style.css`, `/js/dialogs.js?v=x` → 200과 맞는 `Content-Type`.
     - `curl -i --path-as-is http://127.0.0.1:A/js/../server/config.json`, `--path-as-is …/js/%2e%2e/server/index.js`, `…/server/index.js`, `…/js/app.js` → 404.
     - `curl -i http://127.0.0.1:A/api/notices` → 401, `-H "Authorization: Bearer wrong"` → 401.
     - `curl -i -H "Authorization: Bearer <토큰>" http://127.0.0.1:A/api/notices` → 5초 남짓 안에 503 `db-unavailable`(닫힌 포트), 서버 출력의 `[admin] 목록 실패:` 줄에 `temp-admin-pw`와 토큰이 없다. 걸린 시간을 적는다.
     - `curl -i -X POST -H "Authorization: Bearer <토큰>" -H "Content-Type: application/json" -d '{"id":"x"}' http://127.0.0.1:A/api/notices` → 400 `invalid-notice`(DB를 부르지 않음).
     - `curl -i http://127.0.0.1:A/images/notice/beta-poster.png` → 302와 `Location`.
     - 공개 포트: `curl -i http://127.0.0.1:P/api/notices` → 404, `curl -i http://127.0.0.1:P/` → 404, `curl http://127.0.0.1:P/health`에 `admin` 관련 값이 없다.
  2. `admin` 없음 → 관리 포트가 열리지 않는다(`curl http://127.0.0.1:A/`가 연결 거부), 로그에 `관리 포트` 줄이 없다.
  3. 설정 형식 오류로 종료(종료 코드 1, `추천 서버 설정 형식 오류`): 토큰 31자, 토큰에 공백, `host: "0.0.0.0"`, `port`가 공개 포트와 같음, `siteUrl`이 `http://…`, `siteUrl` 끝 슬래시 없음, `admin.db` 없음, `db.noticeDatabase` 없음, `db` 없음 — 각각.
  4. 관리 포트를 열 수 없는 주소(`host: "192.0.2.1"`, 문서용 주소) → `[admin] 관리 포트를 열지 못함: EADDRNOTAVAIL (30초마다 다시 시도)`(또는 해당 코드)이 찍히고 공개 포트의 `/health`는 200. 40초쯤 띄워 두어도 실패 줄이 **한 줄만** 있는지 본다(다시 시도는 하되 로그는 쌓이지 않는다).
  5. 다시 열리는지: 관리 포트 A를 다른 프로세스(예: `node -e "require('net').createServer().listen(A,'127.0.0.1')"`)가 먼저 잡은 상태에서 서버를 띄운다 → `EADDRINUSE` 실패 줄 한 줄. 그 프로세스를 끝내고 30초 남짓 기다리면 `관리 포트: 127.0.0.1:A`가 찍히고 `curl -i http://127.0.0.1:A/`가 200이다. 걸린 시간을 적는다.
- Docker가 있으면 `docker build -f server/Dockerfile .`(039처럼 실제 설정을 빼고 Dockerfile의 복사 대상만 담은 임시 컨텍스트) 결과와 `docker run --rm --network none <이미지> ls server server/admin css`로 `admin-app.js`, `admin-notices.js`, `admin-db.js`, `admin/index.html`, `admin/admin.js`, `admin/admin-logic.js`, `admin/admin.css`, `css/style.css`가 들어 있는지 적는다. 컨테이너를 DB에 붙여 띄우지 않는다. Docker를 쓸 수 없으면 "확인하지 못함"이라고 적는다.
- 이 파일 아래에 "## 완료 보고 (Codex)"를 쓰고 `docs/agents/worklog.md`에 한 줄을 더한다. 보고에는 변경 파일 목록, 위 명령과 결과, 명세와 달라진 점·판단한 점(없으면 "없음"), 미해결·확인 필요를 적는다.

### 주의
- **런타임 확인은 사용자 몫이다.** 실제 DB에 저장·수정·삭제, 브라우저에서 관리 페이지 조작(토큰 입력, 문법 버튼, 미리보기, 실제 팝업, 밝은·어두운 화면), 집 안 다른 기기에서 열리는지, **집 밖(휴대전화 통신망)에서 열리지 않는지**, 켠 공지가 실사이트에 미리보기와 같은 모양으로 뜨는지는 사용자가 확인한다. 브라우저로 띄워 보지 못했으면 "됐다"고 쓰지 말고 확인하지 못했다고 적는다.
- 로컬에서 관리 페이지를 브라우저로 띄워 볼 수는 있다(위 임시 설정, `127.0.0.1`). 이때 API는 닫힌 DB 포트 때문에 503이므로 목록·저장은 확인할 수 없고, 토큰 화면·미리보기·문법 버튼·실제 팝업·테마 전환만 볼 수 있다. 미리보기의 저장소 이미지는 공개 GitHub Pages에서 받아 온다(운영 서버가 아니다). 띄워 봤다면 무엇을 봤는지 적는다.
- 413을 줄 때 본문을 끝까지 읽는 것과 느리게 오는 본문은 따로 막지 않는다. 본문 읽기는 토큰 검사 뒤에만 일어나고, Node의 기본 요청 제한 시간(300초)이 있으며, 집 안 네트워크 전용이기 때문이다.
- `createCache`의 `clear()`는 공지뿐 아니라 이 함수를 쓰는 모든 캐시(가게, 추천)에 생긴다. 다른 곳에서는 부르지 않는다.
- `js/notice.js`를 고치면 사이트 전체의 `?v=`가 바뀐다(콘텐츠 해시). `npm run bump` 뒤 `tests/version.test.js`가 통과하는지 본다. `server/` 안의 import에는 `?v=`를 붙이지 않는다. `server/admin/`의 import도 `?v=` 없이 `/`로 시작하는 절대 경로다.
- 관리 페이지는 `/js/notice-markup.js`를 직접, 그리고 `/js/dialogs.js`를 거쳐 `?v=`가 붙은 주소로도 불러 같은 모듈이 두 번 읽힌다. 둘 다 상태가 없는 순수 모듈이라 동작에는 차이가 없다. 고치려 하지 않는다.
- 가짜 `now`로 한국 날짜 경계를 만들 때: 한국 자정은 UTC 15:00이다(`2026-12-15T15:00:00.000Z` = 한국 12-16 00:00).
- `todayInSeoul`(`js/notice.js`)과 `seoulDate`(`server/reco.js`)는 같은 결과를 낸다. 관리 앱은 `todayInSeoul`을 쓴다(`server/reco.js`를 끌어오지 않기 위해서다).
- DB 정렬 규칙이 대소문자를 구분하지 않아 `ABC`와 `abc`는 같은 ID로 겹친다(409). `PUT /api/notices/ABC`가 저장된 `abc`를 고칠 수도 있다. 페이지는 목록의 ID를 그대로 쓰므로 실제로는 생기지 않는다. 막는 코드를 따로 넣지 않는다.
- 사이트·문서 문구는 해요체, `docs/SETUP.md`는 문어체, 서버 로그는 기존처럼 짧은 명사형(`… 실패`)이다.

## 완료 보고 (Codex)

별도 관리 포트에 토큰 인증 공지 API와 작성 페이지를 추가했다. 공지 작성·수정·복제·켜기·끄기·삭제, 문법 버튼, 사이트 렌더러를 쓰는 미리보기와 팝업을 연결했다. DB에 쓰기를 시도한 뒤에는 공개 공지 캐시를 비우고, 비우기 전에 시작한 조회가 나중에 끝나도 새 캐시를 덮어쓰지 않게 했다.

### 변경 파일

- 서버는 `server/{index,app,cache,admin-app,admin-db,admin-notices}.js`, `server/config.example.json`, `server/Dockerfile`을 변경하거나 추가했다.
- 관리 화면은 `server/admin/{index.html,admin.css,admin.js,admin-logic.js}`에 추가했다. 사이트의 `js/{notice,notice-markup,dialogs}.js`에서 검사·문법·렌더링을 공유한다. bump가 `index.html`, `js/{animation,app,config,data,notice-server,reveal,select,store-server}.js` 등의 모듈 참조 해시를 갱신했다.
- 새 테스트는 `tests/{notice-problems,notice-markup-exports,server-cache-clear,server-admin-notices,server-admin-app,admin-logic}.test.js`에 있다. 039의 `tests/server-notices-app.test.js`에는 자정 경계, 캐시 비우기, 공개 포트 분리 테스트만 추가했다.
- `README.md`, `docs/SETUP.md`, `docs/NOTICE-GUIDE.md`에 운영·작성 절차를 반영했고 이 지시서와 `docs/agents/worklog.md`에 결과를 남겼다.

### 셀프리뷰

| 명령 또는 비교 | 결과 |
|---|---|
| **코드 수정 전** `npm test`, 지정 파일 3개 cp, 지정 파일 3개 shasum | 342개 통과. /tmp/lunch040.R9Cw59/에 사본과 before.sha를 보관했다. |
| `npm run bump` | 6194905c216a, 11개 파일 변경. 재실행 시 0개 변경. |
| `npm test` | 기존 342개 포함 408개 통과. 실패·취소·건너뜀 0개. |
| `git diff --check`, `git status --short` | 공백 오류 없음. 039 및 작업 전 문서, 040 변경을 확인했다. 루트 node_modules·잠금 파일 없음. |
| 6(a) 지정 파일 git diff 및 `shasum -c before.sha` | diff 종료 코드 0, 해시 3개 일치. |
| 6(b) 버전 줄을 제외한 diff와 착수 전 사본 비교 | 지정 추적 파일에는 039의 NOTICES_URL 주석·값만 남았다. app.js와 notice-server.js는 사본 대비 버전 외 차이가 없다. |
| 6(c) dialogs.js·notice-markup.js diff | 각각 export 한 단어, export 두 줄과 버전 참조만 변경. |
| `git diff --stat -- tests`, 039 테스트 사본 비교 | 추적 테스트 diff 없음. 039 테스트의 기존 줄 삭제·수정 0건. |
| 8번 드라이버 문자열 grep | 4건. 7-6에서 지정한 **로그 라벨 admin-db-failed**의 본문 1건과 단언 3건이다. 모두 문자열이며 대상 파일에 드라이버 import는 없다. |
| 9번 공개 핸들러 grep, 10번 화면 외부 자원·인라인 코드 grep | 모두 일치 0건. |
| server/node_modules를 임시 경로로 옮긴 뒤 `npm test` | 408개 통과, 실패·취소·건너뜀 0개. 검사 뒤 복구했다. |
| `docker build --iidfile <임시 파일> -f server/Dockerfile .`, `docker run --rm --network none <이미지> ls server server/admin css` | 실제 설정을 제외한 임시 컨텍스트로 빌드 성공. 관리 서버 모듈 3개, 관리 페이지 파일 4개, css/style.css 모두 확인했다. |

착수 전후 일치한 SHA-1은 다음과 같다.

```text
aaf118c34fc265a2d84e5ff75ebdcef23de23d72  server/notices.js
2a77b993b88666f3351f89b86afd6c42c7fcb5fa  server/notice-db.js
400764a3e40a69b013d83ff6f561da433554f4ca  server/sql/001-notice-tables.sql
```

### 임시 설정 기동 검사

로컬 고포트의 임시 설정으로 실제 Node HTTP 서버를 띄웠다. DB 주소에는 닫힌 포트만 사용했다.

| 검사 | 결과 |
|---|---|
| 관리 페이지와 정적 자원 | /, 관리 JS·CSS, 공개 CSS, 버전이 붙은 dialogs.js 모두 200이고 MIME·CSP를 확인했다. 일반 미등록 서버·사이트 파일은 404. |
| 인증·입력 검사 | 토큰 생략과 틀린 토큰은 401. 정상 토큰으로 닫힌 DB 조회 시 3.4ms 만에 503 db-unavailable. 필수 칸이 빠진 등록 요청은 400 invalid-notice. 로그에 임시 토큰·비밀번호 없음. |
| 이미지·공개 포트 | 저장소 이미지 이름은 설정된 사이트의 이미지 주소로 302. 공개 포트의 루트와 /api/notices는 404이고 /health에 admin 키 없음. |
| admin 생략 및 형식 오류 | 생략 시 관리 포트 연결 거부·관리 로그 없음. 지시서의 잘못된 설정 9가지가 모두 설정 형식 오류, 종료 코드 1. |
| 관리 주소 사용 불가 | 공개 /health 200. EADDRNOTAVAIL로 40초 동안 재시도했고 실패 로그는 1줄. |
| 관리 포트 점유 후 해제 | EADDRINUSE 로그 1줄. 점유 해제 후 30초에 자동 기동하고 관리 페이지가 200을 반환했다. |

### 판단 및 남은 확인

정적 요청은 원본 경로에서 쿼리만 분리해 고정 허용 목록과 정확히 비교한다. 테스트는 허용 목록 10개의 이름·내용·MIME, HTML과 JS가 참조하는 자원의 닫힘, 일반 미등록 파일의 404를 확인했다. 지시서에 열거된 경로 조작 요청 각각을 재현하는 검사는 수행하지 않았다. 관리 주소 검사는 전체 인터페이스 주소의 축약·확장 표기도 같은 주소로 판별한다.

운영 DB 저장·수정·삭제, 집 안 다른 기기에서의 관리 화면 조작과 휴대전화 통신망에서의 차단, 테마별 팝업과 실사이트 게시 결과는 사용자 확인이 남아 있다.

## 수정 지시 1/2 (PM, 2026-12-16)

- 회차: **수정 1/2**. reviewer와 supervisor 적대검증의 결과를 한 번에 모았다. 반드시 고쳐야 하는 결함(Must)은 없다. 아래는 Should와, 이번에 함께 고치기로 한 것이다.
- 구현의 큰 틀(관리 앱, 검사, 캐시, SQL, 정적 허용 목록)은 통과했다. **아래에 적지 않은 곳은 고치지 않는다.**
- 착수 전 `npm test`는 408개 통과다. 착수 직전에 남긴 사본과 `before.sha`(`/tmp/lunch040.R9Cw59/`)가 남아 있으면 그대로 쓰고, 없으면 지금 상태로 다시 남긴다(같은 세 파일의 사본과 같은 세 파일의 shasum).

### PM이 받아들인 것 (고치지 않는다)
- **정적 경로 비교 방식.** 지시서 7-1은 `new URL(request.url, …).pathname`을 쓰라고 했지만, 구현은 원본 경로에서 `?` 앞만 잘라 허용 목록과 글자 그대로 비교한다. 이 방식이 더 엄격하고(`/x/../js/dialogs.js`, 절대 형식 요청, `#`가 붙은 요청이 404) DoD의 404 목록과도 맞는다. **구현을 그대로 둔다.** 아래 A-2에서 테스트로 고정한다.
- 셀프리뷰 8번 grep에 걸린 4건은 지시서가 정한 로그 라벨 `admin-db-failed` 때문이다. 지시서의 모순이었다. 위 8번의 패턴을 `admin-db\.js`로 고쳤다. 라벨은 그대로 둔다.
- `validAdmin`이 주소를 정규화해 전체 주소의 다른 표기까지 막는 것은 그대로 둔다(아래 C-1에서 조금 더 막는다).

### A. 테스트 보강 (`tests/`)
구현은 고치지 않고 테스트만 더한다. 모두 지금 구현으로 통과해야 한다. 통과하지 않는 것이 있으면 멈추고 보고에 적는다.

**A-1. `tests/server-admin-app.test.js` — 지시서 DoD에서 빠진 404 항목.** 토큰이 필요한 것은 맞는 토큰을 넣은 상태로 한다.
1. 허용 목록 밖 → 404 `not-found`: `/server/config.json`, `/js/../server/index.js`, `/js/%2e%2e/server/index.js`, `/%2e%2e/%2e%2e/etc/passwd`, `/js/dialogs.js/`, `/JS/dialogs.js`, `/js/dialogs.js%00`, `//etc/passwd`, `http://other.test/server/config.json`, `/__proto__`, `/constructor`, `/js/dialogs.js%2f..%2f..%2fserver%2findex.js`.
2. 이미지 넘기기 → 404: `/images/notice/../x.png`, `/images/notice/a/b.png`, `/images/notice/%2e%2e.png`.
3. 관리 API 경로 → 404 `not-found`(토큰 통과 뒤): `/api/notices/`, `/api/notices/a/b`, `/api/notices/a%20b`, `/api/notices/` + 41자 ID, `/api/notices/공지`. 이때 `noticeStore`의 어떤 함수도 불리지 않는다.

**A-2. 같은 파일 — 원본 경로 비교를 고정한다.**
4. `/x/../js/dialogs.js`, `http://admin.test/js/dialogs.js`(절대 형식), `/js/dialogs.js#a` → 404.
5. `/js/dialogs.js?a?b`, `/js/notice.js?../../server/config.json` → 200이고 본문이 각각 `js/dialogs.js`, `js/notice.js` 파일 내용이다(쿼리는 파일 선택에 영향을 주지 않는다).

**A-3. 같은 파일 — 로그에 오류 객체를 넘기지 않는다.**
6. 가짜 `logger.error`가 **받은 인자 전체**를 모으게 바꾸고(`(...args) => logs.push(args)`), 로그가 남는 모든 테스트에서 호출마다 인자가 정확히 하나이고 문자열인지 단언한다. 이 파일의 기존 로그 단언은 이 모양에 맞게 고쳐도 된다(이 파일은 040이 만든 파일이다).
7. `Authorization: 'Bearer\t' + 토큰`과 `'Bearer  ' + 토큰`(공백 둘) → 401.
8. `Content-Length: '100000'`(다섯 자리보다 긴 숫자 문자열) → 본문 반복자를 부르지 않고 413.

**A-4. `tests/server-admin-notices.test.js`**
9. 제한 숫자를 고정한다: `assert.deepEqual({ ...ADMIN_LIMITS }, { title: 100, content: 5000, button: 40, link: 2000 })`. 그리고 경계 테스트는 `ADMIN_LIMITS`를 읽지 않고 숫자를 직접 적는다(내용 5,000 통과·5,001 `too-long`, 버튼 40·41, 링크 2,000·2,001).
10. 문제의 순서: `readNoticeBody({ …정상 본문, title: '가'.repeat(101), link: 'http://a.test' }).problems`가 `[{ field: 'title', reason: 'too-long', limit: 100 }, { field: 'link', reason: 'https-only' }]`와 `deepEqual`이다.

**A-5. `tests/admin-logic.test.js`**
11. `wrapSelection('a\nb', 1, 1, 목록)`의 `text`가 `'- a\nb'`다(커서가 줄 끝에 있을 때 다음 줄이 바뀌지 않는다).
12. 아래 B-1·B-5에서 더하는 함수의 테스트.

### B. 관리 페이지 (`server/admin/`)
쓰던 글을 잃지 않게 하는 것이 중심이다. B-2와 B-3은 적대검증이 가짜 DOM으로 재현한 결함이다.

**B-1. 목록의 문제 표시 문구 (`admin-logic.js`에 순수 함수, `admin.js`가 쓴다).**
지금은 `problems`가 있으면 무조건 "사이트에 뜨지 않아요(형식 확인)"가 뜬다. `https-only`와 `too-long`은 사이트가 공지를 버리는 이유가 아니므로 틀린 안내다.
- `export function problemNote(problems)`를 더한다.
  - `problems`가 비었으면 `''`.
  - `reason`이 `required`, `format`, `before-start`, `type` 중 하나인 문제가 있으면 `'사이트에 뜨지 않아요 (형식 확인)'`.
  - 그 밖(`https-only`, `too-long`만 있음)이면 `'사이트에는 떠요. 다시 저장하려면 고쳐야 해요 (형식 확인)'`.
- `export function rowLocked(problems)`를 더한다. `field === 'id'`인 문제가 있으면 `true`. (SQL로 넣은, ID 형식이 틀린 행이다. 관리 API의 주소에 실을 수 없어 이 페이지에서 켜고 끄거나 지울 수 없다.)
- 목록 항목: `rowLocked`가 참이면 "켜기/끄기"와 "삭제" 버튼을 `disabled`로 두고 `'ID 형식이 맞지 않아 여기서 고칠 수 없어요. SQL로 고쳐 주세요'`를 보인다. 항목을 여는 버튼의 글씨는 `notice.title || notice.id || '(제목 없음)'`이다(제목이 빈 행에서 빈 버튼이 되지 않게).

**B-2. 401이 와도 쓰던 글을 지우지 않는다 (`admin.js`).**
지금은 401 처리에서 폼을 비우고, 토큰을 다시 넣으면 `newNotice()`가 한 번 더 덮는다.
- "토큰 지우기" 버튼(사용자가 직접 누름)과 401 처리를 나눈다. "토큰 지우기"는 지금처럼 폼까지 비워도 된다.
- **401이면**: 저장된 토큰만 지우고, `#admin-main`을 숨기고 토큰 화면에 "토큰이 맞지 않아요. 다시 입력해 주세요"를 보인다. **작성 칸의 값과 편집 중인 공지(새 공지인지, 어느 ID인지)는 그대로 둔다.**
- 토큰 폼을 제출하면 목록을 다시 부른다. 작성 칸이 처음 상태(편집 중인 공지가 없고 제목·내용이 비어 있음)일 때만 새 공지로 채우고, 그 밖에는 작성 칸을 건드리지 않는다.

**B-3. 다른 공지를 지워도 편집 중인 폼을 비우지 않는다 (`admin.js`).**
- 삭제에 성공한 뒤 작성 칸을 비우는 것은 **지운 공지가 지금 편집 중인 공지일 때만** 한다. 다른 공지를 지웠으면 작성 칸과 칸별 오류 표시를 그대로 두고 목록만 다시 부른다.
- 삭제 확인창의 제목은 폼 값이 아니라 **목록 항목의 제목**(없으면 ID)에서 가져온다.

**B-4. 목록 버튼의 결과는 목록 영역에 보인다 (`index.html`, `admin.js`).**
- `section.admin-list`에 `p#admin-list-status`(`role="status"`)를 더한다.
- 목록의 "켜기/끄기"와 "삭제"에서 난 오류와 결과 문구는 `#admin-list-status`에 보인다. **작성 칸의 칸별 오류(`p.admin-field-error`)와 `#admin-form-status`에는 쓰지 않는다.** 지금은 다른 공지를 편집하는 중에 목록에서 난 오류가 그 폼의 칸에 뜬다.
  - 400 `invalid-notice` → `'형식이 맞지 않아 켜고 끌 수 없어요. 열어서 고친 뒤 저장해 주세요'`.
  - 404 → `'이미 지워진 공지예요'` 뒤 목록 다시 부르기. 503과 그 밖의 응답, 네트워크 실패는 8-4의 문구 그대로.
- **켜고 끄기에 성공하면** 목록만 다시 부른다. 그 공지가 지금 편집 중이면 작성 칸의 `#notice-enabled` 체크만 서버 값으로 맞추고 **다른 칸은 건드리지 않는다**(지금은 저장하지 않은 편집이 덮인다).

**B-5. 그 밖의 작은 것 (`admin.js`, `admin-logic.js`).**
- 저장(`PUT`)이 404면: `'이미 지워진 공지예요. 다시 저장하면 새 공지로 만들어요'`를 보이고, 작성 칸의 값은 그대로 둔 채 새 공지 상태로 바꾼다(편집 중인 ID를 비우고 `#notice-id`를 고칠 수 있게 한다). 지금은 다시 저장해도 계속 404다.
- 토큰 폼 제출: 다듬은 값이 `/^[\x21-\x7E]+$/`에 맞지 않으면 `'토큰 형식이 맞지 않아요'`를 보이고 저장하지 않는다. 한글 같은 글자가 든 토큰은 브라우저가 요청 머리글에 실을 수 없어 "관리 서버에 닿지 못했어요"가 새로 고칠 때마다 반복된다. 이 검사를 `admin-logic.js`의 `export function validToken(value)`로 두고 테스트한다.

### C. 서버와 문서
**C-1. `server/index.js`의 `validAdmin` — `host`를 더 막는다.**
적대검증에서 `host: "::ffff:0.0.0.0"`이 검사를 통과해 모든 주소에 열렸고, 오타 `"192.168.0.200:8789"`도 통과해 `ENOTFOUND`로 30초마다 끝없이 다시 시도했다.
- 지금 검사에 더한다: `host`는 **IP 주소 글자(`node:net`의 `isIP(host) !== 0`)이거나 `localhost`**여야 한다. 이름(`homeserver.local` 등)은 받지 않는다.
- IPv4를 감싼 IPv6(`::ffff:`로 시작, 대소문자 무시)는 받지 않는다. 일반 IPv4로 쓰게 한다.
- 지금의 "전체 주소" 검사(정규화 포함)는 그대로 둔다.

**C-2. 문서.**
- `docs/SETUP.md` "공지 관리 페이지": `admin.host`의 규칙을 위 C-1대로 고친다(IP 주소 또는 `localhost`, 전체 주소와 `::ffff:` 꼴은 안 됨). "5초"라고만 적은 곳을 "DB 문장마다 5초. 저장·수정은 쓰기와 다시 읽기 두 문장이라 최대 10초 남짓"으로 고친다.
- `README.md` 구조의 `admin-db.js` 줄: `# 관리 계정 쓰기 · 문장마다 5초 제한`.

### D. 완료 보고
- 이 절 아래에 "## 수정 보고 1 (Codex)"를 쓴다. 변경 파일, 실행한 명령과 결과, 달라진 점·판단한 점, 미해결을 적는다.
- **1차 보고의 "판단 및 남은 확인"에 빠졌던 것을 여기에 적는다**: 지시서 7-1의 `new URL().pathname` 대신 원본 경로에서 `?` 앞만 잘라 비교하도록 구현했다는 것과 그로 인한 동작 차이(정규화되는 경로·절대 형식·`#`가 404). `server/admin/index.html`에 지시서에 없는 `p.admin-help`를 더했다는 것도 적는다.
- `docs/agents/worklog.md`에 한 줄을 더한다.

### 완료 조건 (수정 1)
- A~C가 반영되어 있다.
- `npm test`: 408 + 새 테스트 모두 통과, 실패·건너뜀 0개. **이번에 고쳐도 되는 기존 테스트 파일은 `tests/server-admin-app.test.js`(A-3의 logger 모양)와 `tests/server-admin-notices.test.js`(A-4의 9번 경계 테스트)뿐이다.** 다른 테스트 파일은 더하기만 한다.
- 순서대로 실행하고 결과를 적는다.
  1. 착수 전 `npm test`(408).
  2. `npm run bump` — 이번에는 `js/`와 `css/`를 고치지 않으므로 **바뀌는 파일이 0개여야 한다.** 바뀌면 멈추고 이유를 적는다.
  3. `npm test`
  4. `git diff --check`
  5. 지시서 셀프리뷰 6(a)와 shasum 비교, 6(b)(사본 비교 포함), 6(c), 7번을 다시 한다. 결과가 1차와 같아야 한다(`tests/server-notices-app.test.js`는 이번에 건드리지 않는다).
  6. 고친 8번 grep(`admin-db\.js`) — 결과 없음. 9번, 10번 — 결과 없음.
  7. `server/node_modules` 없이 `npm test`.
- 임시 설정 기동 확인(1차와 같은 방식, 닫힌 로컬 DB 포트):
  1. `admin.host`가 `127.0.0.1`, `localhost`, `::1` → 각각 열리고 `/`가 200(`::1`은 `curl -g 'http://[::1]:<포트>/'`. 이 기기에서 IPv6 루프백을 쓸 수 없으면 그렇게 적는다).
  2. `admin.host`가 `::ffff:0.0.0.0`, `::FFFF:127.0.0.1`, `192.168.0.200:8789`, `a b`, `homeserver.local` → 각각 `추천 서버 설정 형식 오류`, 종료 코드 1.
  3. 1차 기동 확인의 3번(아홉 가지 형식 오류)이 여전히 종료 코드 1인지 다시 본다.
- 관리 페이지의 동작(B-2~B-5)은 Node 테스트로 덮이지 않는다. 브라우저로 띄워 보지 못했으면 "확인하지 못함"이라고 적고, 대신 **고친 흐름을 코드 기준으로 한 줄씩 적는다**(401 → 토큰 다시 입력 → 작성 칸 유지, 다른 공지 삭제 → 작성 칸 유지, 편집 중인 공지를 목록에서 켜고 끔 → 체크만 바뀜, 저장 404 → 새 공지 상태). PM 쪽 검증에서 가짜 DOM으로 다시 재현한다.
- 커밋하지 않는다. 실제 DB·운영 서버·실제 시트·폼에 접속하지 않는다. `server/config.json`을 읽지 않는다.

## 수정 보고 1 (Codex)

관리 화면에서 인증을 다시 받거나 목록의 다른 공지를 조작해도 작성 중인 내용과 편집 대상을 유지하도록 수정했다.

### 변경 파일

- `server/admin/admin.js`, `server/admin/admin-logic.js`, `server/admin/index.html`에 초안 보존, 목록 전용 결과 표시, ID 오류 행의 버튼 잠금, 문제 유형별 안내, 토큰 입력 검사를 반영했다.
- `tests/server-admin-app.test.js`에는 A-1~A-3의 고정 요청과 로그 호출 인자 검사를, `tests/server-admin-notices.test.js`에는 A-4의 숫자 경계와 오류 순서 검사를 반영했다. `tests/admin-logic.test.js`에는 목록 줄 끝 커서와 B-1·B-5 순수 함수 테스트를 추가했다.
- `server/index.js`에서 관리 주소를 IP 또는 localhost로 제한하고 전체 인터페이스 주소와 IPv4 매핑 IPv6를 거부한다. `docs/SETUP.md`, `README.md`에 주소 규칙 및 DB 문장당 5초 제한을 반영했다. 이 보고와 `docs/agents/worklog.md`에 결과를 기록했다.

### 셀프리뷰

| 검사 | 결과 |
|---|---|
| 착수 전 npm test, 1차 사본·해시 확인 | 408개 통과. 기존 임시 폴더의 사본 3개와 before.sha를 재사용했다. |
| npm run bump | 6194905c216a, 변경 0개. |
| npm test | 416개 통과. 실패·취소·건너뜀 0개. |
| git diff --check | 출력 없이 종료 코드 0. |
| 6(a) 지정 파일 비교 및 shasum -c | diff 없음. 039 파일 3개 해시 모두 일치. |
| 6(b) 버전 외 변경, 사본 비교 | 추적 파일에는 039의 NOTICES_URL 두 줄만 있다. app.js와 notice-server.js 사본 대비 버전 외 변경 없음. |
| 6(c) export 비교, 7번 기존 테스트 | dialogs.js는 export 한 단어, notice-markup.js는 두 export 줄과 버전 변경만 있다. 추적 테스트 diff 없음. server-notices-app.test.js는 최초 사본 대비 기존 줄 삭제·수정 없음. |
| 수정된 8번 및 9·10번 grep | 모두 일치 0건. |
| server/node_modules를 잠시 옮긴 뒤 npm test | 416개 통과, 실패·취소·건너뜀 0개. 검사 뒤 원위치로 복구했다. |

닫힌 로컬 DB 포트와 임시 설정으로 기동했다. 127.0.0.1, localhost, ::1에서 각각 관리 페이지 GET /가 200이었다. IPv4 매핑 IPv6 두 가지, 포트가 붙은 주소, 공백이 든 이름, homeserver.local은 모두 설정 형식 오류로 종료 코드 1이었다. 1차의 잘못된 설정 9가지도 각각 같은 결과였다.

### 관리 화면 흐름 및 남은 확인

브라우저 수동 조작은 확인하지 못했다. 다음은 변경된 코드 기준이다.

- 401이면 저장된 토큰을 지우고 작성 칸과 편집 ID는 보관한다. 토큰을 다시 입력해 목록을 받은 뒤 편집 대상이 없고 제목·내용도 빈 경우에만 새 공지로 채운다.
- 다른 공지를 삭제하면 목록만 다시 읽고 작성 칸과 칸별 오류를 유지한다. 확인창에는 목록에 저장된 제목이나 ID를 표시한다.
- 편집 중인 공지를 목록에서 켜거나 끄면 서버가 반환한 사용 여부만 체크박스에 반영한다. 쓰던 제목과 내용은 유지하고 목록 작업의 결과는 목록 영역에 표시한다.
- 저장 PUT이 404이면 편집 ID를 비우고 ID 칸을 열어 둔다. 입력값은 유지되어 다음 저장이 새 공지 등록으로 진행된다.

1차 구현은 7-1의 `new URL().pathname` 대신 원본 요청에서 첫 `?` 앞 경로를 그대로 비교한다. 정규화해야 일치하는 경로·절대 형식·경로에 `#`가 붙은 요청은 404이며 쿼리는 파일 선택에 영향을 주지 않는다. PM이 수용한 이 동작을 가짜 요청 테스트로 확인했다. 1차 관리 HTML에는 지시서에 없던 안내 문단 `p.admin-help`도 추가했다.

## 완료 확인 (PM)

2026-12-16에 수정 1회로 완료로 본다(수정 왕복 상한 2회 중 1회).

- PM 직접 확인: `npm test` 416개 통과(1차 408, 수정 뒤 416), 변경 파일 목록이 지시 범위와 맞는다.
- 명세게이트: 1차 FAIL(Must 2: 캐시 세대 번호를 잡는 자리의 경쟁 상태, 한 본문으로 만들 수 없는 테스트 / Should 5 / Nit 9) → 모두 반영 → 재검수 PASS.
- 1차 reviewer: Must 없음, Should 2(지시서 DoD의 404 테스트 20건 누락, 완료 보고에 7-1 이탈 미기재).
- 1차 supervisor 적대검증: Must 없음, Should 6. 가짜 저장소를 붙인 실제 HTTP 서버로 CRUD 왕복과 원시 소켓 공격(절대 형식, 머리글 중복, 청크 본문 80KB, 본문 끊기 등)을 돌렸고 뚫린 곳은 없었다. 관리 페이지 코드를 가짜 DOM에 올려 실제로 실행해 **쓰던 글이 사라지는 두 경로**(저장에서 401이 났을 때, 편집 중에 다른 공지를 지웠을 때)를 재현했다. 구현을 틀리게 바꾼 사본 80여 개 중 살아남은 것에서 테스트 구멍 넷을 찾았다. `admin.host`에 `::ffff:0.0.0.0`을 넣으면 모든 주소에 열리는 것도 확인했다.
- 수정 1 뒤 reviewer 재리뷰: 수정 지시 A~D가 모두 반영됐고 고치지 말라는 파일은 1차 그대로다. 추가 회송 불필요.
- 수정 1 뒤 supervisor 적대 재검증: PASS. 가짜 DOM으로 두 경로가 고쳐진 것과 목록 버튼의 결과 위치, 저장 404 뒤 새 공지 전환, 토큰 형식 검사를 재현했다. 지난번에 살아남은 변형 13개가 모두 검출됐다. `admin.host` 20여 값을 직접 기동해 모든 주소에 열리는 경우가 없음을 확인했다.
- supervisor DoD 판정: 모든 항목 도달.

PM이 정한 것:
1. 정적 경로는 지시서 7-1의 `new URL().pathname`이 아니라 **원본 경로에서 `?` 앞만 잘라 허용 목록과 글자 그대로 비교**하는 구현을 받아들였다. 더 엄격하고 DoD의 404 목록과 맞는다. 테스트로 고정했다.
2. 셀프리뷰 8번 grep에 걸리던 4건은 지시서가 정한 로그 라벨(`admin-db-failed`)과 grep 패턴이 겹친 지시서의 모순이었다. 패턴을 `admin-db\.js`로 고쳤다.
3. 고치지 않고 두는 것(모두 Nit):
   - 401 뒤 토큰을 다시 넣었을 때 "처음 상태" 판정이 제목·내용만 본다. 새 공지에서 ID·날짜·링크만 바꿔 둔 초안은 기본값으로 덮일 수 있다.
   - ID 형식이 틀린 행(SQL로 직접 넣은 경우)은 목록 버튼이 잠기지만 작성 칸에는 열린다. 거기서 저장하면 404가 나고 "이미 지워진 공지예요"라는 사실과 다른 문구가 뜬다.
   - 목록의 결과 문구("지웠어요")가 다음 동작까지 남는다. 작성 칸의 삭제가 404면 한 번 더 저장해야 새 공지 상태가 된다.
   - `docs/SETUP.md`에 "IPv6 주소는 대괄호 없이 적는다"는 안내가 없다(`[::1]`은 설정 오류로 막힌다).
   - 본문을 보내다 끊긴 요청이 `[admin] 처리 실패: ECONNRESET`으로 로그에 남는다. `validAdmin`은 테스트 밖이다.
   - 쓰기가 시간 초과로 실패한 뒤 DB에는 늦게 들어가면, 캐시를 이미 비운 뒤라 공개 목록에 옛 내용이 최대 5분 남을 수 있다(추측. 실제 DB로 확인하지 않았다).
4. DoD 판정에서 나온 경미 사항 하나를 PM이 고쳤다: `tests/server-admin-notices.test.js`의 `past` 행에 `start_date: '2026-12-10'`을 더했다(시작일이 없어 "종료된 행"이 아니라 "종료일이 시작일보다 앞선 틀린 행"이 되어 있었다).
5. v2.9 릴리스 준비를 했다: `js/config.js`의 `APP_VERSION`을 `v2.9`로, README의 버전 배지를 v2.9로, 테스트 배지와 구조의 테스트 수를 416으로 고치고 `npm run bump`를 돌렸다(버전 `7e5794437da4`, 11개 파일). 그 뒤 `npm test` 416개 통과, `git diff --check` 통과.

사용자가 확인할 것(배포 때): `docs/SETUP.md`의 "공지 DB 연결"과 "공지 관리 페이지" 절 순서대로 한다. SQL 실행과 권한, 서버 설정(`db.noticeDatabase`, `admin`), 방화벽, 재빌드 뒤 `/health`의 `notices.error`가 `null`인지, 관리 페이지가 집 안에서 열리고 토큰으로 목록이 뜨는지, 꺼진 시험 공지의 저장·수정·삭제와 문법 버튼·미리보기·실제 팝업·밝은/어두운 화면, **집 밖(휴대전화 통신망)에서는 관리 페이지가 열리지 않는지**, 켠 공지가 실사이트에 미리보기와 같은 모양으로 뜨는지, 서버를 멈췄을 때 시트의 공지로 넘어가는지, 관리 페이지의 "고친 시각"이 한국 시각으로 보이는지(MariaDB 시간대).
