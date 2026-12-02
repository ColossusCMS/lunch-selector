# 034 AI 호출 기록 · 최근 이력 다양화 · 미리 준비 (서버)

## 지시 (PM)
- 설계서: `docs/design/2026-12-02/ai-call-log-design.md` (사용자 합의 완료). **설계서 3~8절 전부가 이번 범위다.** 설계서와 이 지시서가 다르면 이 지시서를 따르고 보고에 적는다.
- 앞선 작업: 027(서버 v2.4), 029(AI 직접 추천). 이번 작업은 그 `server/`를 고친다.
- 회차: 최초.
- 작업 시작 시점의 저장소: `main` = `4995195`(v2.6.2 배포됨). 작업트리에는 이번 설계서·지시서와, 이번 작업과 무관한 미추적 파일(`docs/design/2026-11-27/store-ledger-requirements.md`, `docs/research/`)이 있다. 무관한 파일은 건드리지 않는다. 기존 테스트는 194개다.
- 운영 상황: 사용자 서버에서 v2.5 서버가 Docker로 돌고 있다(`server/compose.example.yml`, 볼륨 `category-tags`가 `/app/server/data`). 이번 변경은 사용자가 `git pull` 뒤 `docker compose ... up -d --build`로 다시 배포한다.

### 목표
1. AI(Claude CLI) 호출 한 건마다 무엇을 보냈고 무엇을 받았고 어떻게 끝났는지를 파일과 표준 출력에 남긴다(설계서 3절).
2. 최근 며칠의 추천 기록을 프롬프트에 넣어 매일 같은 업종만 고르지 않게 한다(4절).
3. 평일 오전에 서버가 스스로 모든 지역의 추천을 미리 준비한다(5절).
4. `/health`에 요약을 더하고, 토큰으로 여는 `/logs`를 만든다(6절).

### 하지 말 것
- 프론트(`index.html`, `js/`, `css/`)를 고치지 않는다. `/recommend` 응답 형식도 바꾸지 않는다. `APP_VERSION`, README 배지의 버전, `npm run bump`도 건드리지 않는다. (서버가 import 하는 `js/data.js` 등은 지금처럼 그대로 쓴다.)
- `server/config.json`은 사용자의 실제 설정이다(gitignore 대상, 다른 실험에 쓰는 키가 들어 있다). 읽지도 고치지도 않는다. 예제는 `server/config.example.json`만 고친다.
- 기존 동작을 바꾸지 않는다: CLI 옵션과 120초 제한, CLI 직렬화(한 번에 하나), 재시도 규칙(30분·하루 3회), SWR 캐시, 출력 검증(`validatePick`), 안전장치(`applyGuard`), 태그 분류 흐름.
- 겹침을 서버가 검증해서 다시 부르는 동작, 모델 변경, 재시작 뒤 오늘 결과 복원, 오래된 기록 파일 삭제는 넣지 않는다.
- 테스트에서 실제 `claude`·Open-Meteo·구글 시트를 부르지 않는다. 테스트가 저장소 안(`server/data/` 포함)에 파일을 만들지 않는다(임시 폴더만).
- 커밋하지 않는다.

### 변경 대상 (파일 이름은 권장, 바꾸면 보고)
- `server/ai-log.js` (새 파일): 기록 저장소. 파일 구현과 메모리 구현. 설계서 3.5, 4.1(이력 고르기), 6.1의 `ai` 요약.
- `server/classifier.js`: `runClaude`는 문자열 반환 그대로 두고, `{ text, meta }`를 돌려주는 `runClaudeDetailed`를 새로 만든다. 실패 때 `error.meta`, 경우별 공개용 오류 문장(설계서 3.4 표).
- `server/pick-jobs.js`: 작업마다 기록 한 건, 이력을 프롬프트에 전달. 기록 저장소는 선택 인자다. **`health()`의 반환 모양은 바꾸지 않는다.**
- `server/recommender.js`: `buildPickPrompt`에 `history`(설계서 4.2).
- `server/app.js`: 태그 분류 기록, `/health`의 `ai`(지역별 `served` 집계 포함), `/logs`, `preWarm`. `classify` 기본값을 `runClaudeDetailed`로.
- `server/index.js`: 파일 기록 저장소 생성·주입, `logToken`·`logDir` 검증, 30분 간격 `preWarm`.
- `server/config.example.json`, `.gitignore`, `docs/SETUP.md`: 설계서 7절.
- `tests/`: 설계서 8절. 새 파일(`tests/server-ai-log.test.js` 등)과 기존 서버 테스트 보강.

