# 041 추천을 3시간 시간대 단위로 받기 (서버 + 사이트)

## 지시 (PM)
- 설계서: `docs/design/2026-12-16/reco-window-design.md`. 2절의 결정 R-1~R-5는 사용자와 합의했다(2026-12-16). 이 지시서는 3~6절을 구현하는 방법이다.
- 그쪽 계약: `claude_workspace/handoff/2026-12-16-ai-selector-module-to-lunch-selector.md`와 `projects/ai-selector-module/docs/design/2026-12-16/phase2-window-reco-design.md` 8.1절. **읽기만 한다.**
- 범위: 추천 서버(`server/cache.js`, `server/reco.js`, `server/app.js`), 사이트(`js/recommend.js`, `js/app.js`, `js/config.js`(7-0의 한 줄과 그 주석만), `index.html`, `css/style.css`), 테스트, 문서(`docs/SETUP.md` "AI 메뉴 추천 서버" 절, `README.md`의 추천 서술 몇 문장).
- 회차: 최초. 초안은 architect가 썼고 PM이 검토했다(404 `not-found`를 대상 아님으로, 의견 기능의 "추천 켜짐" 값, 다시 받는 기준 시간을 설정값으로). 명세게이트(2026-12-16) 1차 FAIL: Must 2건(`js/config.js` 추가가 범위·금지·셀프리뷰와 부딪침, 경고 모양에서 추천을 끌 방법이 없음 → 사용자 결정으로 "누르면 끈다"), Should 4건, Nit 3건을 모두 반영했다. 재검수에서 문서 지시(9절)에 옛 전제가 남은 두 문장(Must)과 Nit 3건이 더 나와 반영했다.
- 작업 시작 시점의 저장소: `main` = `c3ca5eb`(v2.8). 작업트리에는 사이클 039·040과 v2.9 릴리스 준비(`APP_VERSION` v2.9 등)가 **커밋되지 않은 채** 있고, 추적되지 않는 새 파일이 많다(`server/notices.js`, `server/notice-db.js`, `server/admin*.js`, `server/admin/`, `server/sql/`, `js/notice-server.js`, 039·040의 테스트와 문서 등). 이 변경들은 되돌리지 않는다. 기존 테스트는 416개다.

### 착수 전 (코드를 고치기 전에 먼저 한다)
039·040과 릴리스 준비가 커밋되지 않았으므로, 이번 변경만 가려 볼 비교 기준을 **코드를 하나도 고치기 전에** 남긴다.
1. `npm test`로 416개 통과를 확인한다.
2. `T=$(mktemp -d)` 뒤 `cp -R js "$T/js"`, `cp index.html css/style.css "$T/"`.
3. `shasum package.json server/package.json server/package-lock.json server/index.js server/stores.js server/store-db.js server/notices.js server/notice-db.js server/admin-app.js server/admin-notices.js server/admin-db.js server/Dockerfile server/compose.example.yml server/config.example.json server/cache.js server/reco.js server/app.js tests/*.test.js > "$T/before.sha"`
4. `find server/admin server/sql -type f -exec shasum {} + > "$T/fixed.sha"`
5. `git status --short > "$T/status.before"`
6. 임시 폴더 경로(`$T`)를 적어 두었다가 보고에 쓴다. 셀프리뷰가 이 폴더를 쓴다.

### 배경
ai-selector-module이 추천을 끼니 단위에서 **단기예보 발표 시각 단위**(하루 여덟 번, 3시간 간격)로 바꾼다. `/v1/pick` 응답에서 `meal`이 없어지고 `base_at`(예보 발표 시각, 글자 또는 `null`)과 `hours`(추천이 본 세 시각, 예: `[12, 13, 14]`)가 생긴다. 지금 서버는 응답의 `meal`이 `'lunch'`인지 검사하므로 그쪽이 먼저 배포되면 추천이 모두 실패한다.

이번에 함께 바꾸는 것: 옛 응답과 새 응답을 모두 받고(R-1), 배지와 작은 글씨에 시간대를 적고(R-3), 그쪽이 답하지 않으면 들고 있던 옛 추천을 내보내지 않고(R-4), 사이트는 돌아왔을 때 10분이 지났으면 다시 받고(R-2), 추천을 쓸 수 없으면 토글을 꺼진 모양에 경고 모양으로 보여 준다(R-5).

### 목표
1. 서버가 옛 `/v1/pick` 응답(`meal` 있음, `base_at`·`hours` 없음)과 새 응답(`meal` 없음, `base_at`·`hours` 있음)을 모두 받는다. 요청에는 `meal=lunch`를 계속 붙인다.
2. 서버의 추천·지역 목록 캐시는 5분이 지난 값을 내보내지 않는다. 가게 목록·공지 캐시는 그대로다.
3. 배지는 `☔ 12~14시 비`(시간대 없으면 `☔ 비`), 작은 글씨는 `🤖 AI 추천 · 검암 12~14시 날씨 기준`(없으면 `🤖 AI 추천 · 검암 날씨 기준`).
4. 사이트가 "받음 / 대상 아님 / 쓸 수 없음"을 구분하고, 쓸 수 없음을 설계서 4.2절대로 그린다.
5. 사이트가 돌아왔을 때와 지역을 바꿀 때, 받은 지 10분이 넘었으면 다시 받는다(4.3절).
6. 화면 판단은 DOM 없는 순수 함수로 `js/recommend.js`에 두고 테스트한다. 루트 `npm test`는 지금처럼 아무것도 설치하지 않은 상태에서 통과한다.

### 하지 말 것
- R-1~R-5를 바꾸지 않는다. 특히 **요청의 `meal=lunch`를 빼지 않는다.** 그쪽 API가 실패했을 때 옛 추천을 내보내는 동작을 남기지 않는다. **토글을 `disabled`로 막지 않는다**(스핀·다시보기 중에 `setControlsDisabled`가 잠깐 막는 지금 동작은 그대로 둔다). 모달·알림 띠를 만들지 않는다. **주기적으로 다시 받는 타이머(`setInterval`, 되풀이하는 `setTimeout`)를 만들지 않는다.**
- 가게 목록(`/stores`)·공지(`/notices`)·관리 포트의 동작과 그 캐시를 바꾸지 않는다. `server/app.js`의 `getStores`·`getNotices` 생성 코드, `server/index.js`, `server/admin*.js`, `server/admin/`, `server/stores.js`, `server/store-db.js`, `server/notices.js`, `server/notice-db.js`, `server/Dockerfile`, `server/compose.example.yml`, `server/config.example.json`을 고치지 않는다.
- 추천을 받는 것과 관계없는 화면(룰렛, 업종·지역·그룹·모드 버튼의 기존 동작, 평가, 공지, 의견)을 바꾸지 않는다. `js/feedback.js`를 고치지 않는다. `js/app.js`의 의견 관련 줄은 **7-6에 적은 두 줄(`recommendOn`에 넘기는 값)만** 고치고 그 밖은 고치지 않는다.
- `/recommend`의 실패 응답(404 `unknown-region`, 503 `recommend-unavailable`, 404 `not-found`, 400 `bad-request`)의 모양과 이유 이름을 바꾸지 않는다. `/recommend` 성공 응답의 기존 필드(`basis`, `source`, `apparentMin`, `apparentMax`, `precipitationProbabilityMax` 등)를 지우거나 값을 바꾸지 않는다.
- 사이트와 서버에 외부 패키지를 넣지 않는다. 루트 `package.json`, `server/package.json`, `server/package-lock.json`을 고치지 않는다.
- `js/config.js`에서는 7-0의 `RECOMMEND_REFRESH_AFTER`와 그 주석만 더한다. `APP_VERSION`(이미 v2.9), `RECOMMEND_URL`, 그 밖의 줄은 바꾸지 않는다. README의 버전·테스트 배지와 구조 그림의 테스트 수 줄도 바꾸지 않는다. PM이 릴리스 때 한다.
- `projects/ai-selector-module`을 고치지 않는다.
- 실제 DB·운영 서버(`192.168.0.200`, `colossuskim.duckdns.org`, `127.0.0.1:3306`)와 그쪽 운영 API, 실제 구글 시트·폼에 접속하지 않는다. `server/config.json`을 읽지도 고치지도 않는다(그래서 `cp -R server …`처럼 이 파일을 함께 읽는 명령도 쓰지 않는다).
- 커밋하지 않는다.

### 만들 것·고칠 것

#### 1. `server/cache.js`
`createCache`에 옵션 `staleLimit`(밀리초, 기본값은 지금의 `STALE_LIMIT` 6시간)을 더한다. 뜻: "받은 뒤 이 시간까지는 TTL이 지났어도 읽어 둔 값을 내보낼 수 있다". **`staleLimit`이 `ttl` 이하이면 TTL이 지난 값은 한 번도 내보내지 않는다.**

```js
export function createCache(load, { ttl, now, onRefresh, isCurrent = () => true, staleLimit = STALE_LIMIT }) {
  …
  const get = async (key) => {
    const time = now();
    const entry = entries.get(key);
    const age = entry ? time - entry.receivedAt : Infinity;
    const usable = (age < ttl || (staleLimit > ttl && age <= staleLimit))
      && isCurrent(entry.receivedAt, time);
    … 나머지 줄은 지금 그대로 …
```

- 바꾸는 줄은 시그니처와 `usable` 한 줄뿐이다. `refresh`, 실패 기억(`RETRY_DELAY` 5분), `pending` 공유, `clear()`와 세대 번호는 그대로 둔다.
- 기본값일 때 지금과 똑같은 이유: 지금 쓰는 모든 `ttl`(5분, 테스트의 1·100·10분)은 6시간보다 작으므로 `age < ttl || age <= 6시간`은 지금의 `age <= 6시간`과 같다(6시간 정각 포함). `entry`가 없으면 `age`가 `Infinity`라 두 비교가 모두 거짓이 되어 `isCurrent`를 부르지 않는 것도 지금과 같다.
- PM 안처럼 `age <= staleLimit`만 남기고 `staleLimit = ttl`을 주면 **받은 지 정확히 5분인 요청 한 번에 옛 값이 나간다**(5분 정각은 `age < ttl`이 거짓이고 `age <= staleLimit`이 참). 위 식은 이 경계를 막는다.

`staleLimit === ttl`(=T, 5분)일 때 `get`이 내는 결과:

| 경우 | 결과 |
|---|---|
| 받은 지 T 미만, `isCurrent` 참 | 읽어 둔 값. `load`를 부르지 않는다 |
| 받은 지 T 이상(정각 포함), 실패 기억 없음 | 새 읽기를 시작(이미 있으면 함께 씀)하고 **그 결과를 기다린다.** 성공하면 새 값, 실패하면 그 오류로 reject → `/recommend`는 503 |
| 실패한 뒤 5분 동안(`time < retryAt`) | 읽어 둔 값이 T 이상 지났으므로 쓸 수 없다 → **저장된 오류로 바로 reject**. `load`를 부르지 않는다 |
| 실패 기억이 끝난 뒤 | 다시 새 읽기를 기다린다 |
| 같은 때 온 두 요청(T가 지났거나 값이 없음) | 같은 `pending`을 기다린다. `load`는 한 번 |
| 받은 지 T 미만이지만 `isCurrent` 거짓(한국 날짜가 바뀜) | 지금처럼 쓸 수 없는 값으로 보고 새 읽기를 기다린다 |

성공하면 `failures`에서 지워지므로 "받은 지 T 미만인데 실패 기억이 있는" 경우는 생기지 않는다(`clear()` 직후도 모두 비워진다).

#### 2. `js/recommend.js` (DOM 없는 순수 모듈. 서버도 import한다)
이 파일은 지금처럼 **다른 모듈을 import하지 않는다**(그래서 서버가 `'../js/recommend.js'`로 그대로 부를 수 있고, `tests/version.test.js`의 `?v=` 검사에도 걸리지 않는다). 기존 export(`buildRecommendUrl`, `parseRecommendation`, `fetchRecommendation`, `pickVisibleCategories`, `formatRecommendationAnnouncement`)는 이름을 유지한다.

##### 2-1. 상수
```js
export const RECOMMEND_LABEL = '🤖 AI 메뉴 추천';
export const RECOMMEND_ERROR_LABEL = '⚠️ AI 추천 오류';
export const RECOMMEND_ERROR_MESSAGE = '지금은 AI 추천을 불러올 수 없어요. 업종을 직접 골라 주세요';
export const RECOMMEND_ERROR_ANNOUNCEMENT = 'AI 메뉴 추천을 불러오지 못했어요. 업종을 직접 골라 주세요';
export const RECOMMEND_MAX_AGE = 10 * 60 * 1000;
```

##### 2-2. 시간대
- `export function readHours(value)` → `number[]`. `Array.isArray(value)`가 아니면 `[]`. 배열이면 `Number.isInteger(h) && h >= 0 && h <= 23`인 값만 **순서대로** 담은 새 배열(중복·순서는 고치지 않는다).
- `export function hoursLabel(hours)` → `string`. `const list = readHours(hours)`. 길이 0이면 `''`, 1이면 `` `${list[0]}시` ``, 2 이상이면 `` `${list[0]}~${list.at(-1)}시` ``. 앞자리 0을 붙이지 않는다.
  - `[12, 13, 14]` → `'12~14시'`, `[23, 0, 1]` → `'23~1시'`, `[9, 10, 11]` → `'9~11시'`, `[12]` → `'12시'`, `[]`·`null`·`'x'` → `''`.
- `export function formatRecommendationDetails(region, hours)` → `const label = hoursLabel(hours);` `label`이 있으면 `` `🤖 AI 추천 · ${region} ${label} 날씨 기준` ``, 없으면 `` `🤖 AI 추천 · ${region} 날씨 기준` ``.

##### 2-3. `parseRecommendation(json)` — 두 값을 더한다
검사 조건은 지금 그대로다(`hours`·`baseAt`이 없거나 형이 틀려도 `null`을 돌려주지 않는다). 돌려주는 객체에 다음을 더한다.
- 최상위 `baseAt`: `typeof json.baseAt === 'string' && json.baseAt !== '' ? json.baseAt : null`
- `weather.hours`: `readHours(weather.hours)` (`badge` 다음 자리)

