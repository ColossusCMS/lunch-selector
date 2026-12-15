# 038 추천을 ai-selector-module API에서 받기 (서버 + 프론트 소폭)

## 지시 (PM)
- 설계서: `docs/design/2026-12-15/db-stores-and-reco-api-design.md`. 이번 범위는 **5절(사이클 038)**이다. 2절의 결정 D-5(날씨 값은 `/v1/pick`이 추천과 함께 준다)와 D-6(API에 추천이 없으면 추천 없음, 자체 AI·분류·규칙·Open-Meteo·호출 기록·Claude CLI를 전부 걷어낸다), 8절 4번(038은 v2.8.1)과 6번(날씨는 분류만 받는다)은 사용자와 합의했다(2026-12-15).
- 앞선 작업: 037(가게 목록을 DB에서 읽기). **037은 2026-12-15에 수정 회차 없이 완료됐고(적대검증 PASS, DoD 13/13) 구현은 작업트리에 커밋되지 않은 채 들어 있다.** 038은 그 위에서 한다. 037 완료 뒤 PM이 README 테스트 배지를 301로 고쳤고 037 지시서 아래에 "완료 확인 (PM)"을 붙였다. 작업을 시작할 때 `git status --short`와 `git diff --stat`으로 그 시점의 상태를 확인하고 보고에 적는다.
- 회차: 최초. 명세게이트(2026-12-15) 1차 FAIL의 지적 8건(Must 2, Should 4, Nit 2)과 재검수의 Must 1건(옛 설정 상수의 값이 grep 1에 걸림)을 모두 반영했다. 두 번째 재검수 PASS.
- 작업 시작 시점의 저장소: `main` = `415979a`. 작업트리에 037의 미커밋 변경(`server/stores.js`, `server/store-db.js`, `server/package.json`, `server/package-lock.json`, `server/app.js`의 `/stores`, `server/index.js`, `js/store-server.js`, `js/data.js`, `js/app.js`, 테스트 3개, 문서 등)이 있다. 그대로 두고 그 위에서 작업한다. 이번 작업과 무관한 미추적 파일(`docs/design/2026-11-27/store-ledger-requirements.md`, `docs/research/`)과 `.DS_Store` 변경은 건드리지 않는다.
- 시작 시점의 테스트 수: 037 완료 시점의 수다. 코덱스가 작업 전에 `npm test`로 확인해 보고에 적는다(037 완료 보고 기준 301개).

### 배경
지금 추천 서버(`server/`)는 `/recommend` 요청을 받으면 스스로 Open-Meteo에서 날씨를 받고, 구글 시트에서 업종을 읽고, Claude CLI로 업종과 문구를 고르게 하며, 그동안은 날씨 규칙으로 답한다. 사용자는 이 일을 2026-12-02에 분리한 프로젝트 `ai-selector-module`에 넘기기로 했다. 그 프로젝트는 기상청 예보를 수집해 지역별·끼니별 추천을 미리 만들어 DB에 넣고, 내부망 API(`GET /v1/pick`)로 내어 준다. 추천 서버는 이 값을 받아 사이트가 지금 받는 모양으로 바꿔 건네기만 한다. 스스로 AI를 부르지 않고 날씨도 받지 않는다.

API 계약(다른 프로젝트 소유, 읽기만 한다):
- `projects/ai-selector-module/docs/design/2026-12-15/phase2-pick-endpoint-addendum.md` 3절(요청·응답·오류)과 7절(`weather_class`)
- `projects/ai-selector-module/docs/design/2026-12-14/phase2-reco-design.md` 9.1~9.3절(인증, 오류 모양, `GET /v1/regions` 응답)

요약하면 다음과 같다.
- `GET {url}/v1/pick?region=<지역>&meal=lunch`, 머리말 `Authorization: Bearer <token>`. 200 응답은 일곱 필드 `{ region, date, meal, state, categories, message, weather_class }`다. 추천이 없으면 `categories`는 `[]`, `message`와 `weather_class`는 `null`이고 이유는 `state`에 있다. 이 경우도 200이다. 앞으로 필드가 늘 수 있으니 모르는 필드는 무시한다.
- `weather_class`는 `cold`, `hot`, `rain`, `snow`, `mild` 조각을 `+`로 이은 글자다(예: `cold+rain`). `mild`는 혼자만 오고 `rain`과 `snow`는 같이 오지 않는다. 조각 종류는 늘 수 있으므로 모르는 조각은 무시한다.
- `GET {url}/v1/regions`(같은 토큰)는 `{"regions": [{"name": "검암", "nx": 55, "ny": 127, "categories": 26}, …]}` 모양이다. 설정에는 있지만 아직 격자 칸이 없는 지역도 `nx`, `ny`가 `null`인 채 목록에 나온다.
- 오류는 `{"error": "코드"}` 모양이고 401(토큰), 400, 404(`unknown_region`, `unknown_meal`), 503(`db_unavailable`, `schema_missing`)이 있다. 이번 작업에서는 오류 본문을 읽지 않고 상태 코드만 본다.

### 목표
1. `GET /recommend?region=<지역>`의 응답 모양은 지금 그대로 두고, 값은 ai-selector-module의 `/v1/pick`에서 받아 바꿔 채운다(설계서 5.1·5.2절).
2. 등록된 지역만 API에 묻는다. 지역 목록은 `/v1/regions`에서 받아 5분 동안 읽어 둔다.
3. 자체 추천 코드(AI 호출, 업종 분류, 규칙 추천, Open-Meteo, 시트 업종 읽기, 호출 기록과 `/logs`, 미리 준비하기 타이머)와 딸린 테스트, 컨테이너의 Claude CLI를 걷어낸다.
4. 사이트의 추천 안내 줄을 `🤖 AI 추천 · {지역} 점심시간 날씨 기준` 하나로 줄인다.

### 하지 말 것
- 저장소 루트 `package.json`을 고치지 않는다.
- `js/config.js`의 `APP_VERSION`, README의 버전·테스트 배지와 구조 그림의 `tests/ … 178개` 줄을 바꾸지 않는다. PM이 릴리스 때 한다.
- `server/config.json`(사용자 실제 설정, git에 올라가지 않는 파일)을 읽지도 고치지도 않는다. 아래 grep도 이 파일을 읽지 않는 방법(`git grep`)으로 한다.
- **실제 ai-selector-module API(`192.168.0.200:8788`), 실제 DB, 운영 추천 서버(`colossuskim.duckdns.org:29187`), 실제 구글 폼에 접속하지 않는다.** 테스트는 가짜 `fetchFn`만 쓴다. 기동 확인은 닫힌 로컬 포트나 로컬에 띄운 가짜 API만 가리킨다.
- `projects/ai-selector-module`을 고치지 않는다.
- 037의 가게 목록 동작(`server/stores.js`, `server/store-db.js`, `server/app.js`의 `/stores` 분기와 `storeHealth`, `js/store-server.js`, `js/data.js`)을 바꾸지 않는다.
- 평점·공지·의견 코드(`js/rating.js`, `js/notice.js`, `js/feedback.js`, `js/dialogs.js`, `js/app.js`의 해당 부분)를 바꾸지 않는다.
- `server/cache.js`와 `tests/server-cache.test.js`를 바꾸지 않는다.
- 새 외부 패키지를 더하지 않는다(서버도 사이트도). `.dockerignore` 같은 새 설정 파일도 만들지 않는다.
- 커밋하지 않는다.

### 만들 것·고칠 것

#### 1. 지울 파일
아래 파일을 지운다(`git rm`이 아니라 파일 삭제. 커밋하지 않으므로 작업트리에서 지우기만 한다).

| 파일 | 걷어내는 기능 |
|---|---|
| `server/ai-log.js` | AI 호출 기록, `/logs` |
| `server/classifier.js` | Claude CLI 실행 |
| `server/pick-jobs.js` | AI 추천 작업·재시도 |
| `server/recommender.js` | 추천 프롬프트·결과 검증·안전장치 (`seoulDate`는 2절의 `server/reco.js`로 옮긴다) |
| `server/rules.js` | 날씨 규칙·배지 (배지 글자는 2절로 옮긴다) |
| `server/sheet.js` | 시트에서 업종 읽기 |
| `server/tags.js` | 업종 태그 |
| `server/weather.js` | Open-Meteo |
| `server/data/category-tags.json` | 업종 태그 시드. 지운 뒤 `server/data/`가 비면 폴더도 지운다(`.DS_Store`만 남으면 그것도 지워 폴더를 없앤다) |
| `tests/server-ai-app.test.js` | `ai-log`·`pick-jobs`·`recommender`를 불러온다 |
| `tests/server-ai-log.test.js` | `ai-log`·`classifier`·`recommender`를 불러온다 |
| `tests/server-pick-jobs.test.js` | `pick-jobs`를 불러온다 |
| `tests/server-recommender.test.js` | `recommender`를 불러온다 |
| `tests/server-rules.test.js` | `rules`·`weather`·`tags`를 불러온다 |
| `tests/server-weather-model.test.js` | `weather`와 옛 `createApp` 설정을 쓴다 |
| `tests/server-storage.test.js` | `classifier`·`tags`와 `createHandler`, `/health`의 `tagsFileError`를 쓴다 |

남기는 것: `server/cache.js`, `server/stores.js`, `server/store-db.js`, `server/package.json`, `server/package-lock.json`, `tests/server-cache.test.js`, `tests/server-stores.test.js`(고치지 않음).

**순서 주의**: 2절의 배지 글자를 `server/rules.js`에서 옮겨 적은 뒤에 `server/rules.js`를 지운다.

#### 2. `server/reco.js` (새 파일, DOM·네트워크·import 없는 순수 모듈)
API 응답을 검사하고 우리 모양으로 바꾸는 함수를 모은다. 다른 파일을 import하지 않는다.

```js
const dateFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
});

/** 한국 날짜 'YYYY-MM-DD'. 인자는 밀리초 숫자나 Date. */
export const seoulDate = dateFormat.format;

export const RECO_BADGES = Object.freeze({
  rain: '☔ 오늘 비', snow: '❄️ 오늘 눈', hot: '🥵 오늘 더움', cold: '🥶 오늘 쌀쌀',
});

export function classifyWeather(weatherClass) { /* → { conditions: string[], badge: string } */ }
export function readRegions(json) { /* → Set<string> | null */ }
export function readPick(json, { region, today }) { /* → { ok: true, value } | { ok: false, reason } */ }
export function buildRecommendation({ region, value, updatedAt }) { /* → /recommend 200 본문 */ }
```

