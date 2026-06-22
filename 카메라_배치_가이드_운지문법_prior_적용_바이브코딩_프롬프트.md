# 색소폰 운지 코치 고도화 바이브코딩 프롬프트

이 문서는 기존 `sax-fingering-coach` 웹앱에 아직 약하게만 반영된 두 기술을 실제 기능으로 적용하기 위한 구현 프롬프트다.

- 카메라 배치 가이드: 실시간 품질 점수, 구체적 자세/거리 안내, 판정 게이트
- 운지 문법 prior: 유효 운지 사전 기반 표시용 MAP 스냅, 모호 운지 안내, 정직한 채점 보장

이미 구현된 항목은 재작성하지 말고 확장한다.

- MediaPipe HandLandmarker 연결: `src/handTracking.js`
- landmark 기반 press/lift 분류: `src/fingerState.js`
- 5프레임 majority 스무딩 및 짧은 occlusion hold: `src/fingerState.js`
- 표준 운지 데이터와 detectable 7요소 벡터: `src/fingeringData.js`
- press/lift 교정 메시지: `src/compare.js`

---

## 그대로 붙여 넣을 최종 프롬프트

당신은 기존 정적 웹앱 `sax-fingering-coach`를 개선하는 시니어 프론트엔드/컴퓨터비전 엔지니어다.  
목표는 현재 부분 적용 상태인 **카메라 배치 가이드**와 **운지 문법 prior**를 실제 사용자 기능으로 구현하는 것이다.

반드시 기존 구조를 읽고, 기존 구현을 보존하면서 필요한 파일만 작게 추가/수정하라.

### 0. 현재 프로젝트 구조

작업 루트는 다음 구조를 가진다.

```text
sax-fingering-coach/
  index.html
  styles.css
  README.md
  src/
    main.js
    ui.js
    handTracking.js
    fingerState.js
    compare.js
    fingeringData.js
    diagram.js
    calibration.js
    practiceStats.js
  tools/
    build-fingering-data.mjs
```

현재 앱의 핵심 흐름은 다음과 같다.

```text
camera video
  -> MediaPipe HandLandmarker
  -> normalizeHands()
  -> extractFingerFeatures()
  -> FingerStateEstimator.update()
  -> compareFingering()
  -> UI/diagram/canvas feedback
```

기존 구현을 새로 갈아엎지 말고 이 흐름 사이에 다음 두 레이어를 끼워 넣어라.

```text
camera video
  -> MediaPipe HandLandmarker
  -> normalizeHands()
  -> extractFingerFeatures()
  -> cameraGuide.update(hands, featureFrame)          // 신규
  -> FingerStateEstimator.update() + probabilities   // 소폭 확장
  -> fingeringGrammar.analyze(currentState, note)     // 신규
  -> compareFingering(..., { cameraGuide, grammar })  // 확장
  -> UI/diagram/canvas feedback
```

---

## 1. 비협상 원칙

### 1.1 개인정보와 실행 환경

- 100% 클라이언트 사이드로 유지한다.
- 카메라 영상, landmark, 연습 데이터는 외부 서버로 전송하지 않는다.
- 백엔드, DB, 로그인 기능을 추가하지 않는다.
- 기존 CDN MediaPipe 의존성 외에 무거운 새 라이브러리를 추가하지 않는다.
- 새 모듈은 순수 JavaScript ES module로 작성한다.

### 1.2 판정 정직성

가장 중요하다.

- 운지 문법 prior는 **표시, 안내, 노이즈 해소 힌트**로만 사용한다.
- 실제 채점은 prior로 보정한 값이 아니라 **관측 기반 currentState**로 한다.
- prior가 선택한 유효 운지가 현재 선택한 목표 음과 같다고 해서 정답 처리하면 안 된다.
- 학생이 실제로 틀린 운지를 했을 때는 반드시 `press/lift` 오류가 드러나야 한다.
- 카메라 품질이 낮으면 정답/오답을 추측하지 말고 "손을 더 잘 보이게 해주세요"류의 안내를 우선한다.

### 1.3 기존 데이터 소스

- 운지 데이터는 `src/fingeringData.js`의 `NOTES`, `DETECTABLE`, `MVP_NOTES`, `getDetectableObject()`를 사용한다.
- `fingeringData.js`는 생성 파일이므로 수동 편집하지 않는다.
- 데이터 생성 로직을 바꿔야 할 경우 `tools/build-fingering-data.mjs`만 수정하고 재생성하라.
- 이번 작업에서는 가능하면 `fingeringData.js`를 직접 수정하지 말고 런타임에서 grammar index를 구성하라.

