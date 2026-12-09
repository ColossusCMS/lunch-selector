# 036 카드 공개 축하 연출을 양쪽 축포로 교체 (프론트)

## 지시 (PM)
- 설계서: 없음. 이 지시서가 명세다. 사용자 합의 완료(2026-12-09).
- 기준 구현(동작·모양의 정답): `docs/design/2026-12-09/celebration-effects-demo.html`의 **"B. 양쪽 축포"**. 사용자가 이 샘플을 직접 보고 B를 골랐다. 샘플의 `volley`, `UPDATE.paper`, `DRAW.paper`, `tick`이 옮겨 올 대상이다. 샘플의 A(폭죽)·C(카드 불꽃)·등급색·배경 어둡게는 **채택하지 않았다.**
- 회차: 최초. 명세게이트 PASS(2026-12-09, Must 없음, Should 5건 반영).
- 작업 시작 시점의 저장소: `main` = `a6765ca`. 작업트리에는 이미 PM이 한 변경이 있다 — `index.html`·`css/style.css`의 BETA 배지 제거와 그에 따른 `npm run bump` 결과(`index.html`과 `js/` 여러 파일의 `?v=80cda71138b9`). 이 변경은 그대로 두고 그 위에서 작업한다. 이번 작업과 무관한 미추적 파일(`docs/design/2026-11-27/store-ledger-requirements.md`, `docs/research/`)과 `.DS_Store` 변경은 건드리지 않는다. 기존 테스트는 240개다.

### 배경
지금은 룰렛 결과가 공개되면 등급과 상관없이 화면 위에서 꽃가루 120개가 떨어진다(`js/animation.js`의 `burstConfetti`, `js/app.js`의 `if (!calm) burstConfetti();`). 사용자가 두 가지를 요청했다.
1. 위에서 떨어지는 꽃가루 대신 **터지는 느낌**의 연출로 바꾼다 → 아래 두 모서리에서 종이 조각을 쏘아 올리는 "양쪽 축포"로 합의했다.
2. 모든 등급에 똑같이 나오지 않게 한다 → **1순위 카드의 등급이 에메랄드 이상일 때만** 나오고, 등급이 높을수록 세게 나온다.

### 목표
카드 공개 직후의 축하 연출을 캔버스 기반 양쪽 축포로 바꾸고, 1순위 카드 등급에 따라 세기를 나눈다.

| 1순위 카드 등급 (`els.rank1.dataset.tier`) | 연출 |
|---|---|
| `none`(별점 기능 꺼짐), `unknown`(미확인), `stone`(원석), 그 밖의 모르는 값 | 없음 |
| `emerald` | 한 번 쏜다: 한쪽에 50개 |
| `ruby` | 두 번 쏜다: 0ms에 한쪽 85개, 420ms에 한쪽 43개 |
| `diamond` | 세 번 쏜다: 0ms에 한쪽 120개, 420ms에 한쪽 60개, 900ms에 한쪽 84개 |

"한쪽에 n개"는 왼쪽·오른쪽 모서리에서 각각 n개라는 뜻이다(화면에는 2n개).

### 하지 말 것
- 전체 화면 공개 연출(`js/reveal.js`, `js/reveal-plan.js`, 연출 창의 입자·소리)은 바꾸지 않는다. 이번 대상은 창이 닫히고 카드가 뒤집힌 **뒤**에 본 화면에서 나오는 효과 하나뿐이다.
- 축포에 소리를 넣지 않는다. `js/sound.js`는 건드리지 않는다.
- 색을 등급색으로 바꾸지 않는다. 지금의 알록달록한 6색(`CONFETTI_COLORS`)을 그대로 쓴다.
- 배경을 어둡게 덮는 막, 폭죽(로켓), 카드 테두리 불꽃은 넣지 않는다.
- 외부 라이브러리·빌드 도구를 넣지 않는다(이 프로젝트는 런타임 의존성 0, 빌드 없음이 핵심 제약이다).
- `js/dialogs.js`의 문구("베타 기능이라 의견이 큰 도움이 돼요")는 건드리지 않는다. 사용자가 문구를 아직 정하지 않았다.
- `js/config.js`의 `APP_VERSION`과 README의 버전·테스트 배지는 건드리지 않는다(PM이 릴리스 때 한다).
- 샘플 파일(`docs/design/2026-12-09/celebration-effects-demo.html`)은 고치지 않는다.
- 실제 구글 폼·시트로 전송하는 동작을 실행하지 않는다. 커밋하지 않는다.

