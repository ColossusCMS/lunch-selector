# 035 날씨 예보 모델 지정 (서버)

## 지시 (PM)
- 설계서: 없음(작은 변경이라 이 지시서가 명세다). 사용자 합의 완료(2026-12-02).
- 앞선 작업: 034(AI 호출 기록). 이번 작업은 `server/weather.js` 중심의 작은 수정이다.
- 회차: 최초.
- 작업 시작 시점의 저장소: `main` = `9be37b7`. 작업트리에는 이 지시서와, 이번 작업과 무관한 미추적 파일(`docs/design/2026-11-27/store-ledger-requirements.md`, `docs/research/`)과 `.DS_Store` 변경이 있다. 무관한 파일은 건드리지 않는다. 기존 테스트는 236개다.

### 배경
사용자가 "오늘 점심시간 날씨가 서버 값만큼 낮지 않았다"고 지적했고, PM이 2026-12-02에 실측으로 확인했다.
- 서버는 Open-Meteo를 모델 지정 없이 부른다(`best_match`). 검암 좌표(37.569, 126.674)에서 이 값은 `jma_seamless`(일본 기상청 모델)와 소수점까지 같았다. `kma_seamless`는 값이 비어 있었다.
- 2026-12-02 11~13시 기온: 김포공항 관측(METAR) 12·14·15℃, 서버가 받은 값 6.5·7.8·8.7℃.
- 최근 6일(11-27~12-02) 12시 기온, 김포 관측 대비: `best_match`는 15→14.9, 10→7.6, 6→4.2, 14→11.5, 13→10.6, 14→7.8. `ecmwf_ifs025`는 15.0, 8.9, 5.1, 12.6, 12.0, 12.1.
- `models=ecmwf_ifs025`를 지정해도 서버가 쓰는 네 항목(`apparent_temperature`, `precipitation_probability`, `precipitation`, `weather_code`)이 모두 값으로 오고, **모델을 하나만 지정하면 응답의 `hourly` 키 이름이 지금과 같다**(접미사가 붙지 않는다). 둘 다 실제 호출로 확인했다.

### 목표
Open-Meteo 요청에 예보 모델을 지정한다. 기본값은 `ecmwf_ifs025`이고 설정으로 바꿀 수 있다.

### 하지 말 것
- 날씨 판정 규칙(`server/rules.js`의 기준값·판정 방식), AI 프롬프트, `/recommend`·`/health` 응답 형식은 바꾸지 않는다.
- 프론트(`index.html`, `js/`, `css/`), `APP_VERSION`, `npm run bump`는 건드리지 않는다.
- 모델 여러 개를 섞어 쓰거나, 지정 모델이 비었을 때 다른 모델로 자동 전환하는 동작은 넣지 않는다.
- `server/config.json`(사용자 실제 설정)은 읽지도 고치지도 않는다.
- 테스트에서 실제 Open-Meteo·`claude`를 부르지 않는다. 커밋하지 않는다.

### 만들 것·고칠 것
1. **설정 `weatherModel`** (선택, 문자열)
   - 없으면 `"ecmwf_ifs025"`로 본다. 사용자가 서버 설정을 고치지 않아도 새 기본값이 적용되게 하기 위해서다.
   - `server/index.js` 검증: 없거나, `/^[a-z0-9_]{1,40}$/`에 맞는 문자열. 아니면 지금처럼 `추천 서버 설정 형식 오류`.
   - `"best_match"`를 넣으면 예전 동작(Open-Meteo가 고르는 모델)으로 돌아간다. Open-Meteo는 `models=best_match`를 받는다.
   - `server/config.example.json`에 `"weatherModel": "ecmwf_ifs025"`를 더한다.
2. **요청 주소** (`server/weather.js`)
   - `buildWeatherUrl({ lat, lon }, model)`이 쿼리에 `models=<model>`을 더한다. `model`을 생략하면 `ecmwf_ifs025`다. 기존 쿼리 항목(`latitude`, `longitude`, `hourly`, `timezone`, `forecast_days`)은 그대로 둔다.
   - `createWeatherCache`가 `weatherModel`을 받아 넘긴다. `server/app.js`는 `config.weatherModel`을 전달한다.
3. **빈 응답 방어** (`server/weather.js`의 `createWeatherCache` 로더 안)
   - 지정한 모델에 자료가 없으면 Open-Meteo는 오류 대신 값이 전부 `null`인 배열을 준다(`kma_seamless`에서 실제로 그랬다). 지금 코드는 이 경우를 "무난"으로 판정한다.
   - 점심 시각 표본의 체감온도(`temperature`)가 **전부** `null`이면 `날씨 데이터 없음 (<모델 이름>)` 오류를 던진다. 그러면 기존 캐시 로직대로 `/recommend`가 `weather-unavailable`(503)로 답하고 프론트는 조용히 기존 동작으로 돌아간다.
   - **`parseLunchWeather`와 `evaluateWeather`는 바꾸지 않는다.** 기존 테스트(`tests/server-rules.test.js`의 "날씨 지표별 null을 걸러내고…")가 이 순수 함수들의 null 처리를 그대로 검증하고 있다. 검사는 로더에서 `parseLunchWeather` 결과를 받은 뒤에 한다.
   - 일부 시각만 `null`인 경우는 지금처럼 통과시킨다.