---

## 2. 구현 접근안

### 권장안 A: 관측 채점 + prior 표시 전용

이 방식을 기본으로 구현하라.

- `currentState`의 0/1 상태와 확률을 그대로 채점에 사용한다.
- grammar prior는 "현재 손모양은 E4에 가까워요" 같은 보조 안내만 한다.
- prior는 diagram의 정답 색상을 바꾸지 않는다.
- prior는 pass 판정에 참여하지 않는다.

장점:

- 학생의 실제 오답을 숨기지 않는다.
- 기존 press/lift 피드백과 충돌하지 않는다.
- 교육용 앱에 적합하다.

### 선택안 B: 표시 레이어만 스냅

필요하면 추가한다.

- canvas overlay나 보조 패널에만 snapped pattern을 표시한다.
- 예: "관측 패턴: 1110100, 가장 가까운 유효 운지: F#4"
- 하지만 diagram의 `match/mismatch` 색상은 raw compare 결과를 유지한다.

### 비권장안 C: prior로 채점값 보정

구현하지 마라.

- MAP 결과를 currentState로 덮어쓰는 방식
- 목표 음 prior를 강하게 줘서 틀린 손모양도 정답으로 만드는 방식
- 스무딩/문법으로 실제 press/lift 오류를 지우는 방식

---

## 3. Phase 1 - 카메라 배치 가이드 순수 모듈 추가

새 파일을 만든다.

```text
src/cameraGuide.js
```

### 3.1 공개 API

다음 API를 구현한다.

```js
export class CameraGuideEstimator {
  constructor(options = {}) {}
  reset() {}
  update(hands, featureFrame, now = performance.now()) {}
}

export function computeCameraGuide(hands, featureFrame, previousFrame, options = {}) {}
export function handDisplayBox(hand) {}
export function qualityLabel(score) {}
```

`CameraGuideEstimator.update()`의 반환값은 반드시 다음 형태를 가진다.

```js
{
  score: 0,                 // 0~100 정수
  ok: false,                // score >= 70 && severe issue 없음
  hardBlock: true,          // 채점/통과를 막아야 하는 상태
  severity: "bad",          // "ok" | "warn" | "bad"
  primaryMessage: "양손을 모두 화면 안에 넣어주세요.",
  shortHint: "양손을 화면 안에",
  metrics: {
    handsVisible: 0,
    trackingConfidence: 0,
    unionCoverage: 0,
    minEdgeMargin: 0,
    centerOffset: 0,
    handSeparation: 0,
    leftRightPlacementOk: false,
    frontness: 0,
    motion: 0
  },
  checks: [
    { id: "hands", ok: false, level: "bad", label: "양손", message: "양손을 모두 화면 안에 넣어주세요." },
    { id: "distance", ok: true, level: "ok", label: "거리", message: "거리 좋음" }
  ],
  boxes: {
    left: null,
    right: null,
    union: null
  }
}
```

### 3.2 좌표 규칙

MediaPipe landmark 좌표는 원본 카메라 좌표다. 현재 canvas는 미러 표시를 위해 x좌표를 `1 - x`로 그린다.  
카메라 배치 가이드도 사용자가 보는 화면 기준으로 안내해야 하므로 display 좌표를 별도로 계산하라.

```js
function toDisplayPoint(point) {
  return { x: 1 - point.x, y: point.y, z: point.z ?? 0 };
}
```

모든 bbox, edge margin, safe-area 계산은 display 좌표 기준으로 한다.

### 3.3 계산할 지표

#### handsVisible

- `featureFrame.handsVisible` 또는 `hands.length`를 사용한다.
- 2보다 작으면 hardBlock이다.
- 메시지: `양손을 모두 화면 안에 넣어주세요.`

#### trackingConfidence

- 각 hand의 `score` 평균.
- 목표: `>= 0.65`
- `0.45` 미만이면 bad.
- 메시지:
  - warn: `손 윤곽이 조금 불안정해요. 밝은 곳에서 손끝을 또렷하게 보여주세요.`
  - bad: `손 인식이 불안정해요. 배경을 단순하게 하고 조명을 밝게 해주세요.`