- `seoulDate`와 그 위의 `dateFormat`은 지우기 전의 `server/recommender.js` 3~9행에서 그대로 옮긴다. **지운 파일의 이름(`recommender.js`, `rules.js` 등)을 새 코드의 주석이나 글자에 쓰지 않는다.** 완료 조건의 grep 1·2에 걸린다.
- **배지 글자는 `server/rules.js`의 것과 같아야 한다.** 코드에서 확인한 값(코드포인트까지 확인함): `☔ 오늘 비`(U+2614 + 공백, 이체 선택자 없음, `rules.js:8`), `🥵 오늘 더움`(U+1F975, `rules.js:9`), `🥶 오늘 쌀쌀`(U+1F976, `rules.js:10`), `❄️ 오늘 눈`(U+2744 U+FE0F, `rules.js:35`). `rules.js`에서 복사해 옮긴다. 손으로 다시 치지 않는다(특히 눈의 U+FE0F).
- `classifyWeather(weatherClass)`
  - `typeof weatherClass !== 'string'`이면(`null` 포함) `{ conditions: [], badge: '' }`.
  - `const parts = new Set(weatherClass.split('+'));` 조각은 다듬지 않고(공백 제거·대소문자 변환 없음) 글자 그대로 비교한다. 아는 조각은 `rain`, `snow`, `hot`, `cold`이고 그 밖(`mild`, 빈 글자, 모르는 조각)은 무시한다.
  - `conditions`는 순서 `rain`, `hot`, `cold`로 해당하는 것을 모두 넣는다. `rain`은 `parts.has('rain') || parts.has('snow')`일 때 넣는다(눈도 `rain`으로 넣는다. 사이트는 배지 글자에 `눈`이 있는지로 눈을 가린다).
  - `badge`는 하나만 고른다: `snow`가 있으면 눈, 아니면 `rain`이면 비, 아니면 `hot`이면 더움, 아니면 `cold`이면 쌀쌀, 아무것도 없으면 `''`. (지금 `rules.js:32~35`의 우선순위 비·눈 → 더움 → 추움과 같다.)
  - 매번 새 배열을 돌려준다.
- `readRegions(json)` — `/v1/regions` 응답에서 지역 이름을 꺼낸다.
  - `json`이 "`null`이 아니고 배열도 아닌 객체"가 아니면 `null`이다. 그런 객체여도 `Array.isArray(json.regions)`가 거짓이면 `null`이다(= 모양이 다름). `null`, `[]`, `'x'` 같은 입력에서 예외가 나지 않아야 한다.
  - `json.regions`의 항목 가운데 `item`이 `null`이 아닌 객체이고 `typeof item.name === 'string' && item.name !== ''`인 것의 `name`만 모아 `new Set(...)`으로 돌려준다. 맞지 않는 항목은 건너뛴다(전체를 버리지 않는다). `nx`, `ny`, `categories`는 보지 않는다.
  - 빈 배열이면 빈 `Set`이다(모든 지역이 미등록이 된다).
- `readPick(json, { region, today })` — `/v1/pick` 응답 검사. 아래 순서로 판정하고 처음 걸린 사유를 돌려준다.
  1. `json`이 `null`이 아닌 객체이고 배열이 아니다. 아니면 `{ ok: false, reason: 'shape' }`.
  2. `typeof json.region === 'string'`, `typeof json.meal === 'string'`, `typeof json.date === 'string'`, `typeof json.state === 'string'`, `Array.isArray(json.categories)`, `json.message`가 글자 또는 `null`, `json.weather_class`가 글자 또는 `null`. 하나라도 아니면 `'shape'`. 필드가 없는 것(`undefined`)도 `'shape'`다.
  3. `json.region !== region`이면 `'region-mismatch'`.
  4. `json.meal !== 'lunch'`이면 `'meal-mismatch'`.
  5. `json.date !== today`이면 `'date-mismatch'`.
  6. 통과하면 `{ ok: true, value: { state, date, weatherClass, message, categories } }`. `weatherClass`는 `json.weather_class`, `message`는 `json.message`(그대로, `null` 가능), `categories`는 `json.categories`에서 `typeof === 'string'`이고 `[...name].length <= 20`(코드포인트 기준)인 것만 남기고, `new Set`으로 중복을 없애고, `(a, b) => a.localeCompare(b, 'ko')`로 정렬한 **새 배열**이다. 다듬기(trim)는 하지 않는다. 남은 것이 0개여도 `ok: true`다(추천 없음 판정은 3절의 핸들러가 한다).
  - 입력 객체와 배열을 고치지 않는다. 모르는 필드는 무시한다.
- `buildRecommendation({ region, value, updatedAt })` — 설계서 5.1절 모양을 만든다. 키 순서도 아래와 같다.

  ```js
  const { conditions, badge } = classifyWeather(value.weatherClass);
  return {
    ok: true, region, basis: ['weather'], source: 'ai',
    weather: { conditions, badge, apparentMin: null, apparentMax: null, precipitationProbabilityMax: null },
    message: value.message ?? '', categories: [...value.categories], updatedAt,
  };
  ```

  `message`가 `null`이면 빈 글자다. 사이트의 `parseRecommendation`(`js/recommend.js:14`)이 `message`가 글자가 아니면 응답 전체를 버리므로 반드시 글자로 보낸다.

#### 3. `server/app.js` (다시 쓴다. `/stores` 부분은 그대로 옮긴다)
- import는 다음 셋뿐이다.

  ```js
  import { createCache } from './cache.js';
  import { buildRecommendation, readPick, readRegions, seoulDate } from './reco.js';
  import { STORE_KINDS, dbRowsToStores } from './stores.js';
  ```

  `node:crypto`, `./ai-log.js`, `./recommender.js`, `./classifier.js`, `./pick-jobs.js`, `./rules.js`, `./sheet.js`, `./tags.js`, `./weather.js` import를 지운다. `queryLogs`, `digest`, `RETRY_DELAY`, `seoulClock`, `createHandler` export도 지운다(`createHandler`를 쓰던 곳은 지우는 `tests/server-storage.test.js`뿐이다).
- 모듈 상수: `STORE_TTL = 5 * 60 * 1000`(그대로), `RECO_TTL = 5 * 60 * 1000`, `REGION_WARNING_LIMIT = 200`(그대로). `send`, `failure`, `storeErrorLabel`은 그대로 둔다.
- 시그니처:

  ```js
  export function createApp({
    config, now = Date.now, fetchFn = fetch, logger = console, readStoreRows, recoTimeout = 3000,
  }) { … return { handler }; }
  ```

  - 의존성은 `config`, `now`, `fetchFn`, `logger`, `readStoreRows`(037), `recoTimeout`(새로, API 호출 제한 시간. 운영은 기본값 3000ms, 테스트는 짧게 넘긴다)뿐이다. `tagStore`, `aiLog`, `classify`는 없어진다. 호출하는 쪽이 넘겨도 무시된다(구조 분해에서 꺼내지 않는다).
  - `config`에서 읽는 것은 `allowedOrigins`, `db?.password`(037, 로그 가리기용), `recoApi`뿐이다. **옛 키(`sheetCsvUrl`, `regions`, `weatherModel`, `lunchHours`, `classifier`, `recommender`, `logToken`, `logDir`, `tagsFile`)는 읽지 않는다.** 있어도 동작이 바뀌지 않는다.
  - 돌려주는 값은 `{ handler }` 하나다. `warmUp`, `preWarm`은 없어진다.
- `/stores` 준비 코드(지금 52~76행의 `getStores`·`storeHealth`·`createCache` 블록)는 **한 글자도 바꾸지 않고** 그대로 둔다.
- 추천 준비: `config.recoApi`가 있을 때만(`config.recoApi != null`) 아래를 만들고, 없으면 `reco = null`이다. `app.js`는 형식을 다시 검사하지 않는다(4절의 `index.js`가 검사한다).
  - `const apiBase = String(config.recoApi.url).replace(/\/+$/, '');` (끝 슬래시를 뗀다), `const token = String(config.recoApi.token);`
  - 오류 도우미: `const recoError = (label, cause) => Object.assign(new Error(label), { label, cause });`, `const recoLabel = (error) => typeof error?.label === 'string' ? error.label : 'internal';`
  - 로그 도우미 `logRecoFailure(subject, error)`: `` `[recommend] ${subject} 실패: ${label}${detail ? ` ${detail}` : ''}` ``를 `logger.error?.(line)`으로 찍고 `try { … } catch { /* 로그 실패는 무시한다. */ }`로 감싼다. `label = recoLabel(error)`, `detail`은 `error.cause`가 있을 때만 `String(error.cause?.message ?? error.cause)`에서 **① `token`이 빈 글자가 아니면 `replaceAll(token, '***')` ② `/\p{Cc}/gu`를 공백으로 ③ 앞 200자** 순서로 만든다(037 `server/app.js:67~70`과 같은 순서). 오류 객체 전체나 `config.recoApi`를 로그에 넘기지 않는다. `subject`는 지역 목록이면 `지역 목록`, 추천이면 `` `${region} 추천` ``이다.
  - API 호출 `requestApi(path, params)` → 파싱한 JSON. 실패는 `recoError`로 던진다.

    ```js
    async function requestApi(path, params) {
      const query = params ? `?${new URLSearchParams(params)}` : '';
      const controller = new AbortController();
      let timer;
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(recoError('timeout')); }, recoTimeout);
      });
      const request = (async () => {
        let response;
        try {
          response = await fetchFn(`${apiBase}${path}${query}`, {
            headers: { Authorization: `Bearer ${token}` }, signal: controller.signal,
          });
        } catch (error) { throw recoError('network', error); }
        if (!response.ok) throw recoError(`http-${response.status}`);
        try { return await response.json(); } catch (error) { throw recoError('shape', error); }
      })();
      try { return await Promise.race([request, deadline]); } finally { clearTimeout(timer); }
    }
    ```

    - 주소는 `` `${apiBase}/v1/regions` ``와 `` `${apiBase}/v1/pick?region=<인코딩>&meal=lunch` ``다. 인자 순서는 `{ region, meal: 'lunch' }`(`URLSearchParams`가 한글을 `%EA%B2%80…`로 인코딩한다).
    - 마감은 응답 본문 읽기까지 덮는다(`js/recommend.js`의 `fetchRecommendation`, `js/store-server.js`의 `fetchServerStores`와 같은 구조). `Promise.race`가 진 쪽의 거부도 처리하므로 처리되지 않은 거부가 생기지 않는다.
    - 토큰은 머리말에만 넣는다. 주소에 넣지 않는다.
    - 선택 사항: 200대가 아닌 응답은 본문을 읽지 않으므로, 던지기 전에 `response.body?.cancel?.()`을 불러 연결을 놓아 줘도 된다(돌려받는 Promise의 거부는 무시한다). 넣었으면 보고에 적는다.
  - 지역 목록 캐시(키는 상수 `'all'` 하나):

    ```js
    const regionHealth = { count: null, loadedAt: null, error: null };
    const getRegions = createCache(async () => {
      try {
        const regions = readRegions(await requestApi('/v1/regions'));
        if (!regions) throw recoError('shape');
        Object.assign(regionHealth, { count: regions.size, loadedAt: new Date(now()).toISOString(), error: null });
        return regions;
      } catch (error) {
        regionHealth.error = recoLabel(error);
        logRecoFailure('지역 목록', error);
        throw error;
      }
    }, { ttl: RECO_TTL, now });
    ```

  - 추천 캐시(키는 지역 이름). **날짜가 바뀌면 읽어 둔 값을 쓰지 않는다.**

    ```js
    const getPick = createCache(async (region) => {
      let value;
      try {
        const result = readPick(await requestApi('/v1/pick', { region, meal: 'lunch' }), { region, today: seoulDate(now()) });
        if (!result.ok) throw recoError(result.reason);
        value = result.value;
      } catch (error) {
        recordPick(region, { error: recoLabel(error) });
        logRecoFailure(`${region} 추천`, error);
        throw error;
      }
      recordPick(region, {
        state: value.state, weatherClass: value.weatherClass, count: value.categories.length,
        receivedAt: new Date(now()).toISOString(), error: null,
      });
      return value;
    }, {
      ttl: RECO_TTL, now,
      isCurrent: (receivedAt, time) => seoulDate(receivedAt) === seoulDate(time),
    });
    ```

    - `createCache`(`server/cache.js:4~45`)의 `isCurrent(receivedAt, time)`은 읽어 둔 항목마다 불리고, `false`이면 그 항목은 5분 안이든 6시간 안이든 **쓸 수 없는 것**으로 본다(`cache.js:29`의 `usable`). 쓸 수 없으면 5분 실패 대기 중일 때는 저장된 오류로 곧바로 실패하고, 아니면 새로 읽기를 기다린다(`cache.js:32~44`). 지금 `server/weather.js:57`이 같은 옵션을 `(receivedAt, time) => dateFormatter.format(receivedAt) === dateFormatter.format(time)`로 써서 어제 날씨를 오늘 내보내지 않게 하고 있다. 위 코드는 그 방식을 그대로 따른다.
    - **추천 없음(업종 0개)은 정상 값으로 캐시에 들어간다**(던지지 않는다). 그래서 앞서 같은 날 받은 추천이 있어도 API가 "추천 없음"으로 답하면 그다음부터는 503이다.
    - **API 실패(시간 초과, 연결 실패, 200이 아님, JSON 아님, 모양 다름, 지역·끼니·날짜 다름)는 던진다.** `createCache`의 동작에 따라, 같은 날 앞서 받은 값이 있고 6시간 안이면 그 값을 계속 내보내고 5분 뒤 다시 시도한다(037의 `/stores`와 같다). 읽어 둔 값이 없으면 503이다.
  - 지역별 상태 `recordPick(region, patch)`: 오늘 조회한 지역만 담는다. 지금 `app.js:85~93`의 `servedToday`와 같은 방식으로 한국 날짜가 바뀌면 비운다.

    ```js
    let picksDate;
    let picks = new Map();
    function picksToday() {
      const date = seoulDate(now());
      if (picksDate !== date) { picksDate = date; picks = new Map(); }
      return picks;
    }
    function recordPick(region, patch) {
      const today = picksToday();
      const previous = today.get(region) ?? { state: null, weatherClass: null, count: null, receivedAt: null, error: null };
      today.set(region, { ...previous, ...patch });
    }
    ```

    실패 때는 `{ error }`만 덮어써서 `state`·`weatherClass`·`count`·`receivedAt`은 마지막 성공 값을 유지한다(037 `storeHealth`와 같은 성질).
  - `reco = { getRegions, getPick, health }`. `health()`는 아래 `/health` 모양의 `recommend` 값을 새 객체로 만든다: `{ regions: { ...regionHealth }, picks: Object.fromEntries([...picksToday()].map(([name, item]) => [name, { ...item }])) }`.