##### 2-4. `requestRecommendation` (새 함수) — 결과 구분
```js
/** @returns {Promise<{ outcome: 'ok' | 'unknown' | 'unavailable', recommendation: object | null }>} */
export async function requestRecommendation(url, fetchFn = fetch, { timeout = 3000 } = {})
```
- **절대 reject하지 않는다.** 결과 객체는 매번 새로 만든다.
- 구조는 지금의 `fetchRecommendation`과 같다: `AbortController`, `timeout` 뒤 `{ outcome: 'unavailable', recommendation: null }`로 resolve하고 `controller.abort()`하는 마감, 요청 전체(본문 읽기 포함)와 마감의 `Promise.race`, `finally`에서 `clearTimeout`. 요청 쪽 promise에는 `void request.catch(() => {})`를 붙인다(마감이 먼저 끝난 뒤 중단된 요청이 reject해도 처리되지 않은 거부가 생기지 않게).
- 판정(요청 쪽):
  | 응답 | 결과 |
  |---|---|
  | `fetchFn`이 throw하거나 reject | `unavailable` |
  | `response.status === 404` | 본문을 `try { body = await response.json(); } catch { body = null; }`로 읽어 `body?.reason`이 `'unknown-region'`(등록되지 않은 지역)이거나 `'not-found'`(서버에 추천 설정 `recoApi`가 없음)이면 `{ outcome: 'unknown', recommendation: null }`, 아니면 `unavailable` |
  | 그 밖에 `!response.ok`(400, 500, 503 등) | `unavailable` (본문을 읽지 않는다) |
  | 200대이고 `response.json()`이 throw | `unavailable` |
  | 200대이고 `parseRecommendation`이 `null` | `unavailable` |
  | 200대이고 모양이 맞음 | `{ outcome: 'ok', recommendation: <parseRecommendation 결과> }` |
  | 마감(머리글이나 본문을 기다리는 중) | `unavailable`, `signal.aborted === true` |
- 지역이 요청과 다른 응답(`recommendation.region !== region`)은 여기서 보지 않는다. `js/app.js`가 `unavailable`로 바꾼다(7-3).

`fetchRecommendation(url, fetchFn, options)`은 남기고 본문을 `return (await requestRecommendation(url, fetchFn, options)).recommendation;` 한 줄로 바꾼다. `js/app.js`는 더 이상 쓰지 않지만 기존 테스트가 시간 제한·중단을 이 함수로 검사하므로 지우지 않는다.

##### 2-5. 화면 판단 — `recommendationView`
```js
export function recommendationView({ outcome, enabled, pending = false, result }) → {
  rowHidden, togglePressed, toggleLabel, toggleWarning, badge, messageHidden, summary, details, hideGuide,
}
```
- `outcome`: `'ok' | 'unavailable' | 'unknown' | 'none'`. `'none'`은 추천을 받을 자리가 아님(카페 탭, `RECOMMEND_URL` 없음, 지역 없음) 또는 이 지역을 처음 받는 중이다. `outcome === 'ok'`인데 `result`가 없으면 `'none'`으로 본다.
- `enabled`: 저장된 설정(`lunch-selector:recommend === 'on'`). `pending`: 이 지역을 처음 받는 중(줄을 숨긴 채 기다리는 때).
- `hideGuide`는 "안내(`#recommend-guide`)를 강제로 숨길지"다. 참이면 숨기고, 거짓이면 그대로 둔다(안내를 띄우는 것은 토글 클릭 코드만 한다). 식: `!(enabled && (outcome === 'ok' || (outcome !== 'unavailable' && pending)))`. `unavailable`이면 `pending`과 관계없이 참이다(표의 6·7번). 이 식의 `outcome`은 "`'ok'`인데 `result`가 없음"을 `'none'`으로 바꾼 뒤의 값이다.

| # | outcome | enabled | pending | rowHidden | togglePressed | toggleLabel | toggleWarning | badge | messageHidden | summary | details | hideGuide |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `none`·`unknown` | 아무거나 | false | true | `enabled` | LABEL | false | `''` | true | `''` | `''` | true |
| 2 | `none` | true | true | true | true | LABEL | false | `''` | true | `''` | `''` | **false** |
| 3 | `none` | false | true | true | false | LABEL | false | `''` | true | `''` | `''` | true |
| 4 | `ok` | true | — | false | true | LABEL | false | `''` | false | `result.message` | `formatRecommendationDetails(result.region, result.weather.hours)` | false |
| 5 | `ok` | false | — | false | false | LABEL | false | `result.badge` | true | `''` | `''` | true |
| 6 | `unavailable` | true | — | false | **false** | ERROR_LABEL | **true** | `''` | false | ERROR_MESSAGE | `''` | true |
| 7 | `unavailable` | false | — | false | false | LABEL | false | `''` | true | `''` | `''` | true |

(LABEL = `RECOMMEND_LABEL`, ERROR_LABEL = `RECOMMEND_ERROR_LABEL`, ERROR_MESSAGE = `RECOMMEND_ERROR_MESSAGE`. "—"는 값과 관계없이 같다는 뜻이다. `unknown`에 `pending: true`가 함께 오는 일은 없지만 오면 1번·2번·3번과 같은 규칙(`hideGuide` 식)으로 계산된다.)

##### 2-6. 다시 받기 판단
```js
export function shouldRefetchRecommendation(fetchedAt, now, maxAge = RECOMMEND_MAX_AGE) → boolean
```
`!Number.isFinite(fetchedAt)`이면 true. `now < fetchedAt`(시계가 뒤로 감)이면 true. `now - fetchedAt > maxAge`이면 true("10분이 넘었으면" — 정확히 10분은 false). 그 밖에는 false.

##### 2-7. 적용 판단
```js
export function decideRecommendationApply({ outcome, enabled, manualSelection, busy }) → 'apply' | 'keep'
```
`outcome === 'ok' && enabled && !manualSelection && !busy`일 때만 `'apply'`. `busy`는 룰렛이 도는 중·다시보기 중·결과 카드가 열린 때(7-3에서 계산). 받음 → 쓸 수 없음은 `outcome`이 `'ok'`가 아니므로 `'keep'`이고 이미 켜져 있던 업종을 그대로 둔다(4.3절).

##### 2-8. 낭독기 문구
```js
export function recommendationAnnouncement({
  source, enabled, outcome, result, previousOutcome, previousMessage, appliedCount,
}) → string   // '' = 알리지 않음
```
- `source`: `'select'`(지역·모드 선택), `'return'`(돌아옴), `'retry'`(토글로 다시 받기).
- `enabled`가 거짓이면 `''`.
- `outcome === 'ok'`이고 `result`가 있으면: `source`가 `'select'`나 `'retry'`면 `formatRecommendationAnnouncement(result.message, appliedCount)`. `'return'`이면 `previousOutcome !== 'ok' || previousMessage !== result.message`일 때만 같은 문구, 아니면 `''`.
- `outcome === 'unavailable'`이면: `source === 'retry'`이거나 `previousOutcome !== 'unavailable'`이면 `RECOMMEND_ERROR_ANNOUNCEMENT`, 아니면 `''`.
- 그 밖(`unknown`, `none`)은 `''`.

#### 3. `server/reco.js`
- 맨 위에 `import { hoursLabel, readHours } from '../js/recommend.js';`(`?v=` 없음. `server/notices.js`가 `'../js/notice.js'`를 부르는 것과 같다. `server/Dockerfile`은 이미 `js/`를 이미지에 복사한다).
- `RECO_BADGES`를 아이콘과 낱말의 쌍으로 바꾼다:
  ```js
  export const RECO_BADGES = Object.freeze({
    rain: Object.freeze(['☔', '비']), snow: Object.freeze(['❄️', '눈']),
    hot: Object.freeze(['🥵', '더움']), cold: Object.freeze(['🥶', '쌀쌀']),
  });
  ```
- `classifyWeather(weatherClass, hours = [])`: `conditions`와 `primary`를 고르는 줄은 그대로다. 배지는 `const pair = RECO_BADGES[primary]; const label = hoursLabel(hours);` → `pair ? (label ? `${pair[0]} ${label} ${pair[1]}` : `${pair[0]} ${pair[1]}`) : ''`. 예: `('cold+rain', [12, 13, 14])` → `'☔ 12~14시 비'`, `('snow', [23, 0, 1])` → `'❄️ 23~1시 눈'`, `('cold')` → `'🥶 쌀쌀'`, `('mild', [12, 13, 14])` → `''`. "오늘"은 어디에도 남기지 않는다.
- `readPick(json, { region, today })`
  - 형 검사에서 `typeof json.meal !== 'string'`을 뺀다. `json.meal !== 'lunch'` 검사(`meal-mismatch`)를 뺀다. `meal`이 있든 없든, 값이 무엇이든 보지 않는다.
  - 나머지 검사와 순서(모양 → `region-mismatch` → `date-mismatch`), 업종 거르기·정렬은 그대로다.
  - `value`에 두 값을 더한다: `baseAt: typeof json.base_at === 'string' && json.base_at !== '' ? json.base_at : null`, `hours: readHours(json.hours)`. 둘 다 없거나 형이 틀려도 실패가 아니다.
  - 결과: `{ state, date, weatherClass, message, categories, baseAt, hours }`.
- `buildRecommendation({ region, value, updatedAt })`
  - `const hours = readHours(value.hours);` `classifyWeather(value.weatherClass, hours)`.
  - `weather`: `{ conditions, badge, hours, apparentMin: null, apparentMax: null, precipitationProbabilityMax: null }`(`hours`는 `badge` 다음).
  - 최상위 키 순서: `ok, region, basis, source, weather, message, categories, updatedAt, baseAt`. `baseAt: value.baseAt ?? null`. 나머지 값은 지금 그대로다.

#### 4. `server/app.js` (추천 쪽만)
- `getRegions`(116~127행)와 `getPick`(142~161행)의 `createCache` 옵션에 `staleLimit: RECO_TTL`을 더한다. 두 곳 위에 주석 한 줄: `// R-4: 그쪽 API가 실패하면 5분이 지난 값을 내보내지 않는다.` `getStores`·`getNotices`의 옵션은 고치지 않는다.
- 145행의 요청 `{ region, meal: 'lunch' }`은 그대로 둔다. 그 위에 주석: `// R-1: 지금 운영 중인 그쪽 API는 meal이 필수이고 새 API는 무시한다. 그쪽 배포가 끝난 뒤에 뺀다.`
- `recordPick`(136~140행)의 기본값을 `{ state: null, weatherClass: null, baseAt: null, hours: [], count: null, receivedAt: null, error: null }`로 바꾼다.
- 성공 기록(153~156행)에 `baseAt: value.baseAt, hours: [...value.hours]`를 더한다(`weatherClass` 다음). 실패 기록(`{ error }`만 덮음)은 그대로다.
- `reco.health()`의 `picks` 복사는 `{ ...item }`이므로 `hours` 배열이 바깥과 공유된다. `{ ...item, hours: [...item.hours] }`로 바꾼다.
- `/recommend` 분기(243~269행)는 고치지 않는다. 캐시가 실패를 그대로 던지므로 5분이 지난 뒤 API가 실패하면 기존 `catch`가 503 `recommend-unavailable`을 준다.

#### 5. `index.html`
- 28행의 토글을 글자를 바꿀 수 있게 고친다(버튼의 이름은 이 `span`의 글자가 되고, 스위치 `span`은 지금처럼 `aria-hidden`이다):
  ```html
  <button id="recommend-toggle" type="button" class="recommend-toggle" aria-pressed="false"><span id="recommend-toggle-label">🤖 AI 메뉴 추천</span> <span class="recommend-switch" aria-hidden="true"></span></button>
  ```
- 92행 안내의 첫 줄을 `<li>AI가 앞으로 세 시간 날씨를 보고 어울리는 업종을 골라 켜줘요</li>`로 바꾼다. 나머지 두 줄과 제목은 그대로다.
- 그 밖에는 `npm run bump`가 바꾸는 `?v=`만 바뀐다.

#### 6. `css/style.css`
167행(`.recommend-message small`) 바로 뒤에 세 줄을 더한다. 기존 줄은 고치지 않는다. 다시 받는 동안에는 추천 줄을 숨기지 않고 토글을 흐리게 해 받는 중임을 보인다(터치 기기에는 커서가 없다).
```css
.recommend-toggle.is-warning { border-color: var(--notice-red); color: var(--notice-red); font-weight: 600; }
.recommend-toggle[aria-busy='true'] { cursor: progress; opacity: .7; }
.recommend-message.is-warning { border-left-color: var(--notice-red); }
```
- `--notice-red`는 밝은 테마 `#a52129`, 어두운 테마 `#ff929b`로 세 테마 블록(14·36·56행)에 모두 있다. 흰 배경과 `#292524` 배경 모두에서 글자로 읽힌다.
- 176행 `.recommend-toggle:disabled`는 그대로 둔다. 이 규칙은 스핀·다시보기 중 `setControlsDisabled(true)`(670행)가 토글을 잠깐 막을 때 쓰이고, 같은 구체도라 뒤에 있는 이 규칙이 `aria-busy`의 `cursor`를 이긴다.
- 경고 모양에서도 `aria-pressed="false"`이므로 스위치는 꺼진 모양(회색, 왼쪽)이다. 따로 규칙을 두지 않는다.

#### 7-0. `js/config.js`
`RECOMMEND_MODE` 다음 줄에 더한다.

```js
// 다른 데 갔다가 돌아왔을 때, 추천을 받은 지 이 시간(밀리초)이 넘었으면 다시 받는다.
export const RECOMMEND_REFRESH_AFTER = 10 * 60 * 1000;
```

사이트의 "10분"은 이 값 하나로 정한다. 로컬에서 동작을 확인할 때 이 값을 잠깐 줄여 볼 수 있게 하려는 것이다. `js/recommend.js`의 `RECOMMEND_MAX_AGE`(2-1)는 `shouldRefetchRecommendation`의 기본 인자로만 남고, `js/app.js`는 항상 `RECOMMEND_REFRESH_AFTER`를 셋째 인자로 넘긴다.

#### 7. `js/app.js`
아래 행 번호는 작업 시작 시점 기준이다. bump는 `?v=` 값만 바꾸므로 행 번호는 바뀌지 않는다.