### 만들 것·고칠 것

#### 1. `js/celebrate-plan.js` (새 파일, DOM 없는 순수 모듈)
등급과 화면 폭을 받아 "언제 몇 개를 쏠지"만 돌려준다. `js/reveal-plan.js`와 같은 성격의 모듈이다.

- `export const CELEBRATE = Object.freeze({ narrowWidth: 600, narrowScale: 0.6, maxPieces: 600 });`
- `export function celebrationPlan(tierId, width)`
  - `tierId`가 `emerald`·`ruby`·`diamond`가 아니면 `null`을 돌려준다. **`Object.hasOwn`으로 검사한다**(`'constructor'`, `'toString'` 같은 문자열이 일반 객체 조회를 통과하면 안 된다. `revealPlan`이 같은 이유로 그렇게 한다). `undefined`, `null`, 숫자도 `null`이다.
  - 그 밖에는 `{ narrow, volleys }`를 돌려준다.
    - `narrow`: `Number.isFinite(width) && width < CELEBRATE.narrowWidth`. 폭이 숫자가 아니면 `false`다.
    - `volleys`: `{ at, perSide }`의 배열. `at`은 시작부터의 지연(ms), `perSide`는 한쪽 모서리에서 쏘는 조각 수다. 넓은 화면 값은 위 표와 같다.
    - 좁은 화면(`narrow`)이면 각 `perSide`에 `narrowScale`을 곱하고 `Math.round`한다. 결과: 에메랄드 `[30]`, 루비 `[51, 26]`, 다이아 `[72, 36, 50]`. `at`은 그대로다.
  - 돌려주는 객체는 호출마다 새로 만든다(호출한 쪽이 고쳐도 다음 호출에 영향이 없어야 한다).
- 조각 수 상한은 런타임 검사가 아니라 **표 자체와 테스트로 보장한다**: 어떤 등급·폭에서도 `volleys`의 `perSide × 2` 합계가 `CELEBRATE.maxPieces` 이하다(가장 큰 다이아 넓은 화면이 528).

#### 2. `js/animation.js`
- `burstConfetti`를 **지우고** `export function celebrate(plan)`으로 바꾼다. 색 상수 `CONFETTI_COLORS`는 값을 바꾸지 않는다(이름은 그대로 두어도 되고 바꿔도 된다).
- 파일 첫 줄 주석의 "폭죽"을 "축포"로 고친다.
- `celebrate(plan)`의 동작
  - `plan`이 `null`·`undefined`이거나, `reducedMotion()`이 참이거나, 캔버스 2D 컨텍스트를 얻지 못하면 아무것도 하지 않고 돌아온다. (호출하는 쪽도 `calm`이면 부르지 않지만 여기서도 막는다.) **이때 진행 중이던 축포는 건드리지 않는다** — 다이아 직후에 원석이 나와 `null`로 불려도 날아가던 조각은 끝까지 간다. 앞의 것을 치우는 것은 새 계획을 실제로 재생할 때뿐이다. 컨텍스트를 얻지 못한 경우에는 캔버스를 DOM에 붙이지 않는다.
  - 화면 전체를 덮는 `<canvas class="celebrate-layer" aria-hidden="true">` **한 장**을 `document.body`에 붙여 그린다. 크기는 `W = window.innerWidth`, `H = window.innerHeight`, 해상도 배율은 `dpr = Math.min(devicePixelRatio || 1, 2)`. `canvas.width = Math.round(W * dpr)`, `canvas.height = Math.round(H * dpr)`로 넣고 `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)`을 건다(샘플의 `resize`). `width`·`height`를 다시 넣으면 변환이 초기화되므로 크기를 맞출 때마다 `setTransform`도 다시 한다.
  - `plan.volleys`의 각 항목을 `at` ms 뒤에 쏜다(`at`이 0인 것은 바로). 아직 안 쏜 발사의 수를 세어 두고, 타이머 콜백에서 그 수를 줄이고 조각을 넣은 뒤 **루프가 꺼져 있으면 다시 켠다**(샘플의 `later` → `ensureFrame`). 발사와 발사 사이에 조각이 0개가 되어도 대기 중인 발사가 있으면 정리하지 않는다.
  - **끝나면 스스로 정리한다**: 남은 조각이 0이고 아직 안 쏜 발사가 없으면 `requestAnimationFrame` 루프를 멈추고 캔버스를 DOM에서 뗀다. 평소에는 캔버스도 루프도 없어야 한다.
  - **다시 불리면 앞의 것을 치우고 새로 시작한다**: 진행 중이던 타이머를 취소하고 조각을 비운 뒤 새 계획을 재생한다. 캔버스가 두 장 이상 생기면 안 되고, `requestAnimationFrame` 루프와 `resize` 리스너도 각각 하나만 있어야 한다(다시 불릴 때 겹쳐 붙지 않게 한다).
  - 재생 중 창 크기가 바뀌면 캔버스 크기를 다시 맞춘다. 재생이 끝나면 그 `resize` 리스너도 뗀다.