#### handDisplayBox

각 손의 21개 landmark로 bbox를 만든다.

```js
{
  xMin, xMax, yMin, yMax,
  width, height,
  area,
  cx, cy
}
```

유효하지 않은 손은 `null`을 반환한다.

#### unionCoverage

두 손 bbox union의 면적 비율이다.

- 너무 멀다: `< 0.14`
- 적정: `0.18 ~ 0.46`
- 너무 가깝다: `> 0.58`

메시지:

- 너무 멀 때: `손이 너무 작게 보여요. 카메라에 조금 더 가까이 와주세요.`
- 너무 가까울 때: `손이 화면을 너무 꽉 채워요. 카메라에서 조금 멀어져 주세요.`

#### minEdgeMargin

모든 landmark의 화면 경계 최소 여백이다.

```js
min(x, y, 1 - x, 1 - y)
```

- 목표: `>= 0.06`
- bad: `< 0.025`

메시지:

- `손끝이 화면 가장자리에 가까워요. 양손을 중앙으로 조금 모아주세요.`

#### centerOffset

union bbox 중심이 화면 중앙에서 얼마나 벗어났는지 계산한다.

```js
centerOffset = Math.hypot(union.cx - 0.5, union.cy - 0.52)
```

- 목표: `< 0.18`
- bad: `> 0.32`

메시지:

- `양손을 화면 중앙으로 옮겨주세요.`

#### handSeparation

두 손 중심의 x 거리다.

- 목표: `0.18 ~ 0.55`
- 너무 붙음: `< 0.12`
- 너무 벌어짐: `> 0.68`

메시지:

- 너무 붙음: `양손이 너무 붙어 보여요. 왼손과 오른손 사이를 조금 벌려주세요.`
- 너무 벌어짐: `양손이 너무 멀리 떨어져요. 화면 안쪽으로 모아주세요.`

#### leftRightPlacementOk

display 좌표 기준으로 왼손과 오른손의 상대 위치를 검사한다.

- `Left` hand와 `Right` hand가 모두 있을 때만 계산한다.
- 왼손과 오른손의 x 중심이 거의 같으면 warn.
- 앱의 기존 에어 모드 설명은 "왼손은 화면 왼쪽, 오른손은 화면 오른쪽"을 권장한다.
- 단, MediaPipe handedness와 미러 표시가 환경마다 혼란을 줄 수 있으므로 이것은 hardBlock으로 쓰지 말고 warn만 사용한다.

메시지:

- `왼손과 오른손이 겹쳐 보여요. 손 사이를 조금 벌려주세요.`

#### frontness

손바닥/손등 평면이 카메라를 향하는지 추정한다.

각 손에 대해 landmark 0(wrist), 5(index MCP), 17(pinky MCP)를 사용한다.

```js
v1 = lm[5] - lm[0]
v2 = lm[17] - lm[0]
normal = cross(v1, v2)
frontness = abs(normal.z) / length(normal)
```

- 목표: `>= 0.42`
- bad: `< 0.20`

메시지:

- `손가락 끝과 관절이 더 잘 보이도록 손바닥을 카메라 쪽으로 조금 돌려주세요.`

주의:

- MediaPipe z는 완전한 실제 깊이가 아니므로 frontness는 보조 지표다.
- frontness만으로 hardBlock하지 말고 score와 warn에 반영한다.

#### motion

이전 프레임과 현재 프레임의 display landmark 평균 이동량이다.

- 같은 handedness 손끼리 비교한다.
- 각 landmark의 `hypot(dx, dy)` 평균.
- 목표: `< 0.018`
- warn: `>= 0.025`
- bad: `>= 0.050`

메시지:

- `손이 많이 흔들려요. 1초만 자세를 고정해 주세요.`

### 3.4 점수 산식

100점 만점으로 계산한다.

```text
양손 감지                25점
거리/크기 unionCoverage  18점
화면 경계 여백           18점
중앙 정렬                12점
손 사이 분리             10점
손 평면 frontness        10점
흔들림 motion             5점
추적 confidence           2점
```

각 항목은 0~1로 정규화 후 가중치를 곱한다.

`hardBlock` 규칙:

- handsVisible < 2
- unionCoverage < 0.08
- unionCoverage > 0.70
- minEdgeMargin < 0.015
- trackingConfidence < 0.35
- score < 55