- 모르는 지역 경고 `warnUnknownRegion(region)`은 **유지한다**(지금 102~116행. 공개 경로에 아무 지역 이름이나 넣어 로그를 늘리는 것을 막는 장치이고, 지역 목록 검사로 바꿔도 그대로 쓸 수 있어 간단하다). 바꾸는 것은 두 가지다. ① 로그 문구를 `좌표 없음: ${name}`에서 `등록되지 않은 지역: ${name}`으로 바꾼다(좌표 설정이 없어졌다). ② 호출을 `try { logger.warn?.(…); } catch { /* 로그 실패는 무시한다. */ }`로 감싼다. 제어문자 바꾸기, 40자 자르기, 10분 중복 막기, 최근 200개 기억은 그대로다. 이 함수는 `recoApi`가 있을 때만 불린다.
- 핸들러: 헤더·`OPTIONS`·405·`try`/`catch` 500 처리(지금 215~232행, 282~285행)는 그대로다. `try` 안의 경로 분기는 다음 순서다.
  1. `/health`

     ```js
     return send(response, 200, {
       ok: true,
       ...(getStores ? { stores: { lunch: { ...storeHealth.lunch }, cafe: { ...storeHealth.cafe } } } : {}),
       ...(reco ? { recommend: reco.health() } : {}),
     });
     ```

  2. `/stores` — 지금 253~266행 그대로.
  3. `if (url.pathname !== '/recommend') return send(response, 404, failure('not-found'));` — `/logs`도 여기서 404가 된다.
  4. `/recommend`

     ```js
     if (!reco) return send(response, 404, failure('not-found'));
     const region = url.searchParams.get('region');
     if (!region) return send(response, 400, failure('bad-request'));
     let regions;
     try {
       regions = (await reco.getRegions('all')).value;
     } catch {
       return send(response, 503, failure('recommend-unavailable'));
     }
     if (!regions.has(region)) {
       warnUnknownRegion(region);
       return send(response, 404, failure('unknown-region'));
     }
     let entry;
     try {
       entry = await reco.getPick(region);
     } catch {
       return send(response, 503, failure('recommend-unavailable'));
     }
     const value = entry.value;
     if (value.date !== seoulDate(now()) || !value.categories.length) {
       return send(response, 503, failure('recommend-unavailable'));
     }
     return send(response, 200, buildRecommendation({
       region, value, updatedAt: new Date(entry.receivedAt).toISOString(),
     }));
     ```

     - `recoApi`가 없으면 `region`과 상관없이 404 `not-found`다(경로가 없는 것처럼. 037의 `/stores`와 같다).
     - 지역 목록에 없으면 `/v1/pick`을 부르지 않는다.
     - `value.date` 검사는 자정 직전에 받은 값의 `receivedAt`이 자정을 넘겨 기록되는 경우를 막는 겹 안전장치다.
     - `updatedAt`은 캐시 항목의 `receivedAt`(서버가 API에서 그 값을 받은 시각)이다. 오래된 값을 내보낼 때는 옛 시각이 나간다.
     - 응답 본문은 200의 5.1절 모양과 실패 네 가지(`bad-request`, `not-found`, `unknown-region`, `recommend-unavailable`)뿐이다. API 오류의 자세한 내용, 토큰, API 주소는 응답에 넣지 않는다.
- 실패 표(설계서 5.3절)와의 대응:

  | 경우 | 상태 | 본문 |
  |---|---|---|
  | 추천 있음 | 200 | 5.1절 모양 |
  | 추천 없음(업종 0개), API 실패, 모양 다름, 지역 목록을 받지 못하고 읽어 둔 것도 없음 | 503 | `{"ok": false, "reason": "recommend-unavailable"}` |
  | 등록 안 된 지역 | 404 | `{"ok": false, "reason": "unknown-region"}` |
  | `region` 없음 또는 빈 글자 | 400 | `{"ok": false, "reason": "bad-request"}` |
  | 설정에 `recoApi` 없음 | 404 | `{"ok": false, "reason": "not-found"}` |

- `/health`의 모양(`recoApi`와 `db`가 둘 다 있을 때). 키 순서는 `ok`, `stores`, `recommend`다. `db`가 없으면 `stores`가, `recoApi`가 없으면 `recommend`가 빠진다. 둘 다 없으면 `{ "ok": true }`다.

  ```json
  {
    "ok": true,
    "stores": { "lunch": { "count": 76, "loadedAt": "…", "error": null }, "cafe": { "count": 15, "loadedAt": "…", "error": null } },
    "recommend": {
      "regions": { "count": 4, "loadedAt": "2026-12-15T02:10:00.000Z", "error": null },
      "picks": {
        "검암": { "state": "ready", "weatherClass": "cold", "count": 4, "receivedAt": "2026-12-15T02:10:00.000Z", "error": null },
        "을지로": { "state": "pending", "weatherClass": null, "count": 0, "receivedAt": "2026-12-15T02:11:00.000Z", "error": null },
        "야탑": { "state": null, "weatherClass": null, "count": null, "receivedAt": null, "error": "http-503" }
      }
    }
  }
  ```

  - `regions.count`: 마지막으로 받은 지역 수 또는 `null`(아직 못 받음). `regions.loadedAt`: 마지막 성공 시각. `regions.error`: 마지막 시도가 실패했으면 오류 라벨, 성공했으면 `null`.
  - `picks`: 오늘(한국 날짜) `/v1/pick`을 부른 지역만. 날짜가 바뀌면 비워진다. `state`는 마지막으로 받은 API `state`, `weatherClass`는 API `weather_class`, `count`는 검사 뒤 남은 업종 수, `receivedAt`은 받은 시각, `error`는 마지막 시도의 오류 라벨이다.
  - 오류 라벨은 `timeout`, `network`, `http-<상태 코드>`(예: `http-401`, `http-503`), `shape`, `region-mismatch`, `meal-mismatch`, `date-mismatch`, 그리고 예기치 못한 오류의 `internal`뿐이다. 오류 문장은 넣지 않는다.
  - "추천 없음"은 오류가 아니다. `count: 0`과 `state`(예: `pending`)로 보이고 `error`는 `null`이다.
  - 토큰과 API 주소는 넣지 않는다.
  - 없어지는 옛 필드: `untagged`, `lastClassifyError`, `classifier`, `tagsFileError`, `recommendations`, `lastRecommendError`, `ai`(안의 `served` 포함).

#### 4. `server/index.js` (다시 쓴다)
- import에서 `./ai-log.js`, `./tags.js`를 지운다. 남는 import는 `node:fs/promises`의 `readFile`, `node:http`의 `createServer`, `node:path`의 `dirname`·`resolve`, `node:url`의 `fileURLToPath`, `node:util`의 `parseArgs`, `./app.js`의 `createApp`이다.
- 설정 읽기(지금 10~13행)와 `validDb`(15~20행)는 그대로 둔다. 새 함수 `validRecoApi`를 같은 파일에 둔다.

  ```js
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
  ```

  - 옛 키 검사(`regions`, `lunchHours`, `weatherModel`, `classifier`, `recommender`, `sheetCsvUrl`, `logToken`, `logDir`, `tagsFile`)는 모두 지운다. 옛 키가 설정 파일에 남아 있어도 검사하지 않고 뜬다.
  - 토큰은 공백만 있는 글자도 빈 것으로 본다(`validDb`가 `host` 등을 `trim()`으로 보는 것과 같다).