- 조각 하나의 물리와 그리기는 샘플과 **같은 값**을 쓴다(사용자가 본 모양이 이 값이다). `W`·`H`는 창의 폭·높이(px), `side`는 왼쪽 −1·오른쪽 +1, 각도·회전은 라디안, 속도는 px/초다.
  - 출발: `x = side < 0 ? -8 : W + 8`, `y = H * 0.98`
  - 발사각 `angle` = 48°~82° 사이 무작위(수평 기준), 속력 `speed` = `H ×` (1.0~2.1 사이 무작위)
  - `vx = -side × cos(angle) × speed × (plan.narrow ? 0.55 : 0.9)` (화면 안쪽으로), `vy = -sin(angle) × speed` (위로)
  - 크기 `w` 6~10, `h` 9~15. 회전 `rot` 0~2π, 회전 속도 `vr` −9~9. 뒤집힘 위상 `wob` 0~2π, 그 속도 `vwob` 4~9.
  - 색: 6색 중 무작위. 수명 `life` 3.2~4.6초.
  - 프레임마다(`dt`는 초, `dt = Math.max(0, Math.min(0.033, (now - last) / 1000))` — 탭이 숨었다 돌아왔을 때 조각이 튀지 않게 위를 자르고, 첫 프레임에서 음수가 나오지 않게 아래도 막는다. 루프를 시작할 때 `last = performance.now()`):
    순서는 샘플의 `UPDATE.paper`와 같다 — 수명을 먼저 줄이고, 없앨지 검사한 뒤, 움직인다.
    - `life -= dt`
    - `life <= 0`이거나 `y > H + 30`이면 그 조각을 없애고 아래를 건너뛴다.
    - `k = 0.965 ** (dt * 60)`
    - `vx = vx * k + sin(wob) * 18 * dt`
    - `vy = vy * k + 430 * dt`
    - `x += vx * dt`, `y += vy * dt`, `rot += vr * dt`, `wob += vwob * dt`
  - 그리기: 프레임마다 캔버스 전체를 지운 뒤, 조각마다 불투명도 `min(1, life / 0.5)`로 `translate(x, y)` → `rotate(rot)` → `scale(1, cos(wob))` → `fillRect(-w/2, -h/2, w, h)`.
- 화면과 무관한 계산(계획)은 1번 모듈에 있고, 이 함수는 DOM·캔버스만 다룬다.