`ok` 규칙:

- score >= 70
- hardBlock false
- handsVisible === 2

---

## 4. Phase 2 - 카메라 가이드 UI 추가

수정 파일:

```text
index.html
styles.css
src/ui.js
src/handTracking.js 또는 src/cameraGuide.js
src/main.js
```

### 4.1 HTML 추가

`camera-footer` 아래 또는 안쪽에 다음 UI를 추가한다.

```html
<div id="camera-guide-panel" class="camera-guide-panel" aria-live="polite">
  <div class="camera-guide-head">
    <span id="camera-guide-score" class="camera-guide-score">가이드 0</span>
    <span id="camera-guide-message" class="camera-guide-message">양손을 화면 안에 넣어주세요.</span>
  </div>
  <div class="camera-guide-track">
    <div id="camera-guide-bar" class="camera-guide-bar"></div>
  </div>
  <div id="camera-guide-checks" class="camera-guide-checks"></div>
</div>
```

`camera-guide-checks`에는 최대 4개만 표시한다.

- 양손
- 거리
- 중앙
- 흔들림

너무 많은 설명 텍스트로 화면을 덮지 마라.

### 4.2 CSS

앱의 기존 카드/패널 톤을 유지한다.

필수 상태:

```css
.camera-guide-panel[data-severity="ok"]
.camera-guide-panel[data-severity="warn"]
.camera-guide-panel[data-severity="bad"]
.camera-guide-bar
.camera-guide-check
.camera-guide-check[data-ok="true"]
```

색상 의미:

- ok: 초록
- warn: 노랑/주황
- bad: 빨강

모바일에서 카메라 패널이 좁아져도 텍스트가 버튼/패널 밖으로 넘치지 않도록 한다.

### 4.3 UI 클래스 확장

`src/ui.js`의 `SaxCoachUI`에 다음을 추가한다.

생성자에서 DOM 참조:

```js
this.cameraGuidePanel = document.getElementById("camera-guide-panel");
this.cameraGuideScore = document.getElementById("camera-guide-score");
this.cameraGuideMessage = document.getElementById("camera-guide-message");
this.cameraGuideBar = document.getElementById("camera-guide-bar");
this.cameraGuideChecks = document.getElementById("camera-guide-checks");
```

메서드 추가:

```js
updateCameraGuide(guide) {
  // score, severity, message, bar width, checks 렌더
}
```

표시 규칙:

- `score`: `가이드 82`
- `primaryMessage`: 한 줄 핵심 지시
- bar width: `${score}%`
- checks: `checks.slice(0, 4)`

### 4.4 Canvas overlay

현재 `drawHandLandmarks(ctx, hands, width, height, comparison)`가 landmark를 그린다.  
여기에 가이드 overlay를 추가할 수 있도록 시그니처를 확장한다.

```js
drawHandLandmarks(ctx, hands, width, height, comparison = null, cameraGuide = null)
```

그릴 것:

- safe area 사각형: 화면 6% margin 안쪽
- 각 손 bbox: ok/warn/bad 색상
- union bbox: 얇은 점선
- hardBlock이면 화면 상단에 짧은 hint pill

주의:

- landmark 자체를 가리지 말라.
- overlay 텍스트는 1개만 표시하라.
- 모바일에서 글자가 넘치면 텍스트 대신 점수 pill만 표시하라.

---

## 5. Phase 3 - 카메라 품질로 판정 게이트 적용

수정 파일:

```text
src/main.js
src/compare.js
```

### 5.1 main.js 상태 추가

```js
import { CameraGuideEstimator } from "./cameraGuide.js";

const cameraGuideEstimator = new CameraGuideEstimator();
let currentCameraGuide = null;
```

`frameLoop()`에서 hand detect 후 feature extraction 근처에 추가한다.

권장 순서:

```js
currentHands = detectHands(...);
currentFeatures = extractFingerFeatures(currentHands);
currentCameraGuide = cameraGuideEstimator.update(currentHands, currentFeatures);
updateCalibration(currentFeatures);
currentState = estimator.update(...);
```

렌더 호출:

```js
ui.updateCameraGuide(currentCameraGuide);
drawHandLandmarks(ctx, currentHands, canvas.width, canvas.height, currentComparison, currentCameraGuide);
```

### 5.2 compareFingering 확장