### 완료 조건 (DoD)
- 설계서 3~7절의 동작이 구현되어 있다.
- 설계서 8절의 테스트가 모두 있다.
- **기존 194개 테스트는 설계서 8절에 적은 단언 두 곳만 고친다**(`tests/server-app.test.js`에서 `/health` 본문 전체를 `deepEqual`로 비교하는 두 곳, 기대값에 `ai`를 더하는 것만). 그 밖의 기존 테스트는 고치지 않고 통과한다. 다른 곳을 고쳐야 한다면 멈추고 이유를 보고에 적는다.
- `/health`의 `ai`를 조건에 따라 숨겨서 기존 단언을 통과시키는 방식은 금지다. `ai`는 항상 나온다.
- 이력이 없을 때 `buildPickPrompt`의 결과가 지금과 글자 하나 다르지 않다는 테스트가 있다.
- 셀프리뷰에서 다음을 실행하고 명령과 결과를 보고에 그대로 적는다.
  - `npm test` (전체 통과)
  - `git diff --exit-code -- index.html js css` (변경 없음)
  - `git diff --check`
  - `git status --short` (테스트가 저장소에 파일을 남기지 않았는지 확인)
- `docs/SETUP.md`가 갱신되어 있다.
- 이 파일 아래에 "완료 보고 (Codex)"를 쓰고 `docs/agents/worklog.md`에 한 줄을 더한다.

### 주의
- 이 서버는 인터넷에 열려 있다.
  - `/health`는 공개다. CLI가 준 오류 문장, stderr, 프롬프트, AI 응답을 `/health`에 넣지 않는다. 종료 코드와 API 오류 분류까지만 넣는다.
  - `/logs`는 `logToken`이 없으면 **존재하지 않는 주소와 똑같이** 답한다. 토큰 비교는 시간 차가 나지 않게 한다. 조회는 메모리에서만 읽는다.
- `/recommend` 경로에 `await`가 늘면 안 된다. 기록 저장과 `served` 집계가 응답을 늦추지 않는다(기록은 백그라운드 작업 안에서만 일어난다).
- 기록 저장이나 표준 출력이 실패해도 추천·분류 작업의 성공·실패 판정이 바뀌면 안 된다. 덧붙이기는 예외를 밖으로 내지 않는다. 기존 테스트에는 `logger`로 `{ warn }`만 넘기는 것이 있으므로 `logger.log?.()`처럼 부르고 `try`로 감싼다(설계서 3.6).
- `/health`의 `ai.logError`에는 파일 경로가 들어가면 안 된다. 오류 코드만 넣는다(설계서 3.5).
- 가짜 `classify`는 문자열을 돌려준다. 문자열과 `{ text, meta }`를 모두 받아야 기존 테스트가 통과한다.
- 날짜·요일·시간대 판단은 모두 `Asia/Seoul` 기준이고 주입된 `now`를 쓴다(`Date.now()`를 직접 부르지 않는다).
- 서버 진입점(`server/index.js`)은 테스트가 덮지 않는다. `preWarm`의 시간대 판단처럼 따질 것이 있는 로직은 `app.js` 쪽에 두고, `index.js`에는 조립과 `setInterval` 호출만 둔다. 구현 뒤 `node server/index.js --config <임시 설정>`으로 한 번 띄워 시작 오류가 없는지 확인한다(임시 설정은 `classifier`·`recommender`를 `"off"`로, `logDir`을 임시 폴더로, 포트는 비어 있는 것으로. 실제 CLI를 부르지 않기 위해서다). 실행한 명령과 결과를 보고에 적는다.
- Docker: `/app/server/data`는 볼륨이고 이미지의 `node` 사용자가 소유한다. `logs` 하위 폴더는 서버가 시작할 때 만든다. Dockerfile과 Compose는 바꿀 필요가 없다고 보지만, 바꿔야 한다면 이유를 보고에 적는다.
- 사이트와 프롬프트의 문구는 존댓말(해요체)이다. 다만 이번에 프롬프트에 더하는 네 줄은 AI에게 하는 지시라 설계서 문장 그대로 쓴다.