4. **문서** `docs/SETUP.md`의 "AI 메뉴 추천 서버" 절에 한 항목을 더한다: 날씨는 Open-Meteo의 `ecmwf_ifs025` 모델을 쓴다, `weatherModel`로 바꿀 수 있고 `best_match`면 Open-Meteo가 고른다, 2026-12-02에 `best_match`(이 지역에서는 일본 기상청 모델 값)가 관측보다 2~6℃ 낮아서 바꿨다, 모델에 자료가 없으면 추천이 꺼진 것처럼 동작하고 `/recommend`가 503 `weather-unavailable`을 준다.

### 완료 조건 (DoD)
- 위 1~4가 구현되어 있다.
- 테스트(가짜 `fetchFn`·`now`):
  - `buildWeatherUrl`: `model` 생략 시 `models=ecmwf_ifs025`, 지정 시 그 값, 기존 쿼리 항목 유지.
  - app: 설정에 `weatherModel`이 없으면 날씨 요청 주소에 `models=ecmwf_ifs025`가 있고, `weatherModel: "best_match"`면 `models=best_match`가 있다.
  - app: 점심 시각 체감온도가 전부 `null`이면 `/recommend`가 503 `weather-unavailable`이고 AI 작업(`classify`)이 불리지 않는다. 일부만 `null`이면 200이다.
- **기존 236개 테스트는 고치지 않고 통과한다.** 고쳐야 하는 곳이 있으면 멈추고 이유를 보고에 적는다. (`tests/server-rules.test.js:35`의 `buildWeatherUrl` 테스트는 `models`를 단언하지 않으므로 그대로 통과해야 한다.)
- 셀프리뷰에서 실행하고 결과를 보고에 적는다: `npm test`, `git diff --exit-code -- index.html js css`, `git diff --check`, `git status --short`.
- `node server/index.js --config <임시 설정>`으로 `weatherModel`이 없는 설정, `"best_match"`, 잘못된 값(`"ECMWF"`, `""`, 숫자)을 각각 띄워 보고 결과를 보고에 적는다(임시 설정은 `classifier`·`recommender`를 `"off"`로, `logDir`·`tagsFile`을 임시 폴더로).
- 이 파일 아래에 "완료 보고 (Codex)"를 쓰고 `docs/agents/worklog.md`에 한 줄을 더한다.

### 주의
- 캐시 키는 지금처럼 지역이다. 모델은 서버가 뜰 때 정해지므로 키에 넣지 않는다.
- 오류 문장은 `/health`에 나가지 않는다(날씨 실패는 `reason: "weather-unavailable"`로만 나간다). 그래도 모델 이름 말고는 넣지 않는다.
- 사이트·문서 문구는 존댓말(해요체) 또는 기존 SETUP의 문어체를 따른다.

## 완료 보고 (Codex)

Open-Meteo 요청에 단일 모델을 지정했다. 기존 서버 설정에도 기본값 `ecmwf_ifs025`가 적용되며, `weatherModel`을 `"best_match"`로 지정하면 Open-Meteo가 모델을 선택한다.

- `server/weather.js`와 `server/app.js`에서 설정을 요청 URL까지 전달한다. 로더는 점심 표본을 추린 뒤 체감온도가 전부 비었으면 모델 이름을 담은 오류를 반환한다. 사용 가능한 캐시도 없으면 `/recommend`는 503 `weather-unavailable`로 응답한다. 한 시각이라도 유효하면 해당 값으로 추천한다.
- `server/index.js`에 설정 검증을 추가하고 `server/config.example.json`과 `docs/SETUP.md`에 사용법을 반영했다.
- `tests/server-weather-model.test.js`에 테스트 4개를 추가했다. 가짜 예보로 기본·지정 모델의 실제 요청 쿼리, 점심 체감온도가 전부 없을 때 추천 AI 호출 0회, 일부만 있고 그 값이 0℃일 때 HTTP 200을 확인했다.

### 셀프리뷰

| 실행한 명령 | 결과 |
|---|---|
| `npm test` | 기존 236개와 신규 4개, 총 240개 통과. 실패·건너뜀 0개. |
| `git diff --exit-code -- index.html js css` | 종료 코드 0, 출력 없음. |
| `git diff --check` | 종료 코드 0, 출력 없음. |
| `git status --short` | 이번 코드·예제·문서·테스트와 착수 전 변경만 표시됐다. |

임시 폴더 안에 설정 5개를 작성하고 각각 `node server/index.js --config <임시 설정 파일>`로 실행했다. `classifier`와 `recommender`는 모두 `"off"`였고, 태그와 로그도 임시 폴더를 사용했다.

| 설정 파일 | weatherModel | 기동 결과 |
|---|---|---|
| `omitted.json` | 생략 | 포트 60787에서 기동, `GET /health` 200 |
| `best_match.json` | `"best_match"` | 포트 60789에서 기동, `GET /health` 200 |
| `upper.json` | `"ECMWF"` | `추천 서버 설정 형식 오류`, 종료 코드 1 |
| `empty.json` | `""` | 같은 설정 오류, 종료 코드 1 |
| `number.json` | `123` | 같은 설정 오류, 종료 코드 1 |

명세와 달라진 점은 없다. 운영 지역의 실제 예보 값은 서버 재배포 후 확인할 수 있다.