##### 7-1. import·요소·상태
- 22~24행의 `./recommend.js` import를 다음 이름으로 바꾼다: `buildRecommendUrl, decideRecommendationApply, formatRecommendationAnnouncement, pickVisibleCategories, recommendationAnnouncement, recommendationView, requestRecommendation, shouldRefetchRecommendation`. `fetchRecommendation`은 import하지 않는다. `./config.js` import 목록에 `RECOMMEND_REFRESH_AFTER`를 더한다.
- `els`(49행 다음)에 `recommendToggleLabel: $('recommend-toggle-label'),`를 더한다.
- `recommendation`(119~125행)에 `outcome: 'none',`을 `result: null,` 바로 다음에 더한다. `result`의 뜻을 "지금 지역의 받은 추천. `outcome`이 `'ok'`가 아니면 `null`"로 고정한다(의견 기능이 `recommendation.result`를 읽으므로 이 뜻을 지킨다).
- `recommendation.byRegion`의 값 모양을 `{ outcome: null | 'ok' | 'unknown' | 'unavailable', result: object | null, fetchedAt: number | null, request: Promise | null }`로 바꾼다. `outcome`이 `null`이면 아직 한 번도 받아 보지 않은 것이고, `request`가 있으면 받는 중이다. `fetchedAt`은 응답(성공이든 실패든)이 끝난 시각 `Date.now()`다.

##### 7-2. `renderRecommendation({ pending = false } = {})` (527~540행을 바꾼다)
```js
const view = recommendationView({
  outcome: recommendation.outcome, enabled: recommendation.enabled, pending, result: recommendation.result,
});
els.recommendRow.hidden = view.rowHidden;
els.recommendToggle.setAttribute('aria-pressed', String(view.togglePressed));
els.recommendToggle.classList.toggle('is-warning', view.toggleWarning);
els.recommendToggle.removeAttribute('aria-busy');
els.recommendToggleLabel.textContent = view.toggleLabel;
els.recommendBadge.textContent = view.badge;
els.recommendBadge.hidden = !view.badge;
els.recommendMessage.hidden = view.messageHidden;
els.recommendMessage.classList.toggle('is-warning', view.toggleWarning);
els.recommendSummary.textContent = view.summary;
els.recommendDetails.textContent = view.details;
els.recommendDetails.hidden = !view.details;
if (view.hideGuide) els.recommendGuide.hidden = true;
```
`'점심시간 날씨 기준'` 글자는 이 파일에서 없어진다. `applyRecommendation`(542~549행)과 `announceRecommendation`(551~556행)은 고치지 않는다(`result`가 `null`이면 아무것도 하지 않으므로 쓸 수 없는 상태에서도 그대로 맞다).

##### 7-3. 받기 — `loadRecommendation` (558~592행을 바꾼다)
`loadRecommendation` 바로 위에 두 함수를 더한다.

```js
function currentRecommendationEntry() {
  return state.region ? recommendation.byRegion.get(state.region) : undefined;
}

function startRecommendationRequest(region, entry) {
  return requestRecommendation(buildRecommendUrl(RECOMMEND_URL, region))
    .then(({ outcome, recommendation: result }) => {
      const matched = outcome === 'ok' && result?.region === region;
      entry.outcome = outcome === 'ok' && !matched ? 'unavailable' : outcome;
      entry.result = matched ? result : null;
      entry.fetchedAt = Date.now();
      entry.request = null;
      return entry;
    });
}
```

`loadRecommendation`은 다음 흐름이다(코드 그대로 써도 된다).

```js
/** @param {{ source?: 'select' | 'return' | 'retry' }} [options] */
async function loadRecommendation({ source = 'select' } = {}) {
  const { region, mode } = state;
  const eligible = Boolean(RECOMMEND_URL) && mode?.id === RECOMMEND_MODE && Boolean(region);
  if (source !== 'select') {
    const current = eligible ? recommendation.byRegion.get(region) : undefined;
    if (!eligible || current?.request) return;
    if (source === 'return' && current && !shouldRefetchRecommendation(current.fetchedAt, Date.now(), RECOMMEND_REFRESH_AFTER)) return;
  }
  const id = recommendation.requests.next();
  const previousOutcome = recommendation.outcome;
  const previousMessage = recommendation.result?.message ?? null;
  if (source === 'select') recommendation.manualSelection = false;
  if (!eligible) {
    recommendation.outcome = 'none';
    recommendation.result = null;
    renderRecommendation();
    return;
  }
  let entry = recommendation.byRegion.get(region);
  if (!entry) {
    entry = { outcome: null, result: null, fetchedAt: null, request: null };
    recommendation.byRegion.set(region, entry);
  }
  if (!entry.request && (source !== 'select' || shouldRefetchRecommendation(entry.fetchedAt, Date.now(), RECOMMEND_REFRESH_AFTER))) {
    entry.request = startRecommendationRequest(region, entry);
  }
  if (entry.request) {
    if (source === 'select') {
      recommendation.outcome = 'none';
      recommendation.result = null;
      renderRecommendation({ pending: true });
    } else {
      els.recommendToggle.setAttribute('aria-busy', 'true');
    }
    await entry.request;
    if (!recommendation.requests.isLatest(id) || state.region !== region || state.mode !== mode) return;
  }
  const { outcome, result } = entry;
  const busy = state.spinning || state.replaying
    || (source !== 'retry' && els.cardFlip.classList.contains('revealed'));
  const decision = decideRecommendationApply({
    outcome, enabled: recommendation.enabled, manualSelection: recommendation.manualSelection, busy,
  });
  if (busy) recommendation.manualSelection = true;
  recommendation.outcome = outcome;
  recommendation.result = result;
  let appliedCount = null;
  if (decision === 'apply') {
    if (source === 'retry') resetResult();
    appliedCount = applyRecommendation();
  }
  renderRecommendation();
  const text = recommendationAnnouncement({
    source, enabled: recommendation.enabled, outcome, result, previousOutcome, previousMessage, appliedCount,
  });
  if (text) els.announce.textContent = text;
  if (source === 'retry' && outcome === 'ok' && recommendation.enabled && !storage.get(RECOMMEND_GUIDE_KEY)) {
    storage.set(RECOMMEND_GUIDE_KEY, '1');
    els.recommendGuide.hidden = false;
  }
}
```

지켜야 하는 점과 그 이유:
- **지역별로 요청은 하나만** 돈다(`entry.request`가 있으면 새로 시작하지 않고 그것을 기다린다). `.then`은 `entry`를 고치고 `entry.request`를 비운다. `requestRecommendation`이 reject하지 않으므로 `await entry.request`도 reject하지 않는다.
- **요청 경쟁**: 지금의 `recommendation.requests` 카운터를 그대로 쓴다. 기다린 뒤 최신이 아니거나 지역·모드가 바뀌었으면 화면을 건드리지 않는다. `'return'`·`'retry'`는 받을 필요가 없으면 카운터를 올리기 전에 돌아가므로, 이미 기다리는 `'select'`를 무효로 만들지 않는다.
- **`'select'`**(`selectRegion` 628행, `selectMode` 853행이 지금처럼 인자 없이 부른다): 지금처럼 `manualSelection`을 끄고, 이 지역을 받은 적이 없거나 받은 지 10분이 넘었으면 다시 받는다. 받는 동안은 지금처럼 줄을 숨긴다(`outcome = 'none'`, `pending: true`). 10분이 안 됐으면 들고 있는 결과로 바로 그린다(지금의 "지역별로 한 번만 받기"를 "10분 동안만 재사용"으로 바꾼 것이다).
- **`'return'`·`'retry'`**: 받는 동안 화면을 그대로 두고 토글에 `aria-busy="true"`만 붙인다(줄을 숨기면 누른 토글이 사라지고 초점을 잃는다). `renderRecommendation`이 이 속성을 지운다.
- **`manualSelection`** — 지금 켜는 곳: 업종 칩 클릭(942행), 받는 사이 룰렛·카드가 바빴을 때(586행). 끄는 곳: `loadRecommendation` 시작(561행), `selectGroup`(676행), 토글 클릭(901행). 이번에 바뀌는 것: 561행의 끄기는 `source === 'select'`일 때만 한다(돌아와서 다시 받을 때 사용자의 직접 선택을 지우지 않는다 — R-2). 586행은 `if (busy) recommendation.manualSelection = true;`로 모든 `source`에 같게 적용한다. 쓸 수 없는 상태의 꺼진 토글을 눌러 켤 때 끈다(7-4. 경고 모양에서 끌 때는 건드리지 않는다).
- **`busy`**: `'retry'`는 사용자가 토글을 직접 누른 것이므로, 지금의 토글 켜기(904~910행: 적용 뒤 `resetResult()`)처럼 열린 카드를 닫고 적용한다. 그래서 `'retry'`의 `busy`에는 카드 열림을 넣지 않는다. 다만 기다리는 사이 룰렛을 돌리기 시작했으면(`spinning`·`replaying`) 건드리지 않는다.
- **안내(`#recommend-guide`)**: 처음 켜서 실제로 받은 때에만 띄운다. 띄우는 곳은 토글 클릭의 받음 경로(913~916행, 그대로)와 위 `'retry'` 성공뿐이다. 쓸 수 없는 상태는 `view.hideGuide`가 참이라 숨는다.
- **낭독기**: `'select'`는 지금처럼 받을 때마다 알린다. 쓸 수 없음은 화면이 쓸 수 없음으로 처음 바뀔 때 한 번, 그리고 토글로 다시 받아 본 때마다 알린다. 켜 둔 사람에게만 알린다(2-8).

##### 7-4. 토글 클릭 (898~917행)
**토글은 언제나 보통 토글처럼 움직인다: 누를 때마다 저장된 설정이 켜짐과 꺼짐으로 번갈아 바뀐다**(사용자 결정, 2026-12-16). 경고 모양은 "설정은 켜짐인데 추천을 쓸 수 없음"이므로, 경고 모양에서 누르면 **끈다.** 다시 받아 보는 것은 꺼진 토글을 켤 때 일어난다.

맨 앞 899행 `if (!recommendation.result || state.spinning || state.replaying) return;`을 다음으로 바꾸고, 900~916행(받음일 때의 켜기·끄기)은 **그대로 둔다**.
```js
if (state.spinning || state.replaying) return;
if (currentRecommendationEntry()?.request) return; // 받는 중(연타 포함)에는 누름을 무시한다
if (recommendation.outcome === 'unavailable') {
  if (recommendation.enabled) {
    // 경고 모양에서 누름 → 끈다. 다시 받지 않는다. 업종과 결과 카드는 건드리지 않는다.
    recommendation.enabled = false;
    storage.set(RECOMMEND_KEY, 'off');
    renderRecommendation();
    return;
  }
  // 꺼 둔 상태에서 누름 → 켜면서 그 자리에서 다시 받아 본다.
  recommendation.enabled = true;
  recommendation.manualSelection = false;
  storage.set(RECOMMEND_KEY, 'on');
  void loadRecommendation({ source: 'retry' });
  return;
}
if (!recommendation.result) return;
```
쓸 수 없는 상태에서 토글을 누를 때의 흐름(받는 중의 누름은 모두 무시된다):

| 지금 | 누르면 | 그 뒤 화면 |
|---|---|---|
| 경고 모양(설정 켜짐) | 설정을 `off`로 저장한다. 다시 받지 않는다 | 평소의 꺼진 모양(2-5 표의 7번). 경고 글자·설명 문구가 사라진다. 켜져 있던 업종과 열린 결과 카드는 그대로다. 낭독기 알림은 내지 않는다 |
| 평소의 꺼진 모양(설정 꺼짐, 쓸 수 없음) | 설정을 `on`으로 저장하고 다시 받는다(`source: 'retry'`) | 받는 동안은 지금 모양에 `aria-busy`만 붙는다. 받으면 켜진 모양 + 적용. 실패하면 경고 모양과 설명 문구, 낭독기 알림 |

- 그래서 경고 모양에서 "다시 받아 보기"는 두 번 누르는 것이다(끄고, 다시 켠다). 돌아왔을 때 다시 받는 것(7-5)은 누름과 관계없이 그대로 일어난다.
- 받음 상태에서 끈 뒤 다시 켜는 것(900~916행)은 **다시 받지 않는다.** 들고 있는 결과를 그대로 적용한다(받은 지 10분이 넘었어도 같다. 다시 받는 계기는 돌아옴과 지역 선택뿐이다).
- `loadRecommendation`은 첫 `await` 전에 `entry.request`를 채우므로, 같은 틱의 두 번째 클릭은 위 둘째 줄에서 걸러진다.
- 토글에 `disabled`를 넣지 않는다.

##### 7-5. 돌아왔을 때 (969~974행 다음)
기존 두 리스너(`initRatings`)는 고치지 않고, **그 아래에 리스너 두 개를 따로 더한다**(평가 쪽이 예외를 던져도 추천 다시 받기가 막히지 않게).
```js
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void loadRecommendation({ source: 'return' });
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) void loadRecommendation({ source: 'return' });
});
```
뒤로 가기 캐시에서 되살아날 때 두 이벤트가 함께 와도 두 번째는 `entry.request`가 있어 그냥 돌아간다. 점심 탭이 아니거나 지역이 없으면 `eligible`이 거짓이라 아무것도 하지 않는다.

##### 7-6. 의견 기능에 넘기는 "추천 켜짐" 값 (두 줄)
의견 기능은 "AI 추천이 켜져 있었는가"를 저장된 설정(`recommendation.enabled`)으로 판단한다. 이번부터는 설정이 켜져 있어도 추천을 받지 못한 상태(경고 모양)가 있으므로, 그대로 두면 추천 없이 돌린 룰렛에 AI 추천 의견 창이 뜨고 의견에 "추천 켜짐"이 붙는다. 두 곳을 고친다.
- `openFeedback`(450~456행)의 `recommendOn: recommendation.enabled` → `recommendOn: recommendation.enabled && recommendation.outcome === 'ok'`
- `present` 안 `shouldAutoPrompt` 호출(734~737행)의 `recommendOn: recommendation.enabled` → 같은 식으로
- `js/feedback.js`는 고치지 않는다(`shouldAutoPrompt`와 `feedbackContext`는 넘겨받은 값을 그대로 쓴다). 의견 창의 모양과 문구도 그대로다.

##### 7-7. 고치지 않는 곳
`selectRegion`, `selectMode`, `selectGroup`, `setControlsDisabled`, 업종·지역·그룹·모드 클릭 처리, `initRatings`, 공지 코드, 그리고 의견 코드 중 위 7-6의 두 줄을 뺀 나머지.

#### 8. 버전
사이트 코드를 고친 뒤 `npm run bump`를 실행하고 생성된 변경(`index.html`과 `js/*.js`의 `?v=`)을 그대로 둔다. `server/reco.js`의 `'../js/recommend.js'` import에는 `?v=`가 붙지 않아야 한다.