기존 함수 시그니처를 깨지 말고 options를 뒤에 추가한다.

```js
export function compareFingering(target, current, note, calibrationReady, options = {}) {
  const { cameraGuide = null, grammar = null } = options;
}
```

카메라 hardBlock 처리:

- calibration 미완료 메시지가 먼저다.
- 손이 2개 미만 메시지도 유지하되, cameraGuide 메시지가 더 구체적이면 그것을 사용한다.
- `cameraGuide.hardBlock === true`면:
  - `allCorrect: false`
  - `readyToHold: false`
  - `pending: true`
  - `message: cameraGuide.primaryMessage`
  - `details: []`

soft warn 처리:

- `cameraGuide.ok === false`이고 hardBlock이 아니면 기존 press/lift 피드백 뒤에 짧게 붙인다.
- 예: `왼손 중지를 누르세요. 손끝이 화면 가장자리에 가까워요.`
- 단, 메시지가 너무 길어지면 camera guide 메시지는 `assistive-note`에 보내도 된다.

### 5.3 통과 조건

`CorrectHoldTimer.update()`에 넘기는 조건은 다음이어야 한다.

```js
currentComparison.readyToHold &&
(currentState?.confidence || 0) > 0.35 &&
currentCameraGuide?.ok
```

즉 카메라 배치가 나쁘면 정답 유지 타이머가 차면 안 된다.

---

## 6. Phase 4 - 운지 문법 prior 순수 모듈 추가

새 파일을 만든다.

```text
src/fingeringGrammar.js
```

### 6.1 공개 API

```js
import { DETECTABLE, MVP_NOTES, NOTES, getNote } from "./fingeringData.js";

export function patternKeyFromObject(obj) {}
export function patternKeyFromArray(bits) {}
export function buildFingeringGrammar(notes = NOTES, options = {}) {}
export function probabilitiesFromState(currentState) {}
export function mapSnap(probabilities, grammar, options = {}) {}
export function analyzeFingeringGrammar(currentState, selectedNote, grammar, options = {}) {}
```

### 6.2 grammar index

`buildFingeringGrammar()`는 다음 구조를 반환한다.

```js
{
  patterns: [
    {
      key: "1110100",
      bits: { OCT: 0, L1: 1, ... },
      noteIds: ["F#4", "F#5"],
      mvpNoteIds: ["F#4", "F#5"],
      formulas: ["LH 123 | RH 2"],
      prior: 1
    }
  ],
  byKey: Map,
  byNoteId: Map,
  detectableIds: DETECTABLE
}
```

규칙:

- 같은 7비트 detectable 패턴을 가진 음은 하나의 pattern으로 묶는다.
- `note.ambiguousWith`가 이미 있더라도 직접 key로 다시 묶어 일관성을 보장한다.
- MVP 노트는 표시 우선순위를 높이되, 채점에는 사용하지 않는다.
- prior 기본값은 uniform이다.
- 선택한 목표 음에 prior 가중치를 주지 마라.

### 6.3 확률 입력 만들기

현재 `FingerStateEstimator`는 0/1 상태와 quality만 반환한다.  
prior 계산에는 0~1 확률이 필요하므로 `fingerState.js`를 소폭 확장한다.

`classifyFeature()` 반환값에 `probability`를 추가한다.

```js
function classifyFeature(value, calibrationItem, previousState) {
  ...
  const signed = calibrationItem.downIsHigher
    ? (value - calibrationItem.threshold) / range
    : (calibrationItem.threshold - value) / range;

  const probability = clamp(0.5 + signed * 0.75, 0.02, 0.98);

  return { state, certainty, nearThreshold, probability };
}
```

manual octave일 때:

```js
probability = manualOctave ? 0.98 : 0.02
```

unknown일 때:

```js
probability = 0.5
```

`FingerStateEstimator.update()` 반환값에 추가한다.

```js
probabilities: {
  OCT: 0.02,
  L1: 0.93,
  ...
}
```

선택 개선:

- `probHistory`를 추가해 확률도 최근 5프레임 평균 또는 EMA로 부드럽게 만든다.
- 단, 기존 `states` majority smoothing은 유지한다.

### 6.4 probabilitiesFromState()

`currentState.probabilities`가 있으면 그대로 사용한다.

없으면 fallback:

```js
if state === 1 -> 0.85
if state === 0 -> 0.15
else -> 0.5
```