- 태그 파일(`createTagStore`, `LUNCH_RECOMMEND_SEED`)과 호출 기록(`createFileLog`, `logDir`) 준비를 지운다.
- 기동:

  ```js
  let readStoreRows;
  if (config.db !== undefined) {
    const { createStoreReader } = await import('./store-db.js');
    readStoreRows = createStoreReader(config.db);
  }
  const { handler } = createApp({ config, readStoreRows });
  createServer(handler).listen(config.port, () => {
    console.log(`점심 추천 서버 포트: ${config.port}`);
  });
  ```

  `warmUp()`과 `setInterval(preWarm, 30 * 60 * 1000)`을 지운다. 서버가 뜰 때 API에 접속하지 않는다(첫 `/recommend` 요청 때 부른다). 기동 로그에 `recoApi`의 값을 찍지 않는다.

#### 5. `server/config.example.json`
다음 내용으로 바꾼다(옛 키를 모두 지운다).

```json
{
  "port": 8787,
  "allowedOrigins": [
    "https://colossuscms.github.io",
    "http://localhost:5173"
  ],
  "db": {
    "host": "127.0.0.1",
    "port": 3306,
    "database": "ai_selector_db",
    "user": "lunch-selector-api",
    "password": "여기에_비밀번호"
  },
  "recoApi": {
    "url": "http://192.168.0.200:8788",
    "token": "여기에_조회_토큰"
  }
}
```

#### 6. `server/Dockerfile`
코드에서 확인한 사실:
- `apt-get install`의 `curl`은 Claude CLI 설치 스크립트를 받는 데만 쓴다(15행). `ca-certificates`도 그 설치(HTTPS 다운로드)를 위해 함께 넣은 것이다. Compose의 `healthcheck`는 `curl`이 아니라 `node -e`의 `fetch`를 쓴다. Node는 자체 루트 인증서를 갖고 있어 `npm ci`와 서버의 `fetch`는 시스템 `ca-certificates`가 없어도 동작한다.
- `/app/server/data`와 `/home/node/.claude`는 태그 파일·호출 기록·Claude 로그인용이다.
- 루트 `package.json`을 `/app/package.json`으로 복사하는 이유: 서버가 `../js/stores.js`(037의 `server/stores.js:1`)를 불러오는데, `/app/js/*.js`의 모듈 형식은 가장 가까운 `package.json`인 `/app/package.json`의 `"type": "module"`이 정한다. `server/package.json`은 `/app/server` 아래에만 적용된다. 그래서 루트 `package.json` 복사는 남긴다.

다음 내용으로 바꾼다.

```dockerfile
FROM node:22-bookworm-slim

RUN install -d -o node -g node /app/server

USER node
WORKDIR /app

COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev

COPY package.json ./
COPY js/ ./js/
COPY server/*.js ./server/

EXPOSE 8787
CMD ["node", "server/index.js"]
```

- 지우는 것: `apt-get` 줄 전체(`ca-certificates`, `curl`), `install -d`의 `/app/server/data`와 `/home/node/.claude`, `ENV` 블록 전체(`PATH` 추가분, `CLAUDE_CONFIG_DIR`, `DISABLE_AUTOUPDATER`, `LUNCH_RECOMMEND_SEED`), Claude CLI 설치 `RUN`, 태그 시드 `COPY`.
- `docker build`에서 `npm ci`가 인증서 오류로 실패하면 `ca-certificates`만 되살리고(`apt-get install -y --no-install-recommends ca-certificates`) 그 사실을 보고에 적는다.

#### 7. `server/compose.example.yml`
- `volumes:` 아래의 `claude-config:/home/node/.claude`, `category-tags:/app/server/data`, `./data/logs:/app/server/data/logs` 세 줄을 지운다. `./config.json:/app/server/config.json:ro`는 남긴다.
- 파일 끝의 최상위 `volumes:` 블록(`claude-config:`, `category-tags:`)을 지운다.
- `container_name`, `build`, `network_mode: host`, `healthcheck`, `restart`는 그대로 둔다.
- `.gitignore`의 `/server/data/logs/` 줄은 남긴다(운영 서버에 옛 기록 폴더가 남아 있을 수 있어 실수로 올라가지 않게 한다).

#### 8. 테스트

##### 8-1. 지울 테스트
1절 표의 일곱 파일(`tests/server-ai-app.test.js`, `tests/server-ai-log.test.js`, `tests/server-pick-jobs.test.js`, `tests/server-recommender.test.js`, `tests/server-rules.test.js`, `tests/server-weather-model.test.js`, `tests/server-storage.test.js`).

##### 8-2. `tests/server-stores-app.test.js` (037) — 없어진 설정·의존성만 뺀다. 단언은 바꾸지 않는다
- `createFixture`의 `config`를 `{ allowedOrigins: [ORIGIN], db: { password: 'secret-pw' }, ...config }`로 줄인다(`classifier`, `recommender`, `regions`, `lunchHours`, `sheetCsvUrl` 삭제).
- `createApp` 인자에서 `tagStore`, `classify`를 지운다. `fetchFn: () => assert.fail('외부 요청을 하면 안 된다')`는 남긴다(`recoApi`가 없으므로 불리면 안 된다).
- `createApp`이 `warmUp`, `preWarm`을 돌려주지 않게 되므로 21행의 구조 분해를 `const { handler } = createApp(…)`로, 33행의 `warmUp, preWarm,`을 지우고, 99행 테스트의 104~105행(`fixture.warmUp(); fixture.preWarm();`)을 지운다. 이 테스트의 제목을 `'읽기 함수만으로 활성화되고 기동·health는 가게를 읽지 않는다'`로 바꾼다. 그 테스트의 단언(`health.stores`, `existing` 비교, 마지막 키가 `stores`, `calls`)은 그대로다.
- 그 밖의 줄은 고치지 않는다. 고쳐야 통과하는 단언이 있으면 고치지 말고 멈춰서 보고에 적는다.

##### 8-3. `tests/recommend.test.js`
- import에서 `formatUpdatedAt`을 지우고, 75~78행의 테스트(`'UTC 시각을 서울 시각으로 표시하며 자정은 00시다'`)를 지운다. 다른 테스트는 고치지 않는다.

##### 8-4. `tests/server-reco.test.js` (새 파일) — `server/reco.js` 순수 함수
- `classifyWeather`
  - `'cold'` → `{ conditions: ['cold'], badge: '🥶 오늘 쌀쌀' }`, `'hot'` → `['hot']`·`'🥵 오늘 더움'`, `'rain'` → `['rain']`·`'☔ 오늘 비'`, `'snow'` → `['rain']`·`'❄️ 오늘 눈'`, `'mild'` → `[]`·`''`.
  - 조합: `'cold+rain'` → `['rain', 'cold']`·비, `'cold+snow'` → `['rain', 'cold']`·눈, `'hot+rain'` → `['rain', 'hot']`·비, `'cold+hot'` → `['hot', 'cold']`·더움. 역순 `'snow+cold'`도 `'cold+snow'`와 같은 결과.
  - 모르는 조각: `'fog'` → `[]`·`''`, `'cold+fog'` → `['cold']`·쌀쌀, `'Cold'`(대문자) → `[]`·`''`, `''` → `[]`·`''`.
  - 글자가 아님: `null`, `undefined`, `1`, `['cold']` → `{ conditions: [], badge: '' }`.
  - 배지 글자를 코드포인트로도 확인한다: 눈 배지가 `'❄️ 오늘 눈'`, 비 배지가 `'☔ 오늘 비'`와 같다.
  - 두 번 부른 결과의 `conditions`가 서로 다른 배열이다.
- `seoulDate`: `Date.parse('2026-12-15T14:59:59.999Z')` → `'2026-12-15'`, `Date.parse('2026-12-15T15:00:00.000Z')` → `'2026-12-16'`.
- `readRegions`
  - 9.3절 예시 `{ regions: [{ name: '검암', nx: 55, ny: 127, categories: 26 }, { name: '서울역', nx: 60, ny: 126, categories: 20 }] }` → `new Set(['검암', '서울역'])`. `nx: null`인 항목도 이름이 있으면 들어간다.
  - 이름이 없거나 글자가 아니거나 빈 글자인 항목, `null` 항목은 건너뛴다(나머지는 남는다).
  - `{ regions: [] }` → 빈 `Set`.
  - `null`, `[]`, `'x'`, `{}`, `{ regions: 'x' }`, `{ regions: null }` → `null`.
- `readPick` (`today: '2026-12-15'`, `region: '검암'`, 기준 응답은 설계서 5절의 운영 응답 예시)
  - 정상: `value`가 `{ state: 'ready', date: '2026-12-15', weatherClass: 'cold', message: '…', categories: ['동태탕', '마라', '뼈해장국', '우동'] }`(가나다순). 모르는 필드(`extra: 1`)가 있어도 정상. 입력의 `categories` 배열이 바뀌지 않았고 결과 배열과 다른 참조다.
  - 업종 정리: `[1, null, '우동', '우동', '가'.repeat(21), '🍜'.repeat(20), '']` → 숫자·`null`·21자는 버리고, 중복을 없애고, 코드포인트 20개인 `'🍜'.repeat(20)`(UTF-16 길이 40)은 남긴다. `''`는 남는다(설계 범위 밖의 걸러내기를 더하지 않는다). 업종이 모두 버려지면 `ok: true`이고 `categories: []`.
  - `message: null`, `weather_class: null` 허용(값 그대로 `null`).
  - 거부(사유까지 단언): `null`·`[]`·`'x'` → `shape`. `categories` 없음·`'국밥'`, `message` 없음·`1`, `weather_class` 없음·`1`, `state` 없음·`1`, `region` 없음·`1`, `meal` 없음, `date` 없음·`1` → 각각 `shape`. `region: '서울역'` → `region-mismatch`, `meal: 'dinner'` → `meal-mismatch`, `date: '2026-12-14'` → `date-mismatch`.
- `buildRecommendation`: 위 정상 `value`와 `updatedAt: '2026-12-15T02:10:00.000Z'`로 설계서 5.1절 모양 전체를 `deepEqual`로 확인(`basis: ['weather']`, `source: 'ai'`, 숫자 세 개 `null`). `message: null`이면 `''`. 돌려받은 `categories`가 `value.categories`와 다른 참조다.

##### 8-5. `tests/server-app.test.js` (다시 쓴다)
기존 내용을 모두 지우고 새로 쓴다. 가짜 요청·응답 방식은 지금 파일의 `createFixture`(16~66행)와 같다(`handler({ url: encodeURI(url), method, headers: { origin } }, { setHeader, writeHead, end })`).