#### 9. 문서
##### 9-1. `docs/SETUP.md` "AI 메뉴 추천 서버" 절 (문어체)
- 131행: 요청 주소 설명 뒤에 다음 뜻을 더한다 — `meal=lunch`는 지금 운영 중인 옛 API가 요구해서 붙이며 새 API는 이 인자를 무시한다(그쪽 배포가 끝나면 뺀다). 추천은 단기예보 발표 시각마다(하루 여덟 번) 다음 세 시각의 날씨로 새로 만들어지고, 배지에는 그 시간대가 붙는다(예: `☔ 12~14시 비`). API가 시간대(`hours`)를 주지 않으면 `☔ 비`처럼 시간대 없이 표시한다.
- 132행 마지막 문장 "`recoApi`가 없으면 `/recommend`는 404이고 화면의 추천 줄이 숨는다"는 **그대로 둔다.** 사이트가 404 `not-found`를 "대상 아님"으로 보아 지금처럼 추천 줄을 숨기기 때문이다(2-4).
- 145행 전체를 바꾼다: 지역별 추천과 지역 목록은 5분 동안 받아 둔 값을 쓴다. 5분이 지나면 API의 새 답을 기다리며, API가 실패하면 받아 둔 값을 내보내지 않고 503(`recommend-unavailable`)으로 답한다. 실패한 뒤 5분 동안은 API를 다시 부르지 않고 바로 503이므로, API가 잠깐 끊겼다 돌아와도 최대 5분은 추천이 나가지 않는다. 한국 날짜가 바뀌면 어제 받은 추천은 쓰지 않는다.
- 146행: "화면의 추천 줄과 날씨 배지가 모두 숨는다"와 "사용할 캐시도 없을 때도"를 고친다 — 업종 목록이 비었거나 API에 닿지 않거나 오류이거나 응답 모양이 다르면 503이다. 이때 사이트는 추천을 켜 둔 사람에게 토글을 꺼진 모양에 `⚠️ AI 추천 오류`로 바꾸고 `지금은 AI 추천을 불러올 수 없어요. 업종을 직접 골라 주세요`를 보이며, 꺼 둔 사람에게는 날씨 배지만 없앤다. 저장된 켜짐 설정은 저절로 지우지 않는다. 경고 모양의 토글을 누르면 추천을 끄고(설정 off, 켜져 있던 업종은 그대로), 꺼진 토글을 다시 누르면 켜면서 그 자리에서 다시 받아 본다. 등록되지 않은 지역(404 `unknown-region`)이면 추천 줄이 숨는다. "이 정상 응답은 받아 둔 추천도 덮어쓴다"와 "룰렛과 업종 선택은 그대로 쓸 수 있다"는 남긴다.
- 146행 뒤에 한 항목을 더한다: 사이트는 다른 탭이나 앱에 갔다가 돌아왔을 때와 지역을 바꿀 때, 그 지역의 추천을 받은 지 10분이 넘었으면 다시 받는다. 화면을 띄워 둔 동안 주기적으로 다시 받지는 않는다. 사용자가 업종을 직접 골라 둔 상태면 새 추천이 그 선택을 덮지 않는다.
- 147행 `/health` 설명: `recommend.picks.<지역>`의 항목에 `baseAt`(추천이 쓴 예보의 발표 시각, 옛 API면 `null`)과 `hours`(추천이 본 세 시각, 옛 API면 `[]`)를 `weatherClass` 다음에 더한다. `error` 목록에서 `meal-mismatch`(끼니 불일치)를 뺀다.
- 이 절 밖(가게 목록·공지 절의 "6시간" 문장 등)은 고치지 않는다. 그 캐시는 그대로다.

##### 9-2. `README.md` (해요체, 아래 세 곳만)
- 9행: `AI 메뉴 추천을 켜면 앞으로 세 시간 날씨에 어울리는 업종을 골라드려요.`
- 47행 기능 표의 AI 메뉴 추천 칸: "지역별 점심시간 예보를 보고 미리 만든 업종과 한 줄 문구"를 "지역별로 3시간마다 앞으로 세 시간 예보를 보고 새로 만든 업종과 한 줄 문구"로, "추천이 없는 날에는 추천 줄이 숨고, 추천을 꺼둬도 추천이 있는 날 비·눈·더위·추위에는 날씨 배지가 보여요"를 "추천을 받지 못하면 켜 둔 토글이 `⚠️ AI 추천 오류`로 꺼진 모양이 돼요. 누르면 추천이 꺼지고, 한 번 더 누르면 다시 받아 봐요. 추천을 꺼둬도 비·눈·더위·추위에는 `☔ 12~14시 비`처럼 시간대가 붙은 날씨 배지가 보여요"로 바꾼다. 나머지 문장은 그대로다.
- 139행: "날씨 추천 API에서 그 지역의 오늘 점심 추천을 받아 와요. 추천이 없는 날에는 추천 줄을 숨겨요."를 "날씨 추천 API에서 그 지역의 지금 시간대 추천을 받아 와요. 5분이 지난 값은 내보내지 않아요. 추천을 받지 못하면 토글이 경고 모양으로 꺼지고, 다른 데 갔다 돌아왔을 때 받은 지 10분이 넘었으면 다시 받아요."로 바꾼다.
- 그 밖(배지, mermaid 그림, 구조 그림, "고민했던 것들"의 과거 이야기 248~254행)은 건드리지 않는다.

### 완료 조건 (DoD)
- 위 1~9가 구현되어 있다.
- **기존 테스트는 아래에 적은 곳만 고친다.** 그 밖의 기존 테스트가 깨지면 멈추고 이유를 보고에 적는다. 특히 `tests/server-cache.test.js`, `tests/server-cache-clear.test.js`, `tests/server-stores-app.test.js`, `tests/server-notices-app.test.js`(가게·공지 캐시의 "5분 뒤 옛 값", "6시간" 테스트 포함)는 한 글자도 고치지 않고 통과해야 한다.

#### 기존 테스트에서 고치는 곳
- `tests/server-reco.test.js`
  - 17~40행 배지 표: 기대값에서 `오늘 `을 뺀다(`'🥶 쌀쌀'`, `'🥵 더움'`, `'☔ 비'`, `'❄️ 눈'`). 조건 배열과 입력은 그대로다.
  - 42~50행: 눈 배지 코드포인트를 `[0x2744, 0xfe0f, 0x20, 0xb208]`, 비 배지를 `[0x2614, 0x20, 0xbe44]`로 바꾼다.
  - 12~15행 `VALUE`에 `baseAt: null, hours: []`를 더한다(`PICK`은 옛 응답 모양 그대로 둔다 — `meal: 'lunch'`가 있고 `base_at`·`hours`가 없다).
  - 116~126행 반복의 목록에서 `['meal', 1]`을 뺀다.
  - 128~136행 반복의 목록에서 `[{ meal: 'dinner' }, 'meal-mismatch']`를 뺀다.
  - 138~143행: 이름을 `'응답 검사는 모양·지역·날짜 순서로 첫 사유를 반환한다'`로, `mismatches`를 `{ ...PICK, region: '서울역', date: '2026-12-14' }`로, 마지막 단언을 `readPick({ ...mismatches, region: '검암' }, CONTEXT)` → `{ ok: false, reason: 'date-mismatch' }`로 바꾼다.
  - 145~160행: 기대값의 `badge`를 `'🥶 쌀쌀'`로, `weather`에 `hours: []`, 최상위에 `baseAt: null`을 더하고, 키 순서 단언을 `[…, 'updatedAt', 'baseAt']`로 바꾼다.
- `tests/server-app.test.js`
  - 74~91행: 기대 본문의 `badge`를 `'🥶 쌀쌀'`로, `weather`에 `hours: []`, 최상위에 `baseAt: null`을 더한다.
  - 109~118행, 378~397행: `picks.검암`의 기대값에 `baseAt: null, hours: []`를 더한다.
  - 128~143행 반복에서 `['다른 끼니', …, 'meal-mismatch']` 줄을 뺀다(아래 새 테스트가 대신한다).
  - 217~236행을 바꾼다. 새 이름 `'추천은 5분 미만 재사용하고 5분이 되면 새 값을 기다린다'`: 첫 요청 → `tick(5 * MINUTE - 1)` → 같은 본문, `pickCalls` 1 → 경로를 새 추천으로 바꾸고 `tick(1)` → **바로 새 본문**(`categories: ['국밥']`, `message: '새 추천'`, `updatedAt: START + 5분`), `pickCalls` 2 → 한 번 더 요청해도 `pickCalls` 2.
  - 253~267행을 바꾼다. 새 이름 `'5분이 지난 뒤 API가 실패하면 옛 추천을 내보내지 않고 5분 동안 다시 부르지 않는다'`: 첫 요청 200 → 경로를 503으로 → `tick(5 * MINUTE)` → **503 `recommend-unavailable`** → `picks.검암`이 `{ state: 'ready', weatherClass: 'cold', baseAt: null, hours: [], count: 4, receivedAt: START, error: 'http-503' }` → `tick(5 * MINUTE - 1)` → 503이고 `pickCalls` 2 그대로 → 경로를 정상으로 되돌리고 `tick(1)` → 200, `pickCalls` 3, `updatedAt`이 `START + 10분`.
  - 269~285행을 바꾼다. 새 이름 `'정상으로 받은 추천 없음은 5분 뒤 바로 503이다'`: 첫 요청 200 → 경로를 빈 업종(`state: 'pending'`)으로 → `tick(5 * MINUTE)` → **바로 503** → `picks.검암`이 `{ state: 'pending', weatherClass: null, baseAt: null, hours: [], count: 0, receivedAt: START + 5분, error: null }`.
- `tests/recommend.test.js`
  - 11~16행 `expected`에 `baseAt: null`과 `weather.hours: []`를 더한다. 그 밖의 줄은 고치지 않는다(`fetchRecommendation`의 `null` 반환 테스트는 2-4의 감싸기 함수로 그대로 통과해야 한다).

#### 새 테스트 (Node 내장 `node:test`, DOM 없음, 실제 네트워크 없음)
- `tests/server-cache-stale-limit.test.js` (새 파일, 가짜 `now`와 `Promise.withResolvers` 읽기)
  - `staleLimit === ttl`(100): 받은 지 99이면 읽어 둔 값이고 `load` 1회. **받은 지 정확히 100**이면 `await setImmediate()` 뒤에도 끝나지 않고, 읽기를 resolve하면 새 값과 새 `receivedAt`.
  - `staleLimit === ttl`: 받은 지 100에 읽기가 실패하면 그 오류로 reject. 이어서 `RETRY_DELAY - 1`(5분 - 1) 뒤 요청도 같은 오류로 reject하고 `load`를 부르지 않는다. 5분 뒤에는 `load`를 다시 부른다.
  - `staleLimit === ttl`: 받은 지 100 이상에서 같은 틱의 두 요청은 `load` 1회를 함께 기다리고 같은 결과를 받는다.
  - `staleLimit === ttl`이고 `isCurrent`가 거짓이면 받은 지 50이어도 새 읽기를 기다린다.
  - `staleLimit`이 `ttl`보다 작으면(0) `staleLimit === ttl`과 같다(받은 지 100에서 기다린다).
  - `staleLimit`이 `ttl`과 6시간 사이(ttl 100, staleLimit 1000): 받은 지 500이면 옛 값을 바로 주고 뒤에서 읽는다(`load` 2회). **그 뒤의 읽기는 끝내지 않은 채로 둔다**(끝나지 않는 promise). 그 상태에서 받은 지 1000이면 옛 값, 1001이면 옛 값을 주지 않고 그 읽기를 기다린다(아직 끝나지 않은 promise를 받는다).
  - 옵션을 주지 않으면(ttl 1) 받은 지 **정확히 6시간**에 옛 값을 바로 준다(기본값의 경계가 지금과 같음을 고정한다).
- `tests/server-reco.test.js`에 더하는 테스트(기존 테스트 아래에 추가)
  - 새 응답(`meal` 없음, `base_at: '2026-12-15T11:00:00+09:00'`, `hours: [12, 13, 14]`)을 읽으면 `value.baseAt`·`value.hours`가 그 값이고, `value.hours`는 입력과 다른 배열이다.
  - `meal`이 `'dinner'`, `1`, `null`, 없음일 때 모두 `ok: true`.
  - `base_at`이 `1`, `''`, `null`, 없음이면 `baseAt: null`이고 `ok: true`. `hours`가 `'x'`, `null`, `{}`, 없음이면 `[]`이고 `ok: true`. `hours: [12, '13', 13.5, -1, 24, 14, null]` → `[12, 14]`.
  - `classifyWeather`: `('cold+rain', [12, 13, 14])` → `{ conditions: ['rain', 'cold'], badge: '☔ 12~14시 비' }`, `('snow', [23, 0, 1])` → 배지 `'❄️ 23~1시 눈'`, `('hot', [15])` → `'🥵 15시 더움'`, `('cold', [])` → `'🥶 쌀쌀'`, `('mild', [12, 13, 14])` → `''`, `(null, [12, 13, 14])` → `''`. `'❄️ 23~1시 눈'`의 코드포인트가 `[0x2744, 0xfe0f, 0x20, 0x32, 0x33, 0x7e, 0x31, 0xc2dc, 0x20, 0xb208]`이다.
  - `buildRecommendation`에 새 `value`(위 새 응답을 읽은 것, `weatherClass: 'cold+rain'`)를 넣으면 `weather.badge`가 `'☔ 12~14시 비'`, `weather.hours`가 `[12, 13, 14]`(입력과 다른 배열), `baseAt`이 그 값이다. `value`에 `hours`·`baseAt`이 없어도(`undefined`) `hours: []`, `baseAt: null`로 throw하지 않는다.
- `tests/server-app.test.js`에 더하는 테스트(기존 `createFixture` 사용)
  - 새 응답: `pick` 경로가 `{ region, date: '2026-12-15', state: 'ready', categories: ['중식', '국밥', '쌀국수'], message: '비가 와요', weather_class: 'cold+rain', base_at: '2026-12-15T11:00:00+09:00', hours: [12, 13, 14] }`(`meal` 없음)을 주면 200이고 본문이 `{ ok: true, region: '검암', basis: ['weather'], source: 'ai', weather: { conditions: ['rain', 'cold'], badge: '☔ 12~14시 비', hours: [12, 13, 14], apparentMin: null, apparentMax: null, precipitationProbabilityMax: null }, message: '비가 와요', categories: ['국밥', '쌀국수', '중식'], updatedAt: START, baseAt: '2026-12-15T11:00:00+09:00' }`. 요청 주소는 여전히 `…/v1/pick?region=%EA%B2%80%EC%95%94&meal=lunch`. `/health`의 `picks.검암`이 `{ state: 'ready', weatherClass: 'cold+rain', baseAt: '2026-12-15T11:00:00+09:00', hours: [12, 13, 14], count: 3, receivedAt: START, error: null }`.
  - 끼니를 보지 않음: `meal`이 `'dinner'`인 응답과 숫자 `1`인 응답이 각각 200.
  - 지역 목록도 옛 값을 내보내지 않음: 첫 요청 200 → 지역 경로를 503으로 → `tick(5 * MINUTE)` → 503 `recommend-unavailable`, `pickCalls`는 1 그대로, `/health`의 `recommend.regions`가 `{ count: 2, loadedAt: START, error: 'http-503' }`.