quality warning이 있으면 확률을 0.5 쪽으로 당긴다.

```js
p = 0.5 + (p - 0.5) * 0.65
```

### 6.5 mapSnap()

MAP 스냅을 구현한다.

입력:

```js
probabilities = { OCT: 0.1, L1: 0.9, ... }
grammar = buildFingeringGrammar()
options = { minConfidenceGap: 0.18 }
```

각 pattern에 대해 로그우도를 계산한다.

```js
ll = Math.log(pattern.prior || 1)
for each id in DETECTABLE:
  bit = pattern.bits[id]
  p = clamp(probabilities[id], 0.02, 0.98)
  ll += bit ? Math.log(p) : Math.log(1 - p)
```

결과:

```js
{
  top: {
    key,
    bits,
    noteIds,
    score,
    posterior,
    distance
  },
  second: null,
  confidenceGap: 0,
  snapped: false,
  candidates: []
}
```

`snapped`는 다음 조건에서만 true:

- top posterior >= 0.45
- confidenceGap >= 0.18
- 관측 상태 unknown이 3개 미만

`distance`는 현재 hard 0/1 state와 pattern bit의 Hamming distance다.  
단, state unknown은 distance에 포함하지 않는다.

### 6.6 analyzeFingeringGrammar()

선택된 note와 현재 관측 상태를 함께 분석한다.

반환값:

```js
{
  selectedNoteId: "D4",
  observedKey: "0111111",
  targetKey: "0111110",
  nearest: mapSnapResult.top,
  snapped: false,
  confidenceGap: 0.12,
  sameAsTarget: false,
  ambiguousWithTarget: ["D5"],
  message: "",
  displayOnly: true
}
```

메시지 규칙:

- snapped && nearest가 선택 음과 다름:
  - `현재 손모양은 E4에 더 가까워요. 선택한 D4와 비교해서 교정합니다.`
- selected note가 ambiguousWith를 가짐:
  - `이 손모양은 현재 7요소 모드에서 D5와 같게 보일 수 있어요.`
- confidenceGap이 작음:
  - `운지 패턴이 애매해요. 손끝을 더 또렷하게 보여주세요.`

중요:

- `sameAsTarget`은 표시용이다.
- 이 값으로 `readyToHold`를 true로 만들지 마라.

---

## 7. Phase 5 - prior를 main/compare/UI에 연결

수정 파일:

```text
src/main.js
src/compare.js
src/ui.js
index.html
styles.css
```

### 7.1 main.js

초기화:

```js
import { buildFingeringGrammar, analyzeFingeringGrammar } from "./fingeringGrammar.js";

const fingeringGrammar = buildFingeringGrammar();
let currentGrammarAnalysis = null;
```

`updatePracticeState()`에서:

```js
const note = getNote(ui.noteId);
currentGrammarAnalysis = analyzeFingeringGrammar(currentState, note, fingeringGrammar);
currentComparison = compareFingering(target, currentState, note, Boolean(calibration), {
  cameraGuide: currentCameraGuide,
  grammar: currentGrammarAnalysis,
});
```

UI 업데이트:

```js
ui.updateGrammarHint(currentGrammarAnalysis);
```

### 7.2 compare.js

기존 `compareFingering()`의 채점 로직은 raw current를 사용한다.

추가할 것:

- hardBlock이면 camera guide 메시지 우선
- 기존 hardErrors가 있으면 press/lift 메시지를 유지
- grammar 메시지는 suffix 또는 별도 `grammarHint` 필드로 반환

반환값에 필드를 추가한다.

```js
{
  ...
  grammarHint: grammar?.message || "",
  cameraGuideHint: cameraGuide?.ok ? "" : cameraGuide?.primaryMessage || ""
}
```

`message`에 grammar를 무조건 붙이지 말고 UI에서 별도 보조 문구로 보여주는 것을 권장한다.

### 7.3 UI

`index.html`의 feedback panel 또는 debug panel에 추가한다.

```html
<p id="grammar-hint" class="grammar-hint"></p>
```

`SaxCoachUI`에 추가:

```js
this.grammarHint = document.getElementById("grammar-hint");

updateGrammarHint(grammar) {
  if (!this.grammarHint) return;
  this.grammarHint.textContent = grammar?.message || "";
  this.grammarHint.hidden = !grammar?.message;
}
```

표시 원칙:

- grammar hint는 보조 문구다.
- 정답/오답 색상보다 눈에 덜 띄게 한다.
- 학생이 해야 할 행동은 press/lift 메시지가 우선이다.

---

## 8. Phase 6 - 테스트와 검증 도구

테스트 프레임워크를 새로 도입하지 말고 Node로 실행 가능한 가벼운 검증 스크립트를 만든다.

새 파일:

```text
tools/verify-guide-grammar.mjs
```

검증 항목:

### 8.1 grammar 검증

- `buildFingeringGrammar()`가 최소 10개 이상의 pattern을 만든다.
- `D4`, `E4`, `F#4`의 target key가 서로 기대대로 다르다.
- 동일 detectable pattern을 가진 음들은 같은 pattern에 묶인다.
- 선택 음이 D4인데 관측 확률이 E4에 가까우면:
  - `nearest.noteIds`에 E4가 포함된다.
  - `sameAsTarget`은 false다.
  - pass 판정은 이 스크립트에서 직접 만들지 않지만, analyze가 target을 덮어쓰지 않는지 확인한다.

### 8.2 camera guide 검증

가짜 landmark를 생성해 다음을 확인한다.

- hands 0개 -> hardBlock true
- hands 1개 -> hardBlock true
- 양손이 화면 중앙에 적정 크기로 있음 -> ok true
- 손이 너무 작음 -> distance check bad/warn
- landmark가 화면 가장자리 근처 -> edge check bad/warn

스크립트 마지막:

```js
console.log("Guide and grammar verification passed.");
```

실행 명령:

```bash
node tools/verify-guide-grammar.mjs
```

---

## 9. Phase 7 - 수동 브라우저 검증

로컬 실행:

```bash
npx serve .
```

브라우저에서 확인:

1. 카메라 권한 허용 전
   - 카메라 상태가 준비/오류로 적절히 표시된다.
   - guide panel이 깨지지 않는다.

2. 손이 없는 상태
   - `양손을 모두 화면 안에 넣어주세요.`
   - 정답 유지 타이머가 차지 않는다.

3. 한 손만 보이는 상태
   - hardBlock이다.
   - pass 불가.

4. 양손이 너무 멀리 있는 상태
   - "조금 더 가까이" 안내가 나온다.
   - score가 낮다.

5. 양손이 화면 중앙/적정 거리
   - score 70 이상
   - guide severity ok

6. 선택 음 D4, 실제 손모양 E4
   - 앱은 D4 기준 press/lift 교정을 해야 한다.
   - grammar hint는 "E4에 가까움"을 말할 수 있다.
   - 절대 정답 처리하면 안 된다.

7. 선택 음 F#4
   - 크로스핑거링 `LH123 | RH2`가 목표로 유지된다.
   - R1/R3를 잘못 누르면 press/lift 오류가 나온다.

8. 카메라 guide bad 상태에서 손모양이 맞아도
   - 정답 유지 타이머가 차지 않는다.
   - pass 불가.

---

## 10. 완료 기준

다음이 모두 만족되어야 완료다.

### 기능 기준

- 실시간 카메라 품질 점수 0~100이 표시된다.
- 양손, 거리, 중앙, 화면 가장자리, 손 평면, 흔들림 중 최소 4개 이상의 구체 안내가 동작한다.
- 카메라 품질이 나쁘면 정답 유지 판정이 막힌다.
- 운지 grammar prior가 현재 손모양에 가까운 유효 운지를 계산한다.
- grammar prior는 UI 힌트로만 표시된다.
- raw press/lift 채점은 기존처럼 현재 선택 음 기준으로 동작한다.
- prior가 학생의 실제 오답을 정답으로 바꾸지 않는다.

### 코드 기준

- `src/cameraGuide.js`가 순수 계산 모듈로 분리되어 있다.
- `src/fingeringGrammar.js`가 순수 계산 모듈로 분리되어 있다.
- `src/fingerState.js`는 기존 상태 반환을 유지하면서 `probabilities`만 추가한다.
- `src/compare.js`는 기존 호출과 호환되며 options 인자를 추가한다.
- `src/ui.js`는 guide panel과 grammar hint 렌더만 담당한다.
- `src/main.js`는 새 estimator와 grammar analysis를 기존 frame loop에 연결한다.

### UX 기준