#### 3. `js/app.js`
- `burstConfetti` import를 `celebrate`로 바꾸고, `celebrationPlan`을 `./celebrate-plan.js`에서 import한다(다른 로컬 import처럼 `?v=` 형식을 따른다. 값은 `npm run bump`가 맞춘다).
- `if (!calm) burstConfetti();` 한 줄을 `if (!calm) celebrate(celebrationPlan(els.rank1.dataset.tier, window.innerWidth));`로 바꾼다.
- 그 앞뒤의 순서와 대기(`await wait(320)`, 지도 표시, 다시보기 상태 저장)는 바꾸지 않는다. 연출이 없는 등급에서도 이 대기는 그대로 둔다.
- "↻ 연출 다시보기"에서는 지금도 꽃가루가 나오지 않는다. 축포도 넣지 않는다.

#### 4. `css/style.css`
- `.confetti-layer`, `.confetti`, `@keyframes fall`을 지운다(다른 곳에서 쓰지 않는다. 지우기 전에 `grep`으로 다시 확인한다).
- 같은 자리에 `.celebrate-layer { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 10; }`을 넣는다. `pointer-events: none`은 연출 중에도 버튼·지도를 누를 수 있게 하는 값이라 빠지면 안 된다. `z-index`는 지금 꽃가루와 같은 10이다.

#### 5. 문서
- `README.md`에서 이 효과를 "폭죽"이라고 부르는 네 곳(구조 그림의 `가챠 카드 · 폭죽`, 구현 메모의 "폭죽은 결과 영역이 아니라 페이지 전체에 뿌리고…", 폴더 설명의 `css/style.css`·`js/animation.js` 줄)을 "축포"로 고친다. 구현 메모 줄에는 "1순위 카드가 에메랄드 이상일 때만 나오고 등급이 높을수록 세다"는 내용을 한 문장으로 더한다. 폴더 설명에 `celebrate-plan.js` 줄을 `reveal-plan.js` 줄과 같은 형식으로 더한다.
- README의 버전·테스트 배지와 다른 절은 건드리지 않는다.

### 완료 조건 (DoD)
- 위 1~5가 구현되어 있다.
- 새 테스트 `tests/celebrate-plan.test.js`(Node 내장 `node:test`, DOM 없음):
  - `none`·`unknown`·`stone`·`undefined`·`null`·`'constructor'`·`'toString'`·숫자는 `null`.
  - 넓은 화면(예: 1280)에서 에메랄드·루비·다이아의 `volleys`가 위 표와 같고 `narrow`가 `false`.
  - 좁은 화면(예: 390)에서 `perSide`가 `[30]`, `[51, 26]`, `[72, 36, 50]`이고 `at`은 넓은 화면과 같으며 `narrow`가 `true`. 경계: 폭 599는 좁음, 600은 넓음. 폭이 `NaN`·`undefined`면 넓은 화면으로 본다.
  - 세기가 등급 순서를 따른다: 같은 폭에서 총 조각 수가 에메랄드 < 루비 < 다이아.
  - 모든 등급·두 폭에서 총 조각 수(`perSide × 2`의 합)가 `CELEBRATE.maxPieces` 이하.
  - 돌려받은 계획을 고쳐도 다음 호출 결과가 바뀌지 않는다.
- **기존 240개 테스트는 고치지 않고 통과한다.** 고쳐야 하는 곳이 있으면 멈추고 이유를 보고에 적는다.
- 셀프리뷰에서 순서대로 실행하고 결과를 보고에 적는다.
  1. `npm run bump` — JS·CSS 내용이 바뀌었으므로 필수다. 안 하면 `tests/version.test.js`가 실패한다. 새 파일 `js/celebrate-plan.js`의 import에도 같은 `?v=`가 붙었는지 확인한다.
  2. `npm test`
  3. `grep -rnE "burstConfetti|confetti-layer|\.confetti([^-_A-Za-z]|$)|keyframes fall|animation: *fall|class(Name)? *= *'confetti'" js css index.html` — 결과가 없어야 한다(색 상수 `CONFETTI_COLORS`는 걸리지 않는다).
  4. `git diff --check`
  5. `git status --short`
- 이 파일 아래에 "완료 보고 (Codex)"를 쓰고 `docs/agents/worklog.md`에 한 줄을 더한다. 보고에는 변경 파일 목록, 위 명령과 결과, 명세와 달라진 점·판단한 점(없으면 "없음"), 미해결·확인 필요를 적는다.