## 완료 보고 (Codex)

추천과 태그 분류가 실제로 Claude CLI를 호출할 때마다 시작 시각, 프롬프트, 응답, 실패 단계와 CLI 메타데이터를 월별 JSONL에 쓴다. `docker logs`에는 호출당 요약 한 줄을 남긴다. 파일을 쓸 수 없어도 추천과 분류는 계속되고, 최근 기록은 메모리에서 조회할 수 있다.

추천 프롬프트는 해당 지역에서 지난 7일간 성공한 추천을 최근 5일치까지 참고한다. 서버는 시작할 때 모든 지역을 준비하고, 이후 30분마다 서울 시각이 평일 07:00~13:59인지 확인해 준비를 반복한다. `/health`의 `ai.served`는 실제 HTTP 요청에 성공적으로 보낸 추천만 집계한다.

### 변경 파일

- `server/ai-log.js`, `server/classifier.js`에 호출 측정, CLI 오류 분류, 메모리 조회 및 월별 저장을 구현했다.
- `server/pick-jobs.js`, `server/recommender.js`, `server/app.js`에 추천 이력과 호출 기록, 토큰 인증 조회, 응답 집계와 사전 준비를 연결했다.
- `server/index.js`, `server/config.example.json`, `.gitignore`, `docs/SETUP.md`에 기동 설정, 기록 위치와 운영 방법을 반영했다.
- `tests/server-ai-log.test.js`, `tests/server-ai-app.test.js`에 테스트 40개를 추가했다. 기존 `tests/server-app.test.js`에서는 지시한 두 단언의 기대값에만 `ai`를 추가했다. 작업 결과를 이 지시서와 `docs/agents/worklog.md`에 기록했다.

### 셀프리뷰

| 실행한 명령 | 결과 |
|---|---|
| `npm test` | 234개 통과, 실패·건너뜀 0개. 파일 복구와 월 경계, 서울 자정을 넘긴 호출, 실패 단계, 예외를 던지는 출력기, 끝나지 않은 파일 쓰기, 인증·필터·시간대를 검증했다. |
| `git diff --exit-code -- index.html js css` | 종료 코드 0, 출력 없음. |
| `git diff --check` | 종료 코드 0, 출력 없음. |
| `git status --short` | 구현·테스트·작업 문서와 착수 전부터 있던 변경이 표시됐다. 새 코드 파일은 `server/ai-log.js`와 테스트 두 파일이다. |
| `rg --files --hidden --no-ignore server/data` | 기존 `server/data/category-tags.json` 한 파일만 있었다. |
| `node server/index.js --config /var/folders/z4/hwm9vlnd6yz22bcjvk_tl5980000gn/T/lunch034-qb68jgut/config.json` | 포트 58382에서 기동했다. 두 CLI 기능을 끄고 임시 폴더에 태그와 로그를 뒀다. `GET /health`는 200과 호출 0건, `GET /logs`는 404였다. 임시 로그 폴더 생성을 확인하고 프로세스를 종료했다. 같은 기동 명령으로 짧은 토큰·숫자 토큰·빈 저장 경로·숫자 경로가 모두 거부되는 것도 확인했다. |

### 구현 판단과 운영 확인