- 공통 값: `MINUTE = 60_000`, `API = 'http://api.test'`, `TOKEN = 'test-token-0123456789'`, `START = Date.parse('2026-12-15T02:10:00.000Z')`(한국 11:10), `ORIGIN = 'https://colossuscms.github.io'`, `REGIONS = { regions: [{ name: '검암', nx: 55, ny: 127, categories: 26 }, { name: '서울역', nx: 60, ny: 126, categories: 20 }] }`, `PICK = { region: '검암', date: '2026-12-15', meal: 'lunch', state: 'ready', categories: ['동태탕', '뼈해장국', '우동', '마라'], message: '…', weather_class: 'cold' }`.
- `LEGACY_CONFIG` 상수 하나에 옛 키를 모은다: `{ sheetCsvUrl: 'https://example.com/sheet.csv', regions: { 검암: { lat: 37, lon: 126 }, 을지로: { lat: 38, lon: 127 } }, weatherModel: 'ecmwf_ifs025', lunchHours: [11], classifier: 'off', recommender: 'off', logToken: 'x'.repeat(16), logDir: '/tmp/lunch-logs', tagsFile: 'old-tag-file.txt' }`. **이 상수의 값에도 완료 조건 grep 1의 패턴(`tags.js`, `sheet.js`, `claude` 등)이 들어가면 안 된다**(예: `'tags.json'`은 `tags\.js`에 걸린다). 값으로 `'claude'`를 쓰지 않는다.
- `LEGACY_HEALTH_FIELDS` 상수 하나에 없어진 옛 `/health` 필드 이름을 모은다: `['untagged', 'lastClassifyError', 'classifier', 'tagsFileError', 'recommendations', 'lastRecommendError', 'ai']`. **옛 설정 키와 옛 필드 이름은 이 파일에서 이 두 상수의 정의에만 나온다**(완료 조건의 grep 3이 이를 확인한다). 케이스 본문과 제목에서는 상수를 쓰고 이름을 다시 적지 않는다.
- `createFixture({ recoApi = { url: API, token: TOKEN }, config = {}, logger = { error() {}, warn() {} }, routes = {}, start = START, recoTimeout = 50, readStoreRows })`
  - `createApp({ config: { allowedOrigins: [ORIGIN], ...(recoApi ? { recoApi } : {}), ...config }, now: () => time, fetchFn, logger, recoTimeout, readStoreRows })`.
  - `fetchFn(url, init)`은 호출을 `calls`에 `{ url, init }`으로 쌓고, `new URL(url).pathname`이 `/v1/regions`면 `(routes.regions ?? (() => Response.json(REGIONS)))()`, `/v1/pick`이면 `(routes.pick ?? defaultPick)(url)`의 결과를 돌려준다. `defaultPick(url)`은 `Response.json({ ...PICK, region: new URL(url).searchParams.get('region') })`이다(요청한 지역을 그대로 돌려준다). 그 밖의 주소면 `assert.fail`.
  - `routes`의 함수는 테스트 안에서 바꿔 끼울 수 있게 객체 참조로 둔다(예: `fixture.routes.pick = () => new Response('', { status: 503 })`).
  - `tick(ms)`, `request(url, { origin, method, headers })`, `calls`, `routes`를 돌려준다.
- 케이스(제목은 한국어로, 아래 내용을 단언한다)
  1. **정상**: `/recommend?region=검암`(허용 출처) → 200, 본문이 `{ ok: true, region: '검암', basis: ['weather'], source: 'ai', weather: { conditions: ['cold'], badge: '🥶 오늘 쌀쌀', apparentMin: null, apparentMax: null, precipitationProbabilityMax: null }, message: '…', categories: ['동태탕', '마라', '뼈해장국', '우동'], updatedAt: new Date(START).toISOString() }`. 헤더는 `Content-Type`, `Cache-Control: no-store`, CORS 두 개.
  2. **API 요청 주소·머리말**: 1의 `calls`가 정확히 두 건이고 `[0].url === 'http://api.test/v1/regions'`, `[1].url === 'http://api.test/v1/pick?region=%EA%B2%80%EC%95%94&meal=lunch'`, 둘 다 `init.headers`가 `{ Authorization: 'Bearer test-token-0123456789' }`이고 `init.signal`이 `AbortSignal`. `recoApi.url`이 `'http://api.test/'`(끝 슬래시)여도 같은 주소.
  3. **추천 없음**: `/v1/pick`이 `{ ...PICK, state: 'pending', categories: [], message: null, weather_class: null }`를 주면 503 `recommend-unavailable`. 업종이 모두 버려지는 값(`[1, '가'.repeat(21)]`)도 503. `/health`의 `recommend.picks.검암`이 `{ state: 'pending', weatherClass: null, count: 0, receivedAt: <ISO>, error: null }`.
  4. **API 실패와 모양 다름**: 아래 각각에서 새 fixture로 503 `recommend-unavailable`이고 `/health`의 `recommend.picks.검암.error`가 괄호 안의 라벨이다. `/v1/pick`이 503 응답(`http-503`), 401 응답(`http-401`), `fetchFn`이 throw(`network`), 본문이 `'{'`(`shape`), 본문이 `[]`(`shape`), `region: '서울역'`(`region-mismatch`), `meal: 'dinner'`(`meal-mismatch`), `date: '2026-12-14'`(`date-mismatch`).
  5. **시간 초과**: `/v1/pick`의 `fetchFn`이 끝나지 않는 Promise를 돌려주면(`recoTimeout: 20`) 503이고, 그 호출의 `init.signal.aborted === true`, 라벨 `timeout`. 응답은 왔지만 `json()`이 끝나지 않는 경우도 503과 `timeout`.
  6. **미등록 지역**: `/recommend?region=없는곳` → 404 `unknown-region`, `calls`에 `/v1/pick`이 없음(`/v1/regions`만 한 건), `logger.warn`이 `['등록되지 않은 지역: 없는곳']`. 허용되지 않은 출처면 CORS 헤더 없음.
  7. **region 없음**: `/recommend`와 `/recommend?region=` → 400 `bad-request`, `calls`가 비어 있음.
  8. **설정 없음**: `recoApi: null`로 만든 fixture에서 `/recommend?region=검암`과 `/recommend`가 404 `not-found`, `calls`가 비어 있음, `/health` 본문이 `{ ok: true }`(키 `recommend` 없음).
  9. **지역 목록 실패**: `/v1/regions`가 503이면 `/recommend?region=검암`이 503이고 `/v1/pick`을 부르지 않음, `/health`의 `recommend.regions`가 `{ count: null, loadedAt: null, error: 'http-503' }`. `/v1/regions` 본문이 `{ regions: 'x' }`이면 라벨 `shape`.
  10. **지역 목록 캐시**: 5분 안에 `검암`, `서울역`, `없는곳`을 차례로 요청해도 `/v1/regions`는 한 번만 불림. 5분이 지난 뒤 요청하면 한 번 더 불림(`await setImmediate()` 뒤 확인).
  11. **추천 5분 캐시**: 첫 요청 뒤 `5 * MINUTE - 1` 안의 요청은 `/v1/pick`을 부르지 않고 같은 본문. **API 값을 먼저 바꿔 둔 뒤** 5분이 지난 요청을 보내면 그 요청은 옛 본문(옛 `updatedAt`)을 바로 받고 뒤에서 한 번 다시 부름. `await setImmediate()` 뒤의 다음 요청은 새 값과 새 `updatedAt`. (다시 읽기는 5분이 지난 그 요청을 처리하는 중에 바로 시작되므로, 요청을 보낸 뒤에 API 값을 바꾸면 다시 읽기가 옛 값으로 끝난다.) 동시에 온 첫 요청 두 개는 `/v1/pick`을 한 번만 부름.
  12. **같은 날 API 실패 때 읽어 둔 값**: 성공 뒤 5분이 지나고 `/v1/pick`이 503이면 200과 옛 본문, 뒤의 실패 뒤(`await setImmediate()`) `/health`의 `picks.검암`이 `state: 'ready'`, `count: 4`, 옛 `receivedAt`을 유지하고 `error: 'http-503'`.
  12-1. **추천 없음이 읽어 둔 추천을 덮어씀**: 성공 뒤 `routes.pick`을 `{ ...PICK, state: 'pending', categories: [], message: null, weather_class: null }` 응답으로 바꾸고 `tick(5 * MINUTE)`. 그 요청은 200과 옛 본문, `await setImmediate()` 뒤의 다음 요청은 503 `recommend-unavailable`이고 `/health`의 `picks.검암`이 `state: 'pending'`, `count: 0`, `error: null`.
  13. **날짜가 바뀌면 읽어 둔 값을 쓰지 않음**: `start = Date.parse('2026-12-15T14:58:00.000Z')`(한국 23:58)에서 성공한 뒤, `tick(2 * MINUTE)`(한국 00:00, 5분 캐시 안)으로 넘기고 API가 `date: '2026-12-16'`, 다른 업종을 주면 새 값이 나오고 `/v1/pick`이 두 번 불림. 같은 조건에서 API가 503이면 어제 값을 내보내지 않고 503. 또 API가 계속 `date: '2026-12-15'`를 주면(자정 뒤) 503이고 라벨 `date-mismatch`. 자정을 넘긴 뒤 `/health`의 `picks`는 오늘 부른 지역만 담는다(자정 뒤 첫 조회 전이면 `{}`).
  14. **토큰 비노출**: `fetchFn`이 `/v1/pick`에서 `new Error('connect failed test-token-0123456789\nretry')`를 던지게 하고 `logger.error`를 모은다. 로그가 정확히 `['[recommend] 검암 추천 실패: network connect failed *** retry']` 한 줄이고, 응답 본문과 `JSON.stringify(/health 본문)`에 `test-token-0123456789`가 없음. `/v1/regions`가 같은 오류로 실패할 때의 로그는 `[recommend] 지역 목록 실패: network `로 시작하고 토큰이 없음. `logger`가 `{}`(error 없음)이거나 `error`가 throw해도 503으로 끝남.
  15. **옛 설정 키**: `config: LEGACY_CONFIG`로 만든 fixture에서 `/recommend?region=검암`이 200이고 `calls`의 모든 주소가 `http://api.test/`로 시작함. `LEGACY_CONFIG.regions`에만 있는 `을지로`는 404 `unknown-region`(옛 좌표 설정이 쓰이지 않음). `/health` 본문에 `LEGACY_HEALTH_FIELDS`의 키가 하나도 없음(상수를 돌며 `Object.hasOwn`으로 단언한다).
  16. **`/logs`는 404**: 15의 fixture(옛 `logToken` 있음)에서 `/logs`, `/logs?token=xxxxxxxxxxxxxxxx`, `Authorization: Bearer xxxxxxxxxxxxxxxx` 머리말을 붙인 `/logs`가 모두 404 `not-found`.
  17. **`/health` 새 모양**: 첫 조회 전 `{ ok: true, recommend: { regions: { count: null, loadedAt: null, error: null }, picks: {} } }`. 1의 성공 뒤 `regions`가 `{ count: 2, loadedAt: <START ISO>, error: null }`, `picks.검암`이 `{ state: 'ready', weatherClass: 'cold', count: 4, receivedAt: <START ISO>, error: null }`. 가짜 `readStoreRows`도 넘기면 `Object.keys(body)`가 `['ok', 'stores', 'recommend']`.
  18. **공통 처리**: `OPTIONS /recommend`(허용 출처) → 204, 본문 없음, `Access-Control-Allow-Methods: GET, OPTIONS`. `POST /recommend` → 405 `method-not-allowed`, `Allow: GET, OPTIONS`. 모르는 경로 `/foo` → 404 `not-found`. 요청 주소가 `'http://['`처럼 해석할 수 없으면 500 `internal-error`이고 `logger.error`가 한 번 불림(이 케이스만 `encodeURI`를 거치지 않고 넘긴다).
  19. **모르는 지역 로그 제한**(지금 파일 255~290행의 두 테스트를 옮긴다): 제어문자·40자 자르기·10분 중복 막기(`'등록되지 않은 지역: 가  ' + '나'.repeat(37)`), 최근 200개만 기억. 지역 목록은 5분마다 다시 받으므로 `tick`을 넘겨도 가짜 `/v1/regions`가 계속 `REGIONS`를 준다(기본 동작).