- `tests/recommend-view.test.js` (새 파일, `js/recommend.js`만 import)
  - `readHours`: 위 서버 테스트와 같은 입력 → 같은 결과, 입력과 다른 배열.
  - `hoursLabel`: `[12, 13, 14]` → `'12~14시'`, `[23, 0, 1]` → `'23~1시'`, `[9, 10, 11]` → `'9~11시'`, `[0, 1, 2]` → `'0~2시'`, `[12]` → `'12시'`, `[]`·`null`·`undefined`·`'x'` → `''`, `[12, '13', 14]` → `'12~14시'`.
  - `formatRecommendationDetails('검암', [12, 13, 14])` → `'🤖 AI 추천 · 검암 12~14시 날씨 기준'`, `('검암', [23, 0, 1])` → `'🤖 AI 추천 · 검암 23~1시 날씨 기준'`, `('검암', [])` → `'🤖 AI 추천 · 검암 날씨 기준'`.
  - `parseRecommendation`: 새 서버 응답(`weather.hours: [12, 13, 14]`, `baseAt: '2026-12-15T11:00:00+09:00'`) → 그 값(`weather.hours`는 입력과 다른 배열). 옛 서버 응답(둘 다 없음) → `hours: []`, `baseAt: null`이고 `null`이 아님. `weather.hours: 'x'` → `[]`, `baseAt: 1`·`''` → `null`.
  - `requestRecommendation`(가짜 `fetchFn`): 200 정상 → `{ outcome: 'ok', recommendation: <parse 결과> }`. **404 `{ ok: false, reason: 'unknown-region' }` → `{ outcome: 'unknown', recommendation: null }`.** **404 `{ ok: false, reason: 'not-found' }` → `{ outcome: 'unknown', recommendation: null }`**(추천 설정이 없는 서버는 오류가 아니라 대상 아님이다). 404 빈 본문, 404 `'{'`, 404 `{ ok: false, reason: 'other' }` → `unavailable`. 503 `{ ok: false, reason: 'recommend-unavailable' }`, 400, 500 → `unavailable`. 200이고 `'{'`, 200이고 모양이 틀림(`{ ok: false }`) → `unavailable`. `fetchFn`이 동기로 throw, reject → `unavailable`. 머리글이 오지 않음(`timeout: 10`) → `unavailable`이고 `signal.aborted`. 404 본문을 읽는 중 마감(`{ ok: false, status: 404, json: () => new Promise(() => {}) }`, `timeout: 10`) → `unavailable`. 모든 경우 reject하지 않는다.
  - `fetchRecommendation`은 404 `unknown-region`에도 `null`을 돌려준다.
  - `recommendationView`: 2-5 표의 1~7번을 행마다 하나씩, 출력 객체 전체를 `deepEqual`로 확인한다(1번은 `none`·`unknown` × `enabled` 참·거짓 네 경우). 4번의 `details`는 `result.weather.hours`가 `[12, 13, 14]`일 때와 `[]`일 때 둘 다. `outcome: 'ok'`인데 `result: null`이면 1번과 같다. 출력의 키가 정확히 `rowHidden, togglePressed, toggleLabel, toggleWarning, badge, messageHidden, summary, details, hideGuide` 아홉 개다.
  - `shouldRefetchRecommendation`: `(null, 1000)`·`(undefined, 1000)`·`(NaN, 1000)` → true. `fetchedAt = 1_000_000`일 때 `now`가 `1_000_000` → false, `+ 600_000`(정확히 10분) → false, `+ 600_001` → true, `999_999`(시계가 뒤로) → true. `maxAge`를 넘기면 그 값으로 판단한다(`(0, 50, 100)` → false, `(0, 101, 100)` → true).
  - `decideRecommendationApply`: `outcome` 4가지 × `enabled` × `manualSelection` × `busy`의 32가지를 돌려, `outcome: 'ok', enabled: true, manualSelection: false, busy: false` 하나만 `'apply'`이고 나머지는 모두 `'keep'`.
  - `recommendationAnnouncement`: `enabled: false`면 어떤 경우든 `''`. `'select'`·`'retry'` + 받음 → `formatRecommendationAnnouncement(message, appliedCount)`와 같은 글자(`appliedCount` 2, 0, `null`). `'return'` + 받음: 이전 `outcome`이 `'unavailable'`이면 알림, 이전도 `'ok'`이고 문구가 같으면 `''`, 문구가 다르면 알림. 쓸 수 없음: 이전이 `'ok'`·`'none'`이면 `RECOMMEND_ERROR_ANNOUNCEMENT`, 이전도 `'unavailable'`이면 `''`, 단 `'retry'`면 이전과 관계없이 알림. `'unknown'`·`'none'` → `''`.

#### 셀프리뷰 (순서대로 실행하고 결과를 보고에 적는다)
1. 맨 위 "착수 전" 절을 코드를 고치기 전에 했는지 확인하고, 그때 만든 임시 폴더 경로(`$T`)를 보고에 적는다.
2. `npm run bump` — 한 번 더 실행하면 바뀌는 파일이 0개여야 한다.
3. `npm test` — 기존 416개에서 위에서 뺀 3개(`server-reco`의 `meal` 형 검사 1개와 `meal-mismatch` 1개, `server-app`의 `다른 끼니` 1개)를 빼고 새 테스트를 더한 수가 모두 통과, 실패·건너뜀 0개. 수를 적는다.
4. `git diff --check`.
5. `git status --short` — 이번 변경과 착수 전 항목만 있는지, 루트에 `node_modules`·잠금 파일이 생기지 않았는지. `"$T/status.before"`와 견주어 새로 생긴 항목은 `tests/server-cache-stale-limit.test.js`와 `tests/recommend-view.test.js` 둘뿐이다(이 지시서와 `docs/design/2026-12-16/`은 착수 전부터 추적되지 않는 항목이다).
6. 건드리면 안 되는 파일.
   - (a) `shasum -c "$T/before.sha"` — `FAILED`는 **정확히** `server/cache.js`, `server/reco.js`, `server/app.js`, `tests/server-reco.test.js`, `tests/server-app.test.js`, `tests/recommend.test.js` 여섯 개다. `shasum -c "$T/fixed.sha"` — 모두 `OK`.
   - (b) `for f in "$T"/js/*.js; do n="js/$(basename "$f")"; diff "$f" "$n" | grep '^[<>]' | grep -v '?v=' | sed "s|^|$n: |"; done` — 출력은 `js/app.js:`와 `js/recommend.js:`로 시작하는 줄, 그리고 `js/config.js:`로 시작하는 두 줄(7-0의 주석과 `export const RECOMMEND_REFRESH_AFTER = 10 * 60 * 1000;`)뿐이다. `ls js`와 `ls "$T/js"`가 같다(새 사이트 파일 없음).
   - (c) `diff "$T/index.html" index.html | grep '^[<>]' | grep -v '?v='` — 토글 줄과 안내 첫 줄의 옛·새 두 쌍(네 줄)뿐이다. `diff "$T/style.css" css/style.css | grep '^<'` — 출력 없음(지운·고친 줄 없음), `grep '^>'`는 6절의 세 줄뿐이다.
7. 검색 — 결과를 적는다.
   - `grep -n "setInterval" js/*.js` → 없음.
   - `grep -n "recommendToggle.disabled" js/app.js` → `setControlsDisabled` 안의 한 줄뿐.
   - `grep -n "meal" server/reco.js` → 없음. `grep -n "meal: 'lunch'" server/app.js` → 한 줄.
   - `grep -rn "오늘 비\|오늘 눈\|오늘 더움\|오늘 쌀쌀\|점심시간 날씨" server/*.js js/*.js index.html` → 없음.
   - `grep -n "staleLimit" server/app.js` → 두 줄(`getRegions`, `getPick`).
   - `grep -n "recommend.js" server/reco.js` → `'../js/recommend.js'` 한 줄이고 `?v=`가 없다.
8. `server/node_modules`가 있으면 잠시 다른 이름으로 옮기고 `npm test`를 돌린 뒤 되돌린다. 없으면 없다고 적는다.

#### 임시 설정 기동 확인
프로젝트 밖 임시 폴더(위 `$T`)에 가짜 그쪽 API 스크립트 `fake-api.mjs`(Node 내장 `node:http`만)와 설정 파일을 만든다. **실제 그쪽 운영 API와 운영 서버에는 붙지 않는다.** 두 포트는 먼저 비어 있는지 확인한 높은 포트를 쓴다.
- 가짜 API(`127.0.0.1:<가짜 포트>`): 요청마다 `방법 주소 auth=<토큰 일치 여부>`를 한 줄 출력한다. `Authorization`이 `Bearer temp-token-0123456789`가 아니면 401. `GET /v1/regions` → `{ "regions": [{ "name": "검암" }, { "name": "서울역" }, { "name": "자정역" }, { "name": "빈곳" }, { "name": "대기역" }] }`. `GET /v1/pick?region=…` — `date`는 그때의 한국 날짜(`Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' })`):
  - 검암 → 옛 모양 `{ region, date, meal: 'lunch', state: 'ready', categories: ['동태탕', '우동'], message: '옛 응답', weather_class: 'cold' }`
  - 서울역·대기역 → 새 모양 `{ region, date, state: 'ready', categories: ['국밥', '쌀국수'], message: '새 응답', weather_class: 'cold+rain', base_at: '<date>T11:00:00+09:00', hours: [12, 13, 14] }`
  - 자정역 → 새 모양, `weather_class: 'snow'`, `base_at: '<date>T23:00:00+09:00'`, `hours: [23, 0, 1]`
  - 빈곳 → 새 모양, `state: 'ai_failed'`, `categories: []`, `message: null`, `weather_class: null`, `base_at: null`, `hours: []`
  - 그 밖 → 404 `{ "error": "unknown_region" }`
- 서버 설정: `{ "port": <서버 포트>, "allowedOrigins": [], "recoApi": { "url": "http://127.0.0.1:<가짜 포트>", "token": "temp-token-0123456789" } }`(`db` 없음). `node server/index.js --config "$T/config.json"`.
- `curl -sS -G "http://127.0.0.1:<서버 포트>/recommend" --data-urlencode 'region=<지역>'`으로 확인하고 결과를 표로 적는다.
  1. 검암(옛 모양) → 200, `weather.badge` `'🥶 쌀쌀'`, `weather.hours` `[]`, `baseAt` `null`.
  2. 서울역(새 모양) → 200, `'☔ 12~14시 비'`, `[12,13,14]`, `baseAt` 값.
  3. 자정역 → 200, `'❄️ 23~1시 눈'`.
  4. 빈곳 → 503 `recommend-unavailable`.
  5. 없는곳 → 404 `unknown-region`.
  6. `/health`의 `recommend.picks`에 각 지역의 `baseAt`·`hours`가 있고, 가짜 API 출력의 `/v1/pick` 줄이 모두 `meal=lunch`를 달고 `auth=true`다.
  7. 가짜 API를 끈다. 곧바로(5분 안) 검암 → 200이고 `updatedAt`이 1번과 같다. 아직 받지 않은 대기역 → 503, `/health`의 `picks.대기역.error`가 `network`.
  8. 5분 밖: 5분 10초를 기다릴 수 있으면 기다린 뒤 검암 → 503이고 가짜 API를 다시 켜도 그 뒤 5분 동안은 503이다. 기다리지 않았으면 "새 캐시 테스트(`tests/server-cache-stale-limit.test.js`)와 `server-app`의 5분 경계 테스트로 대신함"이라고 적는다.
- 사이트를 띄워 보는 확인은 하지 않는다(`RECOMMEND_URL`이 운영 서버를 가리키고, 이 값은 고치지 않는다).
- Docker가 있으면 `docker build -f server/Dockerfile .`(실제 설정 파일을 빼고 Dockerfile의 복사 대상만 넣은 임시 컨텍스트로, 040과 같은 방법)과 `docker run --rm --network none <이미지> node -e "import('/app/server/reco.js').then((m) => console.log(m.classifyWeather('rain', [12, 13, 14]).badge))"` → `☔ 12~14시 비`. 쓸 수 없으면 "확인하지 못함".

#### 보고
이 파일 아래에 "## 완료 보고 (Codex)"를 쓰고 `docs/agents/worklog.md`에 한 줄을 더한다. 변경 파일 목록, 위 명령과 결과, 명세와 달라진 점·판단한 점(없으면 "없음"), 미해결·확인 필요를 적는다.

### 주의
- 실사이트 동작은 사용자가 확인한다: 배지와 작은 글씨의 시간대, 토글의 경고 모양(밝은·어두운 테마), 다른 탭에 갔다가 10분 뒤 돌아왔을 때 다시 받기, 그쪽 API를 멈췄을 때 경고 모양으로 꺼지고 되살렸을 때 돌아오는지, 경고 모양에서 토글을 누르면 평소의 꺼진 모양이 되고 한 번 더 누르면 다시 받아 보는지. 룰렛을 한 번 돌린 뒤에는 결과 카드가 열려 있어서, 그 상태로 돌아왔을 때는 문구와 배지만 바뀌고 업종은 바뀌지 않는다(설계 4.3절의 보호 장치). 브라우저로 띄워 보지 못했으면 "됐다"고 쓰지 말고 확인하지 못했다고 적는다.
- `js/app.js`는 Node 테스트가 없다. 판단은 2-5~2-8의 순수 함수에 두고, `js/app.js`는 그 결과를 DOM에 옮기기만 한다. `js/app.js`에서 판단 규칙을 따로 다시 쓰지 않는다.
- `createCache`가 실패를 5분간 기억하므로 테스트에서 "다시 불리는지"를 볼 때는 가짜 `now`를 5분 이상 넘긴다. 이번 추천 캐시는 TTL이 지나면 새 읽기를 **기다리므로**, 기존 테스트처럼 `await setImmediate()`로 다음 요청을 봐야 하는 경우가 줄어든다(가게·공지 쪽 테스트는 그대로 필요하다).
- `server-app` 테스트에서 지역 목록 캐시도 같은 5분 규칙을 따른다. 5분을 넘긴 요청은 지역 목록과 추천을 차례로 새로 받는다.
- 한국 날짜 경계: 한국 자정은 UTC 15:00이다. `START`(`2026-12-15T02:10:00.000Z`)는 한국 2026-12-15 11:10이다.
- 사이트 문구는 해요체, `docs/SETUP.md`는 문어체를 따른다. 문구는 2-1과 설계서 4.4절 표에서 한 글자도 바꾸지 않는다.
- `/health`와 `/recommend`는 공개 경로다. 토큰과 그쪽 API 주소를 응답에 넣지 않는다(기존 테스트가 검사한다).