- 사용자가 무엇을 고쳐야 하는지 한 문장으로 알 수 있다.
- press/lift 교정 메시지가 guide/prior 메시지에 묻히지 않는다.
- 모바일에서도 guide panel 텍스트가 넘치지 않는다.
- guide overlay가 손 landmark를 가리지 않는다.

### 검증 기준

- `node tools/verify-guide-grammar.mjs`가 통과한다.
- 브라우저 수동 검증 8개 시나리오가 통과한다.
- README에 새 기능과 한계를 짧게 추가한다.

---

## 11. 구현 시 주의할 위험

### 위험 1: prior가 채점을 오염시킴

증상:

- 사용자가 목표 음과 다른 유효 운지를 해도 정답 처리된다.

방지:

- `currentState`를 prior 결과로 덮어쓰지 않는다.
- `compareFingering()`의 `diffFingers()` 입력은 항상 raw current다.
- `grammar.sameAsTarget`으로 `readyToHold`를 true로 만들지 않는다.

### 위험 2: 카메라 guide가 너무 엄격함

증상:

- 사용자가 손을 잘 보여도 계속 pass가 막힌다.

방지:

- hardBlock 조건은 명확한 실패 상태에만 둔다.
- frontness, left/right placement는 warn으로 시작한다.
- score threshold는 70으로 시작하고, 수동 테스트 후 너무 엄격하면 65까지 낮출 수 있다.

### 위험 3: 미러 좌표 혼동

증상:

- "왼쪽으로 옮기세요"가 실제 화면과 반대로 나온다.

방지:

- guide bbox와 overlay는 반드시 display coordinate `x = 1 - x`로 계산한다.
- handedness는 논리 판정에만 사용한다.
- 방향 메시지는 가능하면 "중앙으로", "화면 안쪽으로"처럼 덜 모호하게 쓴다.

### 위험 4: 메시지가 너무 많음

증상:

- 피드백 영역이 장황해져 학생이 뭘 해야 할지 모른다.

방지:

- 메인 피드백은 press/lift 또는 camera hardBlock 1문장만.
- grammar는 보조 문구 1문장만.
- guide checks는 최대 4개만.

---

## 12. 작업 순서 체크리스트

아래 순서대로 구현하라.

1. 현재 파일을 읽고 기존 flow를 확인한다.
2. `src/cameraGuide.js`를 추가한다.
3. `tools/verify-guide-grammar.mjs`에 camera guide fake landmark 테스트를 먼저 작성한다.
4. `index.html`, `styles.css`, `src/ui.js`에 guide panel을 추가한다.
5. `src/main.js`에서 `CameraGuideEstimator`를 연결한다.
6. `drawHandLandmarks()`에 cameraGuide overlay 인자를 추가한다.
7. `compareFingering()`에 cameraGuide hardBlock/options를 추가한다.
8. `CorrectHoldTimer.update()` 호출 조건에 `currentCameraGuide?.ok`를 추가한다.
9. `src/fingerState.js`에 `probabilities` 반환을 추가한다.
10. `src/fingeringGrammar.js`를 추가한다.
11. `tools/verify-guide-grammar.mjs`에 grammar 테스트를 추가한다.
12. `src/main.js`에서 grammar analysis를 연결한다.
13. `src/ui.js`, `index.html`, `styles.css`에 grammar hint를 추가한다.
14. `compareFingering()`이 grammar를 채점에 쓰지 않는지 재확인한다.
15. README에 새 기능과 한계를 추가한다.
16. `node tools/verify-guide-grammar.mjs`를 실행한다.
17. `npx serve .`로 브라우저 수동 검증을 수행한다.

---

## 13. 최종 보고 형식

작업 완료 후 다음 형식으로 보고하라.

```text
완료했습니다.

변경:
- 카메라 배치 가이드: 점수/체크/오버레이/판정 게이트 추가
- 운지 문법 prior: 유효 운지 MAP 분석과 보조 힌트 추가
- prior는 표시용으로만 사용하고, 채점은 raw press/lift 관측값으로 유지

검증:
- node tools/verify-guide-grammar.mjs 통과
- 브라우저 수동 확인: 양손 없음/한 손/너무 멂/정상 배치/오답 운지 prior 힌트/guide bad pass 차단 확인

주의:
- 실제 색소폰 파지에서는 가림 때문에 정확도가 낮고, 에어 모드 기준입니다.
```