#### 9. 사이트
##### 9-1. `js/app.js`
- 23행 import에서 `formatUpdatedAt`을 지운다.
- `renderRecommendation`의 532~534행을 다음으로 바꾼다.

  ```js
  els.recommendDetails.textContent = result && enabled
    ? `🤖 AI 추천 · ${result.region} 점심시간 날씨 기준`
    : '';
  ```

  `source`에 따른 `날씨 기준` 분기와 `· HH:MM 갱신`을 없앤다. 그 밖의 줄(배지, 문구, 안내, `loadRecommendation`, `applyRecommendation`)은 바꾸지 않는다.
##### 9-2. `js/recommend.js`
- 1~3행 `updatedAtFormatter`와 58~60행 `formatUpdatedAt`을 지운다. `parseRecommendation`(`updatedAt` 검사와 `source` 처리 포함), `fetchRecommendation`, `pickVisibleCategories`, `formatRecommendationAnnouncement`, `buildRecommendUrl`은 바꾸지 않는다.
##### 9-3. `js/feedback.js` — 고치지 않는다
코드에서 확인한 사실(`js/feedback.js:19~30`): `formatWeatherSummary`는 `conditions`에 `rain`이 있으면 `badge.includes('눈')`으로 눈과 비를 가르고, 체감온도와 강수확률은 `Number.isFinite`일 때만 붙인다. 그래서 서버가 숫자 세 개를 `null`로 보내면 의견에 붙는 날씨는 `추움`, `비`, `눈`처럼 분류만 남는다(설계서 5.3절의 "사이트 코드는 숫자가 없으면 빼고 적게 이미 되어 있다"와 같다). 눈 배지 `❄️ 오늘 눈`에는 `눈`이 들어 있으므로 눈 판정도 지금처럼 된다.
##### 9-4. 버전
사이트 코드를 고친 뒤 `npm run bump`를 실행하고 생성된 변경(`index.html`과 `js/*.js`의 `?v=`)을 그대로 둔다. `server/`의 import는 bump 대상이 아니다.

#### 10. 문서
##### 10-1. `docs/SETUP.md` — "AI 메뉴 추천 서버" 절(지금 122~143행)을 다시 쓴다
기존 SETUP의 문어체를 따른다. 절 제목은 그대로 `## AI 메뉴 추천 서버`다. 처음 두 문단(124~129행: 설정 복사, `compose up` 전에 파일 만들기, UID 1000)은 그대로 둔다. 그 아래 목록(131~143행) 가운데 **133행(`port`가 곧 호스트 포트, `allowedOrigins`, 외부 HTTPS 주소 안내)은 그대로 남기고**, 나머지를 지운 뒤 다음 내용을 담는다.
- 하는 일: 추천은 ai-selector-module이 미리 만들어 둔 값을 받아 쓴다. 서버는 `/recommend?region=` 요청을 받으면 ai-selector-module API의 `GET /v1/pick?region=<지역>&meal=lunch`를 부르고 값을 사이트의 모양으로 바꿔 건넨다. 서버는 스스로 AI를 부르거나 날씨를 받지 않는다. 날씨 분류(`cold`, `hot`, `rain`, `snow`, `mild`)는 배지로 바뀐다(비·눈 → 더움 → 추움 순으로 하나).
- 설정: `server/config.json`에 `recoApi`(`url`, `token`)를 넣는다. `url`은 `http://` 또는 `https://`로 시작하고(끝 슬래시는 있어도 된다) 운영값은 `http://192.168.0.200:8788`이다. **토큰은 git에 올라가지 않는 `server/config.json`에만 둔다.** 화면 코드(`js/`)나 저장소의 다른 파일에 넣지 않는다. 형식이 틀리면 `추천 서버 설정 형식 오류`로 시작하지 않는다. `recoApi`가 없으면 `/recommend`는 404이고 화면의 추천 줄이 숨는다.
- 옛 설정 키(`sheetCsvUrl`, `regions`, `weatherModel`, `lunchHours`, `classifier`, `recommender`, `logToken`, `logDir`, `tagsFile`)는 남아 있어도 무시된다. 정리할 때 지우면 된다.
- 지역: API에 등록된 지역만 추천한다. 서버는 `GET /v1/regions`로 지역 목록을 받아 5분 동안 쓰고, 목록에 없는 지역은 API를 부르지 않고 404(`unknown-region`)로 답한다. 지역을 더하는 일은 ai-selector-module의 설정과 가게 자료에서 한다. 추천 서버 설정은 고칠 필요가 없다.
- 네트워크: API는 내부망에만 열려 있다. Compose가 호스트 네트워크를 쓰므로 컨테이너에서 `192.168.0.200:8788`로 닿는다. 서버가 뜰 때는 API에 접속하지 않고 첫 요청 때 부른다. 호출 제한 시간은 3초다.
- 캐시: 지역별로 5분 동안 받아 둔 추천을 쓴다. API가 실패하면 같은 날 받아 둔 추천을 계속 내보내고 5분 뒤 다시 시도한다. 한국 날짜가 바뀌면 어제 받은 추천은 쓰지 않는다.
- 추천이 없는 날: API의 업종 목록이 비어 있으면(이유는 API의 `state`) `/recommend`는 503(`recommend-unavailable`)이고 화면의 추천 줄과 날씨 배지가 모두 숨는다. API에 닿지 않거나 오류이거나 응답 모양이 다를 때도 같다. 룰렛과 업종 선택은 그대로 쓸 수 있다.
- 확인: `curl http://localhost:8787/health`의 `recommend.regions`(`count`, `loadedAt`, `error`)와 `recommend.picks.<지역>`(`state`, `weatherClass`, `count`, `receivedAt`, `error`). `picks`에는 오늘 조회한 지역만 나오고 날짜가 바뀌면 비워진다. `error`의 값(`timeout`, `network`, `http-401` 등 `http-<상태 코드>`, `shape`, `region-mismatch`, `meal-mismatch`, `date-mismatch`)과 뜻을 짧게 적는다. `http-401`이면 토큰을 확인한다. 자세한 내용은 `docker logs lunch-recommend`의 `[recommend]` 줄에 있고 토큰은 `***`로 가려진다. 이어서 `curl 'http://localhost:8787/recommend?region=검암'`.
- 남은 것 정리(038 배포 때 한 번): 이전 버전의 Compose가 만든 Claude 로그인 볼륨과 업종 태그 볼륨은 더 쓰지 않는다. `docker volume ls`로 이름을 확인하고(`-f server/compose.example.yml`로 올렸다면 보통 `server_claude-config`, `server_category-tags`) 필요 없으면 `docker volume rm <이름>`으로 지운다. 호스트의 `server/data/logs/` 폴더(예전 AI 호출 기록)도 필요 없으면 지운다. 컨테이너는 `docker compose -f server/compose.example.yml up -d --build`로 다시 올린다.
- 사이트 주소: `js/config.js`의 `RECOMMEND_URL`에 서버의 HTTPS 기본 주소를 끝 슬래시 없이 넣고 `npm run bump` 후 배포한다(지금 143행의 내용 유지).
- 지울 것: Open-Meteo·`weatherModel` 안내(132행), Claude 로그인(134행), 미리 준비하기와 규칙 추천(135행), 태그 파일(136행), 옛 `/health` 필드(137~138행, 140행), 호출 기록과 `/logs`(139행, 141~142행).
- "가게 목록 DB 연결" 절(145행~)은 고치지 않는다.

##### 10-2. `README.md` — 사실과 달라지는 현재형 서술만 고친다
아래가 고칠 곳의 전부다(줄 번호는 작업 시작 시점 기준). 문체는 README의 해요체를 따른다. 배지, 첫 소개 문장(9행), 스크린샷 파일, `tests/ … 178개` 줄은 건드리지 않는다.
- 47행 `🤖 AI 메뉴 추천`: "AI는 지역별 점심시간 날씨를 보고 업종 2~6개와 한 줄 문구를 골라요 … AI 결과가 준비되지 않거나 실패하면 날씨 규칙으로 답하고, 안내 아래 작은 글씨에 출처를 표시해요. 추천을 꺼둬도 비·더위·추위에는 날씨 배지가 보이고"를 사실에 맞게 고친다. 담을 내용: 추천은 날씨 추천 서비스(ai-selector-module)가 지역별 점심시간 예보를 보고 미리 만든 업종과 한 줄 문구다. 추천이 없는 날에는 추천 줄이 숨는다. 추천을 꺼둬도 추천이 있는 날 비·눈·더위·추위면 날씨 배지가 보인다. 업종은 언제든 직접 바꿀 수 있다. 켜기·기본값 꺼짐 안내는 유지한다.
- 93행 스크린샷 `alt`의 "서울 시각 갱신 표시"를 뺀다(이미지 파일은 그대로 둔다).
- 101행 문단: "Docker에서 Node 22의 내장 HTTP 서버로 실행하고, Open-Meteo와 Claude Code CLI를 사용해요."를 "Docker에서 Node 22의 내장 HTTP 서버로 실행하고, 추천은 내부망의 날씨 추천 API(ai-selector-module)에서 받아 와요."와 같은 뜻으로 바꾼다. 나머지 문장은 그대로 둔다.
- 137행 문단과 139~160행 mermaid 그림: "서버는 해당 지역의 결과를 먼저 메모리에서 찾고, 결과가 준비되기 전에는 날씨 규칙으로 바로 답해요."를 "서버는 지역별로 5분 동안 받아 둔 값을 쓰고, 없으면 날씨 추천 API에서 그 지역의 오늘 점심 추천을 받아 와요. 추천이 없는 날에는 추천 줄을 숨겨요."와 같은 뜻으로 바꾼다. 그림은 `브라우저 -- GET /recommend --> 추천 서버(지역 목록·추천 캐시 5분) -- GET /v1/regions · /v1/pick --> 날씨 추천 API(ai-selector-module)`와 `추천 서버 -- 업종 · 문구 · 날씨 배지 --> 브라우저`만 남기는 모양으로 다시 그린다(Open-Meteo, 점심 시트 CSV, Claude Code CLI, 규칙 추천 노드 삭제). 가게 목록(`/stores`)은 이 그림에 넣지 않는다.
- 307행 기술 스택 `AI 추천 서버`: `Node 22 \`node:http\` · mysql2 · Open-Meteo · Claude Code CLI (\`claude -p\`) · Docker`를 `Node 22 \`node:http\` · mysql2 · 날씨 추천 API(ai-selector-module) · Docker`로 바꾼다.
- 332행 `recommend.js` 설명의 `· 시간 표시`를 뺀다.
- 338~355행 `server/` 아래:
  - `index.js` 줄 설명에서 `· 추천 미리 준비`를 뺀다.
  - `app.js` 줄을 `# /recommend · /stores · /health`로 바꾼다(`CLI 대기열` 삭제).
  - `reco.js` 줄을 더한다(예: `# 추천 API 응답 검사 · 날씨 분류 → 배지`). 위치는 `store-db.js` 줄 다음.
  - `weather.js`, `sheet.js`, `rules.js`, `tags.js`, `recommender.js`, `pick-jobs.js`, `classifier.js`, `data/category-tags.json` 줄을 지운다. 마지막 항목이 바뀌므로 트리 기호(`└─`)를 맞춘다.
  - `Dockerfile` 줄을 `# Node 22 이미지`로, `compose.example.yml` 줄을 `# 컨테이너 · 상태 확인 예제`로 바꾼다(`볼륨`과 `Claude Code CLI` 삭제).