## 완료 보고 (Codex)

추천 서버와 사이트가 옛 끼니 단위 응답과 새 예보 시간대 응답을 모두 처리한다. 서버는 받은 지 5분이 된 추천·지역 목록을 갱신한 뒤 응답한다. 사이트는 지역 선택이나 화면 복귀 시 해당 지역의 마지막 조회로부터 10분을 넘겼으면 다시 받는다. 경고 토글을 누르면 업종 선택을 유지한 채 추천을 끄고, 다시 켜면 즉시 재시도한다.

### 변경 파일

- 서버는 `server/cache.js`, `server/reco.js`, `server/app.js`에 캐시 사용 기한, 예보 시각·시간대 처리, 상태 정보를 반영했다.
- 사이트는 `js/recommend.js`, `js/app.js`, `js/config.js`, `index.html`, `css/style.css`에 요청·화면 상태와 시간대 표시, 화면 복귀 처리, 경고 스타일을 반영했다. bump는 `js/{animation,data,dialogs,notice-markup,notice-server,reveal,select,store-server}.js`의 모듈 참조도 갱신했다.
- `tests/{server-reco,server-app,recommend}.test.js`의 지정 기대값을 갱신하고 `tests/{server-cache-stale-limit,recommend-view}.test.js`를 추가했다.
- `README.md`, `docs/SETUP.md`의 지정 추천 설명과 이 지시서, `docs/agents/worklog.md`를 갱신했다.

### 셀프리뷰

수정 전 `npm test` 416개 통과를 확인한 뒤 `js/`, HTML·CSS 사본, before.sha·fixed.sha, status.before를 `/var/folders/z4/hwm9vlnd6yz22bcjvk_tl5980000gn/T/tmp.fMRr0c90uT`에 보관했다.

| 검사 | 결과 |
|---|---|
| npm run bump, 재실행 | 해시 92d456b4d266, 최초 11개 파일 변경. 재실행 시 0개. |
| npm test | 522개 통과. 실패·취소·건너뜀 0개. |
| git diff --check, git status --short | 공백 오류 없음. 기준 시점과 비교한 새 파일은 지정 테스트 2개뿐이다. 루트 node_modules·잠금 파일 없음. |
| shasum -c before.sha 및 fixed.sha | before.sha에서 지정 서버 파일 3개와 지정 기존 테스트 3개만 변경. 관리 화면·SQL 파일의 fixed.sha는 전부 일치. |
| js 사본·파일 목록 비교 | 사이트 파일 목록 동일. 버전 참조 외 차이는 app.js, recommend.js, config.js의 지정 주석·상수 두 줄뿐이다. |
| HTML·CSS 사본 비교 | HTML은 버전 외 토글·안내의 변경 전후 4줄, CSS는 추가 3줄과 삭제 0줄. |
| 셀프리뷰 7번 검색 | setInterval 0건, recommendToggle.disabled는 setControlsDisabled 1건. server/reco.js의 meal 0건, server/app.js의 meal: 'lunch' 1건. 옛 배지·점심시간 문구 0건. staleLimit은 추천과 지역 목록 2건, 서버의 ../js/recommend.js import는 버전 없는 1건. |
| server/node_modules를 임시 폴더로 옮긴 뒤 npm test | 522개 통과. 실패·취소·건너뜀 0개. 검사 후 원위치로 복구했다. |
| 임시 가짜 DOM 검사 | 요청 경쟁, 토글, 피드백 등 화면 연결 시나리오 12개 통과. |
| docker build -f server/Dockerfile . 및 docker run --rm --network none | 실제 설정을 제외한 복사 대상만 담은 컨텍스트에서 빌드 성공. 이미지에서 server/reco.js를 import해 얻은 배지는 ☔ 12~14시 비였다. |

### 임시 설정 기동 검사

임시 폴더에 가짜 API와 서버 설정을 만들고 루프백의 빈 고포트를 사용했다. 기동 시 확보한 자식 프로세스 PID(가짜 API 93404, 추천 서버 93405)로만 종료하고 종료를 확인했다.

| 요청·조건 | 확인 결과 |
|---|---|
| 검암, 옛 응답 | 200, 🥶 쌀쌀, hours [], baseAt null. |
| 서울역, 새 응답 | 200, ☔ 12~14시 비, hours [12,13,14], baseAt 2026-12-16T11:00:00+09:00. |
| 자정역 | 200, ❄️ 23~1시 눈, hours [23,0,1]. |
| 빈곳 / 없는곳 | 각각 503 recommend-unavailable / 404 unknown-region. |
| /health 및 가짜 API 요청 로그 | 조회한 네 지역의 baseAt·hours 확인. pick 요청 네 건 모두 meal=lunch, auth=true. |
| 가짜 API 종료 직후 | 검암은 200이고 최초 updatedAt과 동일. 미조회 대기역은 503, health 오류는 network. |
| 5분 경계 | 지시서 선택지에 따라 새 캐시 테스트와 server-app의 가짜 시계 테스트로 검증했다. 정확히 5분에 실패하면 503, 실패 후 5분 동안 재호출을 억제하고 이후 정상 응답을 받는다. |

### 판단 및 남은 확인

설계와 달라진 점은 없다. 운영 API·시트·폼과 실사이트는 사용하지 않았다. 실제 브라우저의 밝은·어두운 테마 경고 표시, 화면 복귀 갱신, 수동 선택과 열린 결과 카드 보존은 사용자 확인이 남아 있다.

## 완료 확인 (PM)

2026-12-16에 수정 회차 없이 완료로 본다.

- PM 직접 확인: `npm test` 522개 통과, 변경 파일 목록이 지시 범위와 맞는다.
- 명세게이트: 회송 2회 뒤 PASS. 1차 Must 2건(PM이 더한 `js/config.js` 변경이 범위·금지·셀프리뷰와 부딪침, 경고 모양에서 추천을 끌 방법이 없음), 재검수 Must 1건(문서 지시에 옛 전제가 남음). 경고 모양의 토글 동작은 사용자가 "누르면 끈다"로 정했다.
- reviewer: Must·Should 없음. 구현이 지시서와 줄 단위로 일치한다. Nit 4건.
- supervisor 적대검증: PASS. 가짜 그쪽 API를 붙여 서버를 띄웠고(옛 모양·새 모양·섞인 모양, 실제 5분 경과 뒤 503), 가짜 시계로 5분·10분·1시간·자정 넘김·동시 요청·응답 없음을 돌려 **옛 추천이 나가는 경로가 없음**을 확인했다. 가게·공지 캐시는 그대로다. 실제 `js/app.js`를 가짜 DOM에 올려 켜 둔 사람·꺼 둔 사람 × 받음·쓸 수 없음·대상 아님, 경고 모양에서 끄기와 다시 켜기, 받는 중 연타, 돌아왔을 때의 10분 경계, 직접 고른 업종·열린 카드·도는 룰렛의 보호, 지역 전환의 요청 경쟁, 의견 창 판단, 옛 서버 응답을 재현했다. 구현을 틀리게 바꾼 사본 56개 중 54개가 검출됐고 나머지 2개는 동작이 같은 변형이다.
- supervisor DoD 판정: 모든 항목 도달(셀프리뷰 8번은 보고 기준).

PM이 정한 것:
1. 고치지 않고 두는 것(모두 Nit):
   - 룰렛을 한 번 돌린 뒤에는 결과 카드가 열려 있어서, 그 뒤 돌아왔을 때 문구와 배지만 바뀌고 업종은 바뀌지 않는다. 지역·그룹을 바꾸거나 토글을 껐다 켜면 풀린다. 설계 4.3절의 보호 장치에서 나온 동작이다.
   - 쓸 수 없는 지역에서 쓸 수 없는 다른 지역으로 옮기면 오류 낭독이 다시 나오지 않는다. 다시 켰다가 또 실패할 때 같은 문장을 낭독 영역에 다시 넣어서 낭독기가 다시 읽지 않을 수 있다(기존 토글 켜기·끄기와 같은 방식).
   - 쓸 수 없는 상태에서 처음 켰다가 실패한 사람이 나중에 돌아와 추천을 받으면, 켜진 모양으로 적용되지만 처음 켰을 때의 안내(`#recommend-guide`)는 뜨지 않는다.
   - `docs/SETUP.md` 131행의 "미리 만들어 둔 값"이라는 표현.
2. 릴리스 준비를 고쳤다: README의 테스트 배지와 구조의 테스트 수를 522로, 기능 표의 의견 창 문장을 "AI 추천을 받아 켠 상태로 처음 룰렛 결과를 보면"으로 고쳤다. `npm run bump`를 다시 돌려 바뀌는 파일이 없음을 확인했다.
3. 요청의 `meal=lunch`를 빼는 일은 ai-selector-module의 배포가 끝난 뒤의 다음 작업이다.

사용자가 확인할 것: 배지와 기준 글씨의 시간대(그쪽 새 API가 배포된 뒤), 경고 모양이 밝은·어두운 화면에서 보이는 모양, 경고 모양에서 누르면 꺼지고 한 번 더 누르면 다시 받아 보는지, 다른 데 갔다가 10분 뒤 돌아왔을 때 다시 받는지. 사용자는 토글 동작을 직접 써 보고 판단하기로 했다.

## 후속 지시 (PM, 2026-12-16): 요청의 `meal=lunch`를 뺀다

- 회차: 041의 후속 단위 작업이다(완료 확인 3번에서 "그쪽 배포가 끝난 뒤의 다음 작업"으로 남겨 둔 것).
- 배경: 사용자가 ai-selector-module의 새 API가 배포됐다고 알렸다. PM이 운영 추천 서버(v2.8)의 `/health`에서 `recommend.picks.검암.error`가 `shape`로 바뀐 것을 확인했다(새 응답에 `meal`이 없어 v2.8이 모양 오류로 본다). 새 API의 `/v1/pick`은 `region`만 받고 모르는 인자는 무시한다(그쪽 `src/ai_selector/api/app.py`의 `def pick(region: str = Query(...))`).
- 착수 전 `npm test`는 522개 통과다.

### 고칠 것
1. `server/app.js` 147~148행: R-1 주석 한 줄을 지우고 `requestApi('/v1/pick', { region, meal: 'lunch' })`를 `requestApi('/v1/pick', { region })`로 바꾼다. 그 밖의 줄은 고치지 않는다.
2. `tests/server-app.test.js`
   - 99행의 기대 주소에서 `&meal=lunch`를 뺀다(`'http://api.test/v1/pick?region=%EA%B2%80%EC%95%94'`).
   - 441행 테스트의 이름에서 "요청에는 meal=lunch를 유지한다"를 "요청에는 region만 보낸다"로 바꾸고, 458행의 기대 주소에서 `&meal=lunch`를 뺀다.
   - 16행의 `PICK`(`meal: 'lunch'`가 든 옛 모양 응답)과 466~467행(응답의 `meal`이 다른 값이어도 받는다)은 **그대로 둔다.** 응답 쪽은 옛 모양도 계속 받는다.
3. `tests/server-reco.test.js`는 고치지 않는다(응답 읽기 테스트다).
4. `docs/SETUP.md` 131행: 요청 주소를 `GET /v1/pick?region=<지역>`으로 고치고, 041에서 더한 "`meal=lunch`는 지금 운영 중인 옛 API가 요구해서 붙이며 … 그쪽 배포가 끝나면 뺀다"는 뜻의 문장을 지운다. 같은 줄의 "미리 만들어 둔 값을 받아 쓴다"는 "예보 발표 시각마다 새로 만들어 둔 값을 받아 쓴다"로 고친다. 그 밖의 문장은 그대로 둔다.
5. `server/reco.js`와 사이트(`js/`)는 고치지 않는다. `npm run bump`는 돌려도 바뀌는 파일이 없어야 한다(서버 파일만 고쳤다).

### 하지 말 것
- 위에 적지 않은 곳을 고치지 않는다. 테스트를 지우지 않는다(522개 그대로여야 한다).
- 운영 서버·그쪽 운영 API·실제 DB·시트·폼에 접속하지 않는다. `server/config.json`을 읽지 않는다. 커밋하지 않는다.
- 프로세스를 띄우면 받아 둔 PID로만 끝낸다. `pkill`·`killall` 같은 패턴 종료를 쓰지 않는다.

### 완료 조건
- `npm test` 522개 통과, 실패·건너뜀 0개.
- `grep -rn "meal" server/app.js` 결과 없음. `grep -n "meal=lunch" tests/server-app.test.js docs/SETUP.md` 결과 없음.
- `git diff --check` 통과. `npm run bump` 변경 0개.
- 이 절 아래에 "## 후속 보고 (Codex)"를 쓰고(바꾼 줄, 실행한 명령과 결과) `docs/agents/worklog.md`에 한 줄을 더한다.

## 후속 보고 (Codex)

- `server/app.js`에서 R-1 주석과 요청의 `meal` 인자를 지웠다. `tests/server-app.test.js`의 예상 URL 두 곳과 테스트 이름 한 곳을 바꿨다. `docs/SETUP.md`에는 지역만 보내는 URL과 예보 발표 시각 기준의 추천 갱신을 반영하고 전환 배포 안내를 지웠다.
- `npm test` 결과 522개 통과, 실패·건너뜀 0개였다.
- `grep -rn "meal" server/app.js`와 `grep -n "meal=lunch" tests/server-app.test.js docs/SETUP.md` 모두 일치하는 줄이 없었다.
- `git diff --check`를 통과했고 `npm run bump` 결과 변경 파일은 0개였다.

## 후속 확인 (PM)

2026-12-16에 완료로 본다. 한 줄짜리 변경이라 reviewer와 적대검증을 따로 부르지 않고 PM이 직접 확인했다.