- 코드포인트 길이 제한에는 마지막 말줄임표 한 글자도 포함했다. 깨진 추천 JSON의 파싱 오류는 Node가 응답 원문 일부를 오류 문장에 넣을 수 있어, 공개 상태에는 고정 문구를 쓰고 상세 내용은 호출 기록에서 확인하도록 했다.
- 운영 Docker 재배포와 실제 CLI 호출은 사용자 확인 단계다. 배포 후 `/health`의 `ai`, 인증된 `/logs`, 컨테이너의 `[ai]` 출력이 첫 호출을 기록하는지 확인한다. 추천 조합의 변화는 이전 영업일 기록이 쌓인 뒤 비교할 수 있다.

## 수정 지시 1/2 (PM)
- 검수 결과: reviewer는 Must 없음, supervisor는 적대검증 PASS·DoD 7/7 충족. PM이 임시 설정에 실제 CLI를 붙여 기동해 기록 파일·`[ai]` 출력·`/health`의 `ai`·`/logs`(401/200)·재시작 복원·이력 주입을 확인했다. 아래 한 건만 고친다. 범위는 `server/ai-log.js`와 그 테스트뿐이다.
- 구현 판단 두 가지는 그대로 받아들이고 설계서에 반영했다(고칠 것 없음): 추천 JSON 해석 실패 때 `/health`의 고정 문구(설계서 6.1), 실행 자체가 실패했을 때 `cli.exitCode`에 오류 코드 문자열(설계서 3.3).

| 번호 | 위치 | 기대 동작 |
|---|---|---|
| R-1 | `server/ai-log.js`의 `finishCall` 앞부분(`call.ok`와 `clip(...)`을 부르는 줄들) | 이 줄들이 `try` 밖에 있어서 `output`·`error`·`prompt`가 문자열이 아니면 예외가 밖으로 나간다(`output=5`로 재현: `text is not iterable`). `finishCall`은 `pick-jobs.js`와 `app.js`의 `finally`에서 불리므로 이 예외는 `void enqueue(...)`의 처리되지 않은 rejection이 되고 Node 22에서는 프로세스가 죽는다. **`finishCall` 본문 전체가 어떤 입력에도 예외를 밖으로 내지 않게 한다.** `clip`은 문자열이 아닌 값을 받으면 `null`을 돌려주게 한다(`null`·`undefined`는 지금처럼 `null`). 실제 `runClaudeDetailed`는 문자열만 주므로 지금은 터지지 않지만, 설계서 3.6("기록·출력 전체를 `try`로 감싼다")을 채운다. |

- 테스트: `finishCall`에 `output`이 숫자·객체인 호출을 넣어도 예외가 나지 않고, 그 `pick` 작업의 결과(`job.result`·`errors`)가 바뀌지 않는다. 가짜 `classify`가 `{ text: 5 }`처럼 문자열이 아닌 `text`를 돌려줄 때 처리되지 않은 rejection 없이 실패(`parse` 또는 `cli`)로 끝나는지도 본다.
- DoD: `npm test` 전체 통과, `git diff --exit-code -- index.html js css`, `git diff --check`. 실행한 명령과 결과를 아래 "수정 보고 1/2 (Codex)"에 적는다.

## 수정 보고 1/2 (Codex)

R-1을 반영했다. `server/ai-log.js`의 `clip`은 문자열이 아닌 값을 `null`로 반환한다. `finishCall`은 호출 상태를 읽고 텍스트를 정리하는 단계부터 예외를 처리한다.

회귀 테스트 두 개를 추가했다. `tests/server-ai-log.test.js`에서는 숫자·객체·빈 값이 기록될 때 텍스트 필드만 `null`이 되고 성공 결과는 보존되는지 확인했다. `tests/server-ai-app.test.js`에서는 가짜 CLI가 숫자나 객체를 반환할 때 추천 작업의 프라미스가 정상 종료하고, 호출 기록과 지역 상태에 파싱 실패 사유가 남으며 규칙 추천이 유지되는지 확인했다.

| 실행한 명령 | 결과 |
|---|---|
| `npm test` | 236개 통과, 실패·건너뜀 0개. |
| `git diff --exit-code -- index.html js css` | 종료 코드 0, 출력 없음. |
| `git diff --check` | 종료 코드 0, 출력 없음. |