- "고민했던 것들"의 과거 이야기(251~268행 포함)는 고치지 않는다. 다만 `AI를 언제, 몇 번 부를까` 블록 안, 266행 목록 다음·268행 `</details>` 앞에 빈 줄을 두고 다음 한 문단을 더한다: `v2.8.1부터는 날씨 수집과 AI 추천을 별도 서비스(ai-selector-module)로 옮겼어요. 그쪽이 하루 일정에 따라 지역별 추천을 미리 만들어 두고, 이 서버는 그 값을 받아 화면에 맞게 바꿔 건네기만 해요.`

#### 11. 작업 기록
- 이 파일 아래에 `## 완료 보고 (Codex)`를 쓴다(037과 같은 구성: 변경 파일, 셀프리뷰 표, 임시 설정 기동 검사 표, 판단 및 남은 확인).
- `docs/agents/worklog.md` 끝에 `- 2026-12-15 HH:MM [codex] 사이클 038 …` 한 줄을 더한다(037 줄과 같은 형식, 실제 날짜와 시각).

### 완료 조건 (DoD)
- 위 1~11이 구현되어 있다.
- 테스트(Node 내장 `node:test`, DOM 없음, 실제 네트워크·DB 없음)
  - 지운 테스트 파일 7개가 없다(8-1).
  - `tests/server-stores-app.test.js`는 8-2의 변경만 있고 통과한다.
  - `tests/recommend.test.js`는 8-3의 변경만 있고 통과한다.
  - 새 `tests/server-reco.test.js`(8-4)와 다시 쓴 `tests/server-app.test.js`(8-5)의 케이스가 모두 있고 통과한다. 특히 다음이 빠지지 않는다: 변환 함수의 조각 조합·모르는 조각·`null`, 응답 검사의 각 거부 사유, `/recommend`의 여섯 경우(200, 추천 없음 503, API 실패 503, 미등록 404, `region` 없음 400, 설정 없음 404), 날짜가 바뀐 캐시 미사용, 지역 목록 캐시와 미등록 지역에서 `/v1/pick` 미호출, 5분 캐시 재사용, API 요청 주소·머리말 단언, 토큰이 응답·`/health`·로그에 없음, 옛 설정 키가 있어도 `createApp`이 동작, `/logs` 404, `/health` 새 모양.
  - 다른 기존 테스트는 고치지 않고 통과한다.
- 걷어낸 흔적이 없다. 아래 명령은 `server/config.json`과 `server/node_modules`를 읽지 않는다(`git grep --untracked`는 추적 파일과 무시되지 않은 새 파일만 본다).
  1. `git grep -n -i --untracked -E "ai-log|pick-jobs|classifier\.js|recommender\.js|rules\.js|sheet\.js|tags\.js|weather\.js|category-tags|claude|open-meteo|runClaude|tagStore|aiLog|warmUp|preWarm|createHandler|createFileLog|LUNCH_RECOMMEND_SEED|CLAUDE_CONFIG_DIR|DISABLE_AUTOUPDATER" -- server tests` — 결과 없음(종료 코드 1).
  2. `git grep -n --untracked -E "sheetCsvUrl|weatherModel|lunchHours|logToken|logDir|tagsFile|classifier|recommender" -- server` — 결과 없음.
  3. `git grep -n --untracked -E "sheetCsvUrl|weatherModel|lunchHours|logToken|logDir|tagsFile|classifier|recommender" -- tests` — `tests/server-app.test.js`의 `LEGACY_CONFIG`와 `LEGACY_HEALTH_FIELDS` 정의 줄(들)에서만 나온다. 결과를 보고에 붙인다.
  4. `git grep -n --untracked "formatUpdatedAt" -- js tests` — 결과 없음.
  5. `ls server` — `ai-log.js`, `classifier.js`, `pick-jobs.js`, `recommender.js`, `rules.js`, `sheet.js`, `tags.js`, `weather.js`, `data`가 없다.
- 셀프리뷰에서 순서대로 실행하고 결과를 보고에 적는다.
  1. 작업 전 `npm test`(시작 시점 테스트 수 기록), `git status --short`, `git diff --stat`.
  2. `npm run bump`
  3. `npm test` — 모두 통과, 실패·건너뜀 0개. 통과 수를 적는다.
  4. `git diff --check`
  5. `git status --short` — 이번 변경(지운 파일의 ` D` 포함)과 착수 전 항목만 있는지, 루트에 `node_modules`·잠금 파일이 생기지 않았는지.
  6. `git diff --exit-code -- package.json` — 출력 없이 종료 코드 0.
  7. 위 grep 1~5.
  8. 루트 `npm test`가 `server/node_modules` 없이도 도는지: `server/node_modules`를 잠시 다른 이름으로 옮기고 `npm test`를 돌린 뒤 되돌린다.
- 임시 설정 기동 확인: 임시 폴더에 설정 파일을 만들고 `node server/index.js --config <임시 파일>`로 띄운다. `port`는 비어 있는 높은 포트이고, 모든 경우에 `db`는 넣지 않는다. 결과를 표로 보고에 적는다.
  1. `{ port, allowedOrigins }`만 → 뜬다. `/recommend?region=검암`과 `/stores?mode=lunch`가 404 `not-found`, `/health`가 `{"ok":true}`.
  2. `recoApi.url`이 **닫힌 로컬 포트**(`http://127.0.0.1:<쓰지 않는 높은 포트>`, 먼저 닫혀 있는지 확인)를 가리킴 → 뜨고(기동 로그에 API 오류 없음), `/recommend?region=검암`이 3초 안에 503 `recommend-unavailable`, 이어서 `/health`의 `recommend.regions.error`가 `network`, 서버 출력의 `[recommend]` 줄에 토큰 값이 없음. 걸린 시간을 적는다.
  3. 옛 키를 모두 넣은 설정(`sheetCsvUrl`, `regions`, `weatherModel`, `lunchHours`, `classifier: "claude"`, `recommender: "claude"`, `logToken`, `logDir`, `tagsFile`) + 2의 `recoApi` → 뜬다. 기동 뒤 몇 초 동안 외부 접속이나 `claude` 실행 시도가 없다(서버 출력에 `[ai]` 줄 없음), `/health`에 옛 필드가 없다.
  4. `recoApi` 형식 오류(`url: "192.168.0.200:8788"`(스킴 없음), `token: ""`, `token: "   "`, `recoApi: []`, `recoApi: null` 중 최소 세 가지) → `추천 서버 설정 형식 오류`로 종료(종료 코드 1).
  5. 가짜 API: 임시 폴더에 Node 스크립트를 만들어 `127.0.0.1`의 빈 높은 포트에 띄운다. `Authorization: Bearer <임시 토큰>`이 아니면 401 `{"error":"unauthorized"}`, `/v1/regions`면 `{"regions":[{"name":"검암","nx":55,"ny":127,"categories":26}]}`, `/v1/pick?region=검암&meal=lunch`면 `date`를 **실행 시각의 한국 날짜**(`new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(Date.now())`)로 채운 `{"region":"검암","date":…,"meal":"lunch","state":"ready","categories":["동태탕","뼈해장국","우동","마라"],"message":"…","weather_class":"cold+rain"}`을 준다. `recoApi`를 `{ "url": "http://127.0.0.1:<그 포트>/", "token": "<임시 토큰>" }`로 두고 서버를 띄운 뒤 `/recommend?region=검암` → 200, `categories`가 가나다순, `weather.conditions`가 `["rain","cold"]`, `badge`가 `☔ 오늘 비`. `/recommend?region=서울역` → 404 `unknown-region`이고 가짜 API에 `/v1/pick` 요청이 오지 않음(가짜 API가 받은 경로를 출력하게 해 확인). 토큰을 틀리게 바꿔 서버를 다시 띄우면 503이고 `/health`의 `regions.error`가 `http-401`. 가짜 API 스크립트는 저장소에 남기지 않는다.
- Docker가 있으면 `docker build -f server/Dockerfile .`를 037처럼 **Dockerfile이 복사하는 파일만 담은 임시 컨텍스트**(`package.json`, `js/`, `server/*.js`, `server/package.json`, `server/package-lock.json`, `server/Dockerfile`)로 실행한다(실제 `server/config.json`을 컨텍스트에 넣지 않기 위해서다). 성공 여부와, 네트워크를 끈 컨테이너(`--network none`)에서 ① `sh -c 'command -v claude || echo no-claude'` → `no-claude` ② `/app/server`에서 `node -e "import('mysql2/promise').then(() => console.log('ok'))"` → `ok` ③ `ls /app/server`에 지운 파일이 없음을 적는다. 컨테이너를 실제 API·DB에 붙여 띄우지 않는다. Docker가 없으면 "확인하지 못함"이라고 적는다.
- 이 파일 아래 `## 완료 보고 (Codex)`와 `docs/agents/worklog.md` 한 줄(11절). 보고에는 변경 파일 목록(지운 파일 포함), 위 명령과 결과, 명세와 달라진 점·판단한 점(없으면 "없음"), 미해결·확인 필요를 적는다.