### 주의
- **화면에서 어떻게 보이는지는 사용자가 확인한다.** 브라우저로 띄워 보지 못했으면 "됐다"고 쓰지 말고, 확인하지 못했다고 보고에 적는다. 포트는 5173 고정이다(`npx serve -l 5173 .`). 띄워 보더라도 별점·피드백 전송은 누르지 않는다.
- `celebrate`는 `async` 흐름 밖에서 혼자 도는 효과다. 새 룰렛이 시작돼도(`state.round`가 바뀌어도) 날아가던 조각을 일부러 지우지 않는다(지금 꽃가루도 그렇다). 다음 `celebrate` 호출 때만 앞의 것을 치운다.
- 축포가 시작되고 0.32초 뒤에 카카오맵이 뜬다. 캔버스 그리기는 메인 스레드에서 돌기 때문에 프레임마다 하는 일을 가볍게 유지한다 — 프레임 안에서 DOM을 읽거나 쓰지 않는다(창 크기는 시작할 때와 `resize` 때만 읽는다), 프레임마다 새 배열을 만들지 않는다.
- 조각 배열을 돌면서 지울 때는 뒤에서 앞으로 돈다(샘플의 `tick`이 그렇게 한다).
- 사용자가 넣는 문자열은 이 기능에 쓰이지 않는다. `innerHTML`을 쓸 일이 없다.
- 문서 문구는 기존 README의 문체를 따른다.

## 완료 보고 (Codex)

카드 공개 직후 화면 아래 양쪽 모서리에서 축포를 쏜다. 1순위 카드가 에메랄드면 1회, 루비면 2회, 다이아면 3회 발사한다. 폭 600px 미만에서는 발사 시점을 유지하면서 조각 수를 60%로 줄인다.

### 변경 파일

- `js/celebrate-plan.js`에 등급·화면 폭에 따른 발사 계획을 추가했다. `tests/celebrate-plan.test.js`에서 등급별 수량과 시점, 폭 경계, 총량 상한, 반환값의 독립성을 검증한다.
- `js/animation.js`에 샘플 B의 종이 조각 운동과 캔버스 그리기를 옮겼다. 새 축포가 시작되면 앞선 발사를 취소하고, 마지막 조각이 사라지면 캔버스와 리사이즈 리스너를 제거한다. `js/app.js`는 1순위 카드 공개 직후 이 연출을 호출한다.
- `css/style.css`와 `README.md`에 새 축포를 반영했다. `npm run bump`로 `index.html`과 `js/{animation,app,config,data,dialogs,notice-markup,reveal,select}.js`의 참조 버전을 맞췄다. 이 지시서와 `docs/agents/worklog.md`에 결과를 기록했다.

### 셀프리뷰

1. `npm run bump`는 참조 파일 9개를 갱신했다. 새 모듈 import도 `./celebrate-plan.js?v=3ad525e3a02f`로 확인했다.
2. `npm test`는 기존 240개와 신규 5개, 총 245개가 통과했다. 실패·건너뜀은 0개다.
3. `grep -rnE "burstConfetti|confetti-layer|\.confetti([^-_A-Za-z]|$)|keyframes fall|animation: *fall|class(Name)? *= *'confetti'" js css index.html`은 일치 항목 없이 종료 코드 1을 반환했다.
4. `git diff --check`는 출력 없이 통과했다.
5. `git status --short`에서 이번 소스·문서·참조 버전 변경과 착수 전 작업트리 항목을 확인했다.
6. Node에서 캔버스·타이머·프레임을 대체해 다이아 발사 직후와 420ms·900ms의 누적 조각 수가 240·360·528개임을 확인했다. 빈 계획·모션 감소·컨텍스트 부재 시 기존 캔버스 보존, 재호출 시 교체, 리사이즈, 발사 사이의 루프 중지·재시작, 종료 후 캔버스·리스너·예약 작업이 모두 0개인 것도 확인했다.

### 명세와 달라진 점·판단한 점

없음.

### 확인 필요

실제 브라우저에서 보이는 축포의 높이와 밀도, 지도 표시와 겹치는 순간의 부드러움은 사용자 확인이 남아 있다.