- `server/app.js`의 요청이 `requestApi('/v1/pick', { region })`이고 R-1 주석이 지워졌다. 이 파일에 `meal`이라는 글자가 없다.
- `tests/server-app.test.js`의 기대 주소 두 곳과 테스트 이름 한 곳만 바뀌었다. 응답의 `meal`을 받아 주는 테스트는 그대로다.
- `docs/SETUP.md` 131행이 `GET /v1/pick?region=<지역>`과 "예보 발표 시각마다 새로 만들어 둔 값"으로 바뀌었다.
- `npm test` 522개 통과, `git diff --check` 통과.

이것으로 v2.9 서버는 그쪽의 새 API만을 전제로 요청한다. 응답 쪽은 옛 모양(`meal` 있음, `hours` 없음)도 계속 받는다.

## 후속 지시 2 (PM, 2026-12-16): 오류 표시를 토글에서 배지로 옮긴다

- 회차: 041의 후속 단위 작업이다. 사용자가 로컬에서 직접 보고 정했다.
- 배경: 경고 모양의 토글(빨간 테두리, 빨간 굵은 글씨)이 **켜진 것처럼 보인다.** 이 사이트에서 색 있는 테두리는 "켜짐"의 표시다(켜진 토글은 주황 테두리와 연한 주황 배경). 빨간 테두리도 같은 뜻으로 읽힌다. 꺼졌다는 단서가 작은 스위치 하나뿐이다.
- 결정(사용자, 2026-12-16): **토글은 평소의 꺼진 모양 그대로 두고, 토글 옆 배지 자리에 빨간 배지 `⚠️ 추천 오류`를 붙인다.** 토글 아래 설명 문구는 그대로 둔다. 토글을 눌렀을 때의 동작(7-4)은 바꾸지 않는다.
- 원칙: 토글에는 색 테두리를 쓰지 않는다. 색 테두리는 켜짐 전용이다. 토글의 글자도 바꾸지 않는다.
- 착수 전 `npm test`는 522개 통과다.

### 바뀐 뒤의 화면 (추천을 켜 둔 사람이 쓸 수 없을 때)
```
추천  [🤖 AI 메뉴 추천 ○]  ⚠️ 추천 오류
      지금은 AI 추천을 불러올 수 없어요. 업종을 직접 골라 주세요
```
토글은 꺼 둔 사람의 토글과 글자·테두리·배경·스위치가 완전히 같다. 꺼 둔 사람이 쓸 수 없을 때는 지금처럼 배지도 설명 문구도 없다.

### 고칠 것
1. `js/recommend.js`
   - `RECOMMEND_ERROR_LABEL`을 지우고 `export const RECOMMEND_ERROR_BADGE = '⚠️ 추천 오류';`를 둔다.
   - `recommendationView`의 출력에서 **`toggleLabel`과 `toggleWarning`을 없애고 `badgeWarning`(불리언)을 더한다.** 출력 키는 `rowHidden, togglePressed, badge, badgeWarning, messageHidden, summary, details, hideGuide` 여덟 개가 된다.
   - 2-5 표의 6번 행(`unavailable`, `enabled: true`)만 달라진다: `togglePressed: false`(그대로), `badge: RECOMMEND_ERROR_BADGE`, `badgeWarning: true`, `messageHidden: false`, `summary: RECOMMEND_ERROR_MESSAGE`, `details: ''`, `hideGuide: true`. 나머지 행은 `badgeWarning: false`이고 `badge`는 지금 그대로다(5번 행은 `result.badge`, 그 밖은 `''`).
   - 그 밖의 함수와 상수(`RECOMMEND_LABEL` 포함)는 그대로 둔다. `RECOMMEND_LABEL`을 쓰는 곳이 없어지면 지운다.
2. `js/app.js`의 `renderRecommendation`
   - 토글에 `is-warning` 클래스를 붙이는 줄과 토글 글자(`els.recommendToggleLabel.textContent`)를 바꾸는 줄을 지운다. `els.recommendToggleLabel`과 그 요소 조회도 지운다.
   - 배지: `els.recommendBadge.textContent = view.badge;`, `els.recommendBadge.hidden = !view.badge;`(지금 그대로)에 `els.recommendBadge.classList.toggle('is-warning', view.badgeWarning);`를 더한다.
   - 문구 자리의 경고 표시는 `view.badgeWarning`으로 판단한다: `els.recommendMessage.classList.toggle('is-warning', view.badgeWarning);`
   - 그 밖의 줄(토글 클릭, 다시 받기, 낭독)은 고치지 않는다.
3. `index.html`: 041에서 토글 글자를 감싼 `<span id="recommend-toggle-label">`을 걷어 내고 토글 버튼을 041 전의 모양(`🤖 AI 메뉴 추천 <span class="recommend-switch" aria-hidden="true"></span>`)으로 되돌린다. 안내 첫 줄(041에서 바꾼 것)은 그대로 둔다.
4. `css/style.css`: `.recommend-toggle.is-warning { … }` 한 줄을 지우고 그 자리에 다음 한 줄을 둔다. 다른 줄은 고치지 않는다.
   ```css
   .recommend-badge.is-warning { background: transparent; color: var(--notice-red); box-shadow: inset 0 0 0 1px var(--notice-red); }
   ```
   (배지의 테두리는 `box-shadow`로 그려 크기가 변하지 않게 한다. 새 색 값을 만들지 않는다.)
5. `tests/recommend-view.test.js`: `recommendationView` 테스트의 기대값을 위 1번에 맞춘다(키 여덟 개, 6번 행의 `badge`·`badgeWarning`, 나머지 행의 `badgeWarning: false`). `toggleLabel`·`toggleWarning`·`RECOMMEND_ERROR_LABEL`을 쓰는 단언은 새 필드로 바꾼다. **테스트를 지우지 않는다**(검사하던 경우의 수는 그대로 두고 기대값만 바꾼다). 문구 상수를 검사하는 테스트가 있으면 `RECOMMEND_ERROR_BADGE === '⚠️ 추천 오류'`로 바꾼다.
6. 문서
   - `docs/SETUP.md` 146행: "켜 둔 토글은 꺼진 모양의 `⚠️ AI 추천 오류`로 표시하고"를 "켜 둔 사람에게는 토글을 평소의 꺼진 모양으로 그리고 그 옆에 빨간 배지 `⚠️ 추천 오류`를 붙이며"로 고친다. 그 문장의 나머지(설명 문구, 꺼 둔 사람, 토글을 눌렀을 때)는 그대로 둔다. "경고 모양의 토글"이라는 표현이 남아 있으면 "오류 배지가 떠 있을 때 토글"로 고친다.
   - `README.md` 47행: "켜 둔 토글이 `⚠️ AI 추천 오류`로 꺼진 모양이 돼요."를 "토글이 꺼지고 옆에 `⚠️ 추천 오류` 배지가 떠요."로 고친다. 이어지는 "누르면 추천이 꺼지고, 한 번 더 누르면 다시 받아 봐요."는 그대로 둔다.
7. `npm run bump`를 실행한다(사이트 파일이 바뀌었으므로 `?v=`가 바뀐다).

### 하지 말 것
- 토글을 눌렀을 때의 동작, 다시 받기, 낭독 규칙, 서버 코드를 고치지 않는다. `js/config.js`를 고치지 않는다.
- 토글에 색 테두리·색 글자·`disabled`를 주지 않는다. 모달·알림 띠를 만들지 않는다.
- 위에 적지 않은 곳을 고치지 않는다. 커밋하지 않는다. 운영 서버·그쪽 운영 API·실제 DB·시트·폼에 접속하지 않는다.
- 프로세스를 띄우면 받아 둔 PID로만 끝낸다. `pkill`·`killall` 같은 패턴 종료를 쓰지 않는다.

### 완료 조건
- `npm test` 통과, 실패·건너뜀 0개. 테스트 수가 522에서 줄지 않는다.
- `grep -rn "toggleLabel\|toggleWarning\|RECOMMEND_ERROR_LABEL\|recommend-toggle-label\|recommendToggleLabel" js index.html css tests` 결과 없음. `grep -rn "AI 추천 오류" js index.html css docs/SETUP.md README.md` 결과 없음(낭독 문구 `AI 메뉴 추천을 불러오지 못했어요`는 다른 문장이라 걸리지 않는다).
- `grep -n "recommend-toggle.is-warning" css/style.css` 결과 없음, `grep -c "recommend-badge.is-warning" css/style.css`가 1.
- `git diff --check` 통과. `npm run bump`를 한 번 더 돌리면 변경 0개.
- 이 절 아래에 "## 후속 보고 2 (Codex)"를 쓰고 `docs/agents/worklog.md`에 한 줄을 더한다.

## 후속 보고 2 (Codex)

- 추천을 켜 둔 상태에서 불러오기에 실패하면 토글을 평소의 꺼진 모양으로 그리고, 옆에 빨간 배지 `⚠️ 추천 오류`와 기존 설명을 표시한다. 추천을 꺼 둔 경우에는 배지와 설명을 모두 숨긴다.
- 화면 상태 테스트의 모든 기존 경우를 유지하면서 여덟 개 출력 키와 오류 배지를 검사하도록 기대값을 바꿨다. README와 SETUP의 오류 표시 설명도 갱신했다.
- `npm test` 결과 522개 통과, 실패·건너뜀 0개였다. 지정된 grep 검사에서 이전 필드·요소·문구와 토글 경고 스타일은 0건, 배지 경고 스타일은 1건이었다. `git diff --check`를 통과했다.
- `npm run bump`가 버전 참조를 b8ee1383854d로 갱신했다(11개 파일). 한 번 더 실행했을 때 변경은 0개였다.

## 후속 확인 2 (PM)

2026-12-16에 완료로 본다. 표시만 바꾸는 작은 변경이라 reviewer와 적대검증을 따로 부르지 않고 PM이 직접 확인했다. 화면에서 보이는 모양은 사용자가 로컬에서 확인한다.

- `recommendationView`의 출력이 여덟 키(`rowHidden, togglePressed, badge, badgeWarning, messageHidden, summary, details, hideGuide`)이고, 켜 둔 사람이 쓸 수 없을 때만 `badge`가 `⚠️ 추천 오류`, `badgeWarning`이 참이다.
- `js/app.js`의 `renderRecommendation`은 토글의 글자와 클래스를 건드리지 않고, 배지와 문구 자리에만 `is-warning`을 붙인다.
- `index.html`의 토글 버튼이 041 전의 모양으로 돌아갔다. `css/style.css`에서 토글의 경고 규칙이 없어지고 배지의 경고 규칙 한 줄이 생겼다.
- 옛 이름(`toggleLabel`, `toggleWarning`, `RECOMMEND_ERROR_LABEL`, `recommend-toggle-label`)과 옛 문구(`AI 추천 오류`)가 코드·문서에 남아 있지 않다.
- `npm test` 522개 통과, `git diff --check` 통과. 버전 `b8ee1383854d`.

## 후속 지시 3 (PM, 2026-12-16): 토글은 저장된 설정을 그대로 보여 준다

- 회차: 041의 후속 단위 작업이다. 사용자가 후속 2의 화면을 로컬에서 직접 써 보고 정했다.
- 배경: 후속 2까지의 화면은 추천을 쓸 수 없을 때 토글을 언제나 꺼진 모양으로 그린다. 그래서 토글을 눌러 켜도(설정 on → 다시 받기 → 실패) 꺼진 모양, 한 번 더 눌러 꺼도 꺼진 모양이다. **보이는 것이 전부 꺼진 모양이라 방금 누른 것이 켠 것인지 끈 것인지 알 수 없다.**
- 결정(사용자, 2026-12-16): **토글은 저장된 설정을 그대로 보여 준다.** 설정이 켜짐이면 추천을 쓸 수 없어도 토글은 켜진 모양이다. 추천을 쓸 수 없다는 것은 토글 옆의 빨간 배지 `⚠️ 추천 오류`와 아래 설명 문구가 알린다. 역할을 나눈다: 토글 = 설정(켜짐·꺼짐), 배지 = 추천의 상태.
- 이 결정은 설계서 R-5의 "토글을 끈 모양으로 보여 준다"를 바꾼다. 그때의 걱정(토글이 켜져 있으면 추천이 적용된 줄 안다)은 토글 바로 옆의 빨간 배지로 덜어 낸다.
- 착수 전 `npm test`는 522개 통과다.

### 바뀐 뒤의 화면과 동작 (추천을 쓸 수 없을 때)

| 저장된 설정 | 화면 | 토글을 누르면 |
|---|---|---|
| 켜짐 | 토글 **켜진 모양**(평소의 켜짐과 같은 주황 테두리·배경·스위치) + 빨간 배지 `⚠️ 추천 오류` + 설명 문구 | 꺼진다. 설정 `off`, 배지와 설명 문구가 사라진다. 다시 받지 않는다. 켜져 있던 업종과 열린 결과 카드는 그대로다(지금과 같다) |
| 꺼짐 | 토글 꺼진 모양. 배지·설명 문구 없음(지금과 같다) | **바로 켜진 모양 + 빨간 배지 + 설명 문구가 되고**, 그 자리에서 다시 받아 본다(토글에 `aria-busy`). 받으면 배지가 사라지고 추천이 적용된다. 실패하면 켜진 모양 + 배지 그대로다 |

### 고칠 것
1. `js/recommend.js`의 `recommendationView`: `togglePressed`를 언제나 `enabled`로 한다(`warning ? false : enabled` → `enabled`). 그 밖의 출력(`badge`, `badgeWarning`, `messageHidden`, `summary`, `details`, `hideGuide`, `rowHidden`)은 그대로다.
2. `js/app.js`의 토글 클릭 처리 중 "꺼 둔 상태에서 누름 → 켜면서 다시 받아 본다" 경로: `storage.set(RECOMMEND_KEY, 'on');` 다음, `void loadRecommendation({ source: 'retry' });` **앞에** `renderRecommendation();`을 한 줄 더한다. 누르는 즉시 켜진 모양과 배지가 보이게 하기 위해서다(이어서 `loadRecommendation`이 `aria-busy`를 붙인다). 같은 처리의 주석 "경고 모양에서 누름 → 끈다"는 "오류 배지가 떠 있을 때(설정 켜짐) 누름 → 끈다"로 고친다. 그 밖의 줄은 고치지 않는다.
3. `tests/recommend-view.test.js`: `recommendationView`의 6번 행(`unavailable`, `enabled: true`) 기대값에서 `togglePressed`를 `true`로 바꾼다. "어떤 `outcome`·`pending`에서도 `togglePressed === enabled`"를 모든 조합(`outcome` 네 가지 × `enabled` × `pending`)으로 단언하는 테스트를 하나 더한다. 다른 기대값은 그대로다.
4. 문서
   - `docs/SETUP.md` 146행: "켜 둔 사람에게는 토글을 평소의 꺼진 모양으로 그리고 그 옆에 빨간 배지 `⚠️ 추천 오류`를 붙이며"를 "켜 둔 사람에게는 토글을 켜진 모양 그대로 두고 그 옆에 빨간 배지 `⚠️ 추천 오류`를 붙이며"로 고친다. 토글을 눌렀을 때의 설명은 "오류 배지가 떠 있을 때 토글을 누르면 추천을 끄고(업종 선택은 유지), 꺼진 토글을 다시 누르면 켜면서 새로 받는다"의 뜻이 되게 맞춘다.
   - `README.md` 47행: "추천을 받지 못하면 토글이 꺼지고 옆에 `⚠️ 추천 오류` 배지가 떠요. 누르면 추천이 꺼지고, 한 번 더 누르면 다시 받아 봐요."를 "추천을 받지 못하면 토글 옆에 `⚠️ 추천 오류` 배지가 떠요. 토글을 끄면 배지가 사라지고, 다시 켜면 추천을 새로 받아 봐요."로 고친다.