### 주의
- 실제 API·DB 연결, 컨테이너 기동, 실사이트 동작은 사용자가 확인한다. 브라우저로 띄워 보지 못했으면 "됐다"고 쓰지 말고 확인하지 못했다고 적는다. 로컬에서 사이트를 띄우면(`npx serve -l 5173 .`) `RECOMMEND_URL`·`STORES_URL`이 운영 추천 서버를 가리키므로 운영 서버를 부르게 된다. 운영 서버를 부르는 것이 싫으면 띄워 보지 않는다. 띄우더라도 별점·의견 전송은 누르지 않는다.
- `createCache`는 실패를 5분 동안 기억한다. 테스트에서 "다시 불리는지"를 볼 때는 가짜 `now`를 5분 이상 넘긴다. 오래된 값을 내보내는 요청은 다시 읽기를 기다리지 않고 곧바로 답하므로, 뒤의 결과(`/health`)를 보려면 `await setImmediate()`(`node:timers/promises`)로 한 번 넘긴다. 시간 초과 테스트는 실제 타이머(`recoTimeout`을 짧게)를 쓴다.
- 자정 직전에 보낸 API 요청의 응답이 자정을 넘겨 도착하면 응답의 `date`(전날)가 맞지 않아 `date-mismatch`가 되고, 그 실패가 5분 동안 기억된다. 자정 직후 길어야 5분 동안 503이 나오는 것은 의도된 동작이다(점심과 무관한 시간대다). 핸들러의 날짜 겹 검사는 사실상 닿지 않는 방어선이다.
- 지역 목록과 추천은 캐시가 따로다. 지역 목록 캐시도 5분마다 다시 받으므로 `tick`을 크게 넘기는 테스트에서는 가짜 `/v1/regions`가 계속 정상 응답을 주게 한다.
- `/health`는 공개 경로다. 토큰, API 주소, 오류 문장을 넣지 않는다. 오류 라벨만 넣는다.
- `server/reco.js`는 순수 모듈로 둔다(네트워크·타이머·로그 없음). 네트워크와 캐시는 `server/app.js`에만 있다.
- 사이트·문서 문구는 존댓말(해요체) 또는 기존 SETUP의 문어체를 따른다. 서버 로그 문구는 기존처럼 평서문 조각(`[recommend] 검암 추천 실패: …`)이다.

## 완료 보고 (Codex)

추천 서버가 지역 목록과 오늘 점심 추천을 ai-selector-module API에서 받아 사이트 응답으로 변환한다. 같은 날 API 갱신이 실패하면 마지막 성공 값을 6시간까지 쓸 수 있다. 정상적으로 받은 빈 업종 목록은 이전 추천을 덮어쓰고 한국 날짜가 바뀌면 전날 추천은 만료된다.

### 변경 파일

- 서버에 `server/reco.js`를 추가하고 `server/app.js`, `server/index.js`, `server/config.example.json`, `server/Dockerfile`, `server/compose.example.yml`을 고쳤다. 가게 목록의 캐시 준비 코드와 요청 분기는 037 구현을 유지했다.
- `server/`에서 `ai-log.js`, `classifier.js`, `pick-jobs.js`, `recommender.js`, `rules.js`, `sheet.js`, `tags.js`, `weather.js`, `data/category-tags.json`을 삭제했다. 비어 있는 data 폴더도 제거했다.
- `js/app.js`, `js/recommend.js`에서 추천 안내의 갱신 시각과 규칙 추천 표기를 제거했다. bump는 모듈 참조가 있는 `index.html`과 `js/{animation,app,config,data,dialogs,notice-markup,reveal,select,store-server}.js`에 해시를 반영했다.
- `tests/server-reco.test.js`를 추가하고 `tests/server-app.test.js`, `tests/server-stores-app.test.js`, `tests/recommend.test.js`를 갱신했다. 삭제한 테스트는 `tests/server-{ai-app,ai-log,pick-jobs,recommender,rules,storage,weather-model}.test.js` 7개다.
- 문서와 작업 기록을 `README.md`, `docs/SETUP.md`, `docs/agents/worklog.md`, 이 지시서에 반영했다.

### 셀프리뷰

| 실행 명령 | 결과 |
|---|---|
| 착수 전 `npm test`, `git status --short`, `git diff --stat` | 037을 포함한 301개 통과. 추적 파일 19개 변경(206줄 추가, 49줄 삭제)과 기존 미추적 항목 확인. |
| `npm run bump` | 콘텐츠 해시 `1145115c50b1`. 다시 실행했을 때 0개 변경. |
| `npm test` | 295개 통과. 실패·취소·건너뜀 0개. |
| `git diff --check` | 출력 없이 종료 코드 0. |
| `git status --short` 및 루트 패키지 확인 | 착수 전 항목과 이번 수정·추가·삭제 파일만 확인. 루트 node_modules·잠금 파일 없음. |
| `git diff --exit-code -- package.json` | 출력 없이 종료 코드 0. |
| 완료 조건의 git grep 1·2·4 | 모두 일치 0건(종료 코드 1). |
| 완료 조건의 git grep 3 및 `ls server` | 옛 키는 아래 두 테스트 상수에만 존재. 서버에서 삭제 대상과 data 폴더가 사라진 것을 확인. |
| server/node_modules를 임시 폴더로 옮긴 뒤 `npm test` | 295개 통과. 실패·취소·건너뜀 0개. 확인 후 원위치로 복구. |
| `docker build --iidfile <임시 파일> -f server/Dockerfile .` | Dockerfile의 복사 대상만 담은 임시 컨텍스트에서 성공. 별도 인증서 패키지 설치 없이 npm ci 성공. |
| 이미지에서 `docker run --rm --network none`으로 3회 검사 | `command -v claude || echo no-claude` → no-claude. /app/server에서 mysql2/promise import → ok. `ls /app/server` → app.js, cache.js, index.js, node_modules, package-lock.json, package.json, reco.js, store-db.js, stores.js. |

grep 3 출력은 다음과 같다.

```text
tests/server-app.test.js:20:  sheetCsvUrl: 'https://example.com/sheet.csv',
tests/server-app.test.js:22:  weatherModel: 'ecmwf_ifs025', lunchHours: [11], classifier: 'off', recommender: 'off',
tests/server-app.test.js:23:  logToken: 'x'.repeat(16), logDir: '/tmp/lunch-logs', tagsFile: 'old-tag-file.txt',
tests/server-app.test.js:25:const LEGACY_HEALTH_FIELDS = ['untagged', 'lastClassifyError', 'classifier', 'tagsFileError', 'recommendations', 'lastRecommendError', 'ai'];
```

### 임시 설정 기동 검사

모든 경우에 DB 설정을 생략하고 `node server/index.js --config <임시 파일>`로 실행했다.

| 설정 | 결과 |
|---|---|
| port와 allowedOrigins만 지정 | 기동 성공. /recommend와 /stores는 각각 404 not-found, /health는 {"ok":true}. |
| 미리 닫힘을 확인한 로컬 고포트 | 기동 성공. 첫 추천 요청은 8.5ms 만에 503 recommend-unavailable, /health의 regions.error는 network. 오류 로그에 임시 토큰 없음. |
| 옛 설정 키 전체와 닫힌 포트 | 기동 후 2초 동안 추가 로그 없음. /health는 ok와 recommend만 포함했고 regions.loadedAt은 null. |
| 잘못된 recoApi | URL 스킴 누락, 빈 토큰, 공백 토큰, 배열, null 다섯 경우 모두 설정 형식 오류로 종료 코드 1. |
| 로컬 가짜 API, URL 끝 슬래시, 정상 토큰 | 검암은 200, 업종 순서는 동태탕·마라·뼈해장국·우동. cold+rain은 conditions [rain, cold], 배지 ☔ 오늘 비. 미등록 서울역은 404 unknown-region이었고 가짜 API가 받은 pick은 검암 1건뿐이었다. |
| 같은 가짜 API에 틀린 토큰 | 503 recommend-unavailable, /health의 regions.error는 http-401. |

### 판단 및 남은 확인

설계와 달라진 점은 없다. 운영 API의 실제 지역별 추천과 DB 목록, 배포 환경의 Caddy 경로 및 브라우저 표시는 사용자가 확인할 항목이다.

## 완료 확인 (PM)

2026-12-15에 수정 회차 없이 완료로 본다.

- PM 직접 확인: `npm test` 295개 통과(걷어낸 기능의 테스트 파일 7개를 지우고 새 테스트를 더한 수), 루트 `package.json` 무변경, `git diff --check` 통과, `server/reco.js`·`server/app.js`·`server/index.js` 전체를 읽었다.
- reviewer: Must·Should 없음. Nit 3건(200대가 아닌 응답의 본문을 닫지 않음 — 지시서가 선택 사항으로 둔 것, API가 추천은 주고 문구만 `null`로 주면 화면 낭독 문구가 빈 채로 읽힘, 캐시가 빈 첫 요청은 지역 목록과 추천을 차례로 불러 사이트의 3초 제한을 넘길 수 있음).
- supervisor 적대검증: PASS. 가짜 API로 실제 기동 7가지(느린 응답, 본문 없음, 200인데 HTML, 리다이렉트, 401, 연결 끊김, 정상), 자정 넘김, 동시 요청 50개와 미등록 지역 500개, 토큰이 든 오류 문장, 구현을 틀리게 바꾼 사본 38개(31개 검출), `server/node_modules` 없는 사본에서 295개 통과, `docker build`를 직접 확인했다. Nit 4건은 고치지 않는다: 토큰이 200자 경계에 걸치는 로그 케이스·`logger.warn` 예외 케이스·`rain+snow` 케이스가 테스트에 없다(구현은 맞다), `recoApi.url`에 계정을 넣어 쓰면(`https://아이디:비번@주소`) 오류 로그에 주소째 남는다(이 서비스는 토큰 방식이라 해당하지 않는다).
- supervisor DoD 판정: 19/19 도달.

PM이 정한 것:
1. README 테스트 배지를 295로 고쳤다. `APP_VERSION`은 배포 때 올린다.
2. 옛 서버가 하던 문구 60자 제한과 업종 6개 상한은 ai-selector-module의 `reco/prompt.py` `check()`가 하고 있다(적대검증에서 코드로 확인). 추천 서버는 업종 이름 20자 제한만 다시 한다.

사용자가 확인할 것(배포 때): `server/config.json`에 `recoApi`(주소와 조회 토큰)를 넣는다. `/health`의 `recommend.regions`와 `recommend.picks`, `/recommend?region=검암`, 실사이트의 추천·배지·의견 첨부. 이전 버전이 만든 Docker 볼륨(Claude 로그인, 업종 태그)과 `server/data/logs/` 폴더는 필요 없으면 지운다(`docs/SETUP.md` 참고). API가 추천은 주고 문구만 비워 보내는 경우가 실제로 있는지는 운영에서 지켜본다.