5. `npm run bump`를 실행한다.

### 하지 말 것
- 배지·설명 문구·낭독 규칙·다시 받기·의견 기능(`recommendOn`은 지금처럼 `enabled && outcome === 'ok'`)·서버 코드·`js/config.js`·`index.html`·`css/style.css`를 고치지 않는다.
- 토글에 경고용 색·글자·`disabled`를 주지 않는다. 켜진 모양은 평소의 켜짐과 완전히 같다.
- 위에 적지 않은 곳을 고치지 않는다. 커밋하지 않는다. 운영 서버·그쪽 운영 API·실제 DB·시트·폼에 접속하지 않는다.
- 프로세스를 띄우면 받아 둔 PID로만 끝낸다. `pkill`·`killall` 같은 패턴 종료를 쓰지 않는다.

### 완료 조건
- `npm test` 통과, 실패·건너뜀 0개. 테스트 수가 522에서 줄지 않는다.
- `grep -n "togglePressed" js/recommend.js`의 결과가 `togglePressed: enabled,` 한 줄이다.
- `git diff --check` 통과. `npm run bump`를 한 번 더 돌리면 변경 0개.
- 이 절 아래에 "## 후속 보고 3 (Codex)"를 쓰고 `docs/agents/worklog.md`에 한 줄을 더한다.

## 후속 보고 3 (Codex)

- 추천 토글은 오류가 나도 저장된 설정을 그대로 표시한다. 오류 상태에서 껐다가 다시 켜면 재요청 전에 화면을 갱신해 켜진 토글과 오류 배지를 즉시 보여 준다. README와 SETUP에도 이 동작을 반영했다.
- 오류 상태에서 켜진 토글의 기대값을 수정하고, 추천 결과 네 가지 × 설정 두 가지 × 대기 여부 두 가지의 16개 조합을 검사하는 테스트를 추가했다.
- `npm test` 결과 523개 통과, 실패·건너뜀 0개였다. `grep -n "togglePressed" js/recommend.js` 결과는 92행의 `togglePressed: enabled,` 한 줄이었다. `git diff --check`도 통과했다.
- `npm run bump`가 11개 파일의 버전 참조를 `8bbbb5f3113b`로 갱신했다. 재실행 결과 변경은 0개였다.

## 후속 지시 4 (PM, 2026-12-16): 오류 표시를 배지에서 토글로 되돌린다

- 회차: 041의 후속 단위 작업이다. 후속 3(토글은 저장된 설정을 그대로 보여 준다)에 이어 사용자가 정했다. PM이 후속 3의 결과를 확인했다(`npm test` 523개 통과, `togglePressed: enabled`).
- 결정(사용자, 2026-12-16): 토글을 켜진 모양으로 보여 주기로 했으므로, **오류 표시는 토글 옆의 배지가 아니라 처음 방식대로 토글 자체에 둔다.** 처음에 빨간 토글이 문제였던 것은 "꺼진 상태인데 켜진 것처럼 보여서"였다. 이제는 실제로 켜진 상태를 뜻하므로 어긋나지 않는다.
- 색의 뜻: 주황 켜진 토글 = 켜짐·정상, **빨간 켜진 토글 = 켜짐·추천을 쓸 수 없음**, 회색 토글 = 꺼짐.
- 착수 전 `npm test`는 523개 통과다.

### 바뀐 뒤의 화면 (설정이 켜짐인데 추천을 쓸 수 없을 때)
```
추천  [⚠️ AI 추천 오류 ●]
      지금은 AI 추천을 불러올 수 없어요. 업종을 직접 골라 주세요
```
토글은 켜진 모양(`aria-pressed="true"`, 스위치가 오른쪽)이고 글자가 `⚠️ AI 추천 오류`, 테두리·글씨·스위치가 빨간색이다. 토글 옆 배지는 없다. 토글을 눌렀을 때의 동작은 후속 3 그대로다(누르면 꺼지고 평소의 꺼진 토글이 된다. 꺼진 토글을 누르면 바로 빨간 켜진 토글이 되고 그 자리에서 다시 받아 본다).

### 고칠 것
1. `js/recommend.js`
   - `RECOMMEND_ERROR_BADGE`를 지우고 `export const RECOMMEND_ERROR_LABEL = '⚠️ AI 추천 오류';`를 둔다. `RECOMMEND_LABEL = '🤖 AI 메뉴 추천'`이 없어졌으면 다시 둔다.
   - `recommendationView`의 출력 키를 `rowHidden, togglePressed, toggleLabel, toggleWarning, badge, messageHidden, summary, details, hideGuide` 아홉 개로 한다(`badgeWarning`을 없애고 `toggleLabel`·`toggleWarning`을 되살린다).
     - `togglePressed`: 언제나 `enabled`(후속 3 그대로).
     - `toggleWarning`: `outcome === 'unavailable' && enabled`.
     - `toggleLabel`: `toggleWarning`이면 `RECOMMEND_ERROR_LABEL`, 아니면 `RECOMMEND_LABEL`.
     - `badge`: 받음이고 꺼 둔 사람일 때만 `result.badge`, 그 밖은 `''`(쓸 수 없을 때 배지를 내지 않는다).
     - `messageHidden`, `summary`, `details`, `hideGuide`, `rowHidden`은 지금 그대로다.
2. `js/app.js`의 `renderRecommendation`
   - 토글: `els.recommendToggle.classList.toggle('is-warning', view.toggleWarning);`와 `els.recommendToggleLabel.textContent = view.toggleLabel;`을 되살린다. `els`에 `recommendToggleLabel: $('recommend-toggle-label'),`을 되살린다.
   - 배지: `is-warning` 클래스를 붙이는 줄을 지운다(`textContent`와 `hidden`만 남는다).
   - 문구 자리: `els.recommendMessage.classList.toggle('is-warning', view.toggleWarning);`
   - 토글 클릭 처리와 그 밖의 줄은 고치지 않는다(후속 3의 `renderRecommendation();` 한 줄 포함).
3. `index.html`: 토글의 글자를 다시 `<span id="recommend-toggle-label">🤖 AI 메뉴 추천</span>`으로 감싼다(스위치 `span`은 그 뒤에 그대로).
4. `css/style.css`: `.recommend-badge.is-warning { … }` 한 줄을 지우고 그 자리에 다음 두 줄을 둔다. 다른 줄은 고치지 않는다.
   ```css
   .recommend-toggle.is-warning { border-color: var(--notice-red); background: var(--surface); color: var(--notice-red); font-weight: 600; }
   .recommend-toggle.is-warning .recommend-switch { background: var(--notice-red); }
   ```
   (이 두 줄은 켜진 모양의 규칙 `.recommend-toggle[aria-pressed='true'] …`보다 뒤에 있고 구체도가 같아서, 빨간 상태에서는 주황 테두리·배경·스위치를 덮는다. 스위치의 손잡이 위치(오른쪽)는 켜진 모양의 규칙이 그대로 정한다.)
5. `tests/recommend-view.test.js`: `recommendationView`의 기대값을 위 1번에 맞춘다(키 아홉 개, 6번 행은 `togglePressed: true`, `toggleLabel: RECOMMEND_ERROR_LABEL`, `toggleWarning: true`, `badge: ''`. 나머지 행은 `toggleLabel: RECOMMEND_LABEL`, `toggleWarning: false`). 후속 3에서 더한 "`togglePressed === enabled`" 테스트는 그대로 둔다. **테스트를 지우지 않는다.**
6. 문서
   - `docs/SETUP.md` 146행: 켜 둔 사람에게 보이는 모양을 "토글이 켜진 채 글자가 `⚠️ AI 추천 오류`로 바뀌고 빨간색으로 표시되며"의 뜻으로 고친다. 배지에 대한 말을 지운다. 토글을 눌렀을 때의 설명은 "이때 토글을 끄면 평소의 꺼진 모양으로 돌아가고(업종 선택은 유지), 다시 켜면 그 자리에서 새로 받는다"의 뜻이 되게 맞춘다.
   - `README.md` 47행: "추천을 받지 못하면 토글 옆에 `⚠️ 추천 오류` 배지가 떠요. 토글을 끄면 배지가 사라지고, 다시 켜면 추천을 새로 받아 봐요."를 "추천을 받지 못하면 켜 둔 토글이 빨간 `⚠️ AI 추천 오류`로 바뀌어요. 토글을 끄면 평소 모양으로 돌아가고, 다시 켜면 추천을 새로 받아 봐요."로 고친다.
7. `npm run bump`를 실행한다.

### 하지 말 것
- 토글 클릭 처리, 다시 받기, 낭독 규칙, 의견 기능, 서버 코드, `js/config.js`를 고치지 않는다.
- 토글을 `disabled`로 만들지 않는다. 모달·알림 띠를 만들지 않는다.
- 위에 적지 않은 곳을 고치지 않는다. 커밋하지 않는다. 운영 서버·그쪽 운영 API·실제 DB·시트·폼에 접속하지 않는다.
- 프로세스를 띄우면 받아 둔 PID로만 끝낸다. `pkill`·`killall` 같은 패턴 종료를 쓰지 않는다.

### 완료 조건
- `npm test` 통과, 실패·건너뜀 0개. 테스트 수가 523에서 줄지 않는다.
- `grep -rn "badgeWarning\|RECOMMEND_ERROR_BADGE\|recommend-badge.is-warning" js index.html css tests` 결과 없음. `grep -rn "추천 오류 배지\|⚠️ 추천 오류" js index.html css docs/SETUP.md README.md` 결과 없음.
- `grep -c "recommend-toggle.is-warning" css/style.css`가 2, `grep -c 'id="recommend-toggle-label"' index.html`이 1.
- `git diff --check` 통과. `npm run bump`를 한 번 더 돌리면 변경 0개.
- 이 절 아래에 "## 후속 보고 4 (Codex)"를 쓰고 `docs/agents/worklog.md`에 한 줄을 더한다.

## 후속 보고 4 (Codex)

- 추천을 켜 둔 상태에서 추천을 받을 수 없으면 토글이 켜진 채로 빨간 테두리·글씨·스위치와 `⚠️ AI 추천 오류`를 표시한다. 기존 설명 문구는 토글 아래에 표시하며, 날씨 배지는 정상 응답을 받았고 추천을 꺼 둔 경우에만 표시한다.
- 화면 상태 테스트에서 아홉 개 출력 키와 상태별 토글 글자·경고 여부·배지 값을 검사한다. 저장된 설정과 토글 상태가 일치하는지 검사하는 16개 조합도 통과했다. README와 SETUP의 화면 설명을 갱신했다.
- `npm test` 결과 523개 통과, 실패·건너뜀 0개였다. 지정된 grep 검사에서 이전 배지 필드·스타일·문구는 0건, 토글 경고 스타일은 2건, 토글 글자 요소 ID는 1건이었다.
- `git diff --check`를 통과했다. `npm run bump`는 11개 파일의 버전 참조를 `93d6ff6556d2`로 갱신했고 재실행 시 변경은 0개였다.

## 후속 확인 3·4 (PM)

2026-12-16에 완료로 본다. 둘 다 화면 표시를 바꾸는 작은 변경이라 reviewer와 적대검증을 따로 부르지 않고 PM이 직접 확인했다. 화면에서 보이는 모양과 써 본 느낌은 사용자가 로컬에서 확인하며 정했다.

- 후속 3: `recommendationView`의 `togglePressed`가 언제나 `enabled`다. 꺼진 토글을 눌러 켜는 경로에서 `renderRecommendation()`을 먼저 부른 뒤 다시 받는다.
- 후속 4: 출력 키가 아홉 개(`rowHidden, togglePressed, toggleLabel, toggleWarning, badge, messageHidden, summary, details, hideGuide`)이고, 설정이 켜짐인데 쓸 수 없을 때 `togglePressed: true`, `toggleLabel: '⚠️ AI 추천 오류'`, `toggleWarning: true`, `badge: ''`다. `css/style.css`에 토글의 경고 규칙 두 줄(테두리·배경·글씨, 스위치)이 있고 배지의 경고 규칙은 없다. `index.html`의 토글 글자가 다시 `span#recommend-toggle-label`로 감싸졌다. 배지 방식의 이름과 문구가 코드·문서에 남아 있지 않다.
- `npm test` 523개 통과, `git diff --check` 통과. 버전 `93d6ff6556d2`. README의 테스트 수를 523으로 맞췄다.

오류 표시의 최종 모양(2026-12-16, 사용자 결정): **토글은 저장된 설정을 그대로 보여 준다.** 설정이 켜짐인데 추천을 쓸 수 없으면 토글은 켜진 모양인 채 글자가 `⚠️ AI 추천 오류`, 테두리·글씨·스위치가 빨간색이고 아래에 설명 문구가 뜬다. 누르면 꺼지고(평소의 꺼진 토글), 꺼진 토글을 누르면 바로 빨간 켜진 토글이 되면서 그 자리에서 다시 받아 본다. 이 모양에 이르기까지 네 번 바뀌었다: ① 꺼진 모양 + 빨간 테두리·글자(켜진 것처럼 보임) → ② 평소의 꺼진 모양 + 옆의 빨간 배지(눌러도 늘 꺼진 모양이라 켰는지 껐는지 알 수 없음) → ③ 켜진 모양 + 옆의 빨간 배지 → ④ 켜진 모양 + 토글 자체의 빨간 표시(최종).

