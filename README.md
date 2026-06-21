# Saxophone Fingering Correction

웹캠으로 양손 운지를 인식하고, 선택한 색소폰 기보음의 표준 운지와 비교해 한국어로 교정 피드백을 제공하는 정적 웹앱입니다.

## 실행

```bash
npx serve .
```

브라우저에서 안내되는 `localhost` 주소를 열고 카메라 권한을 허용합니다.

## 기능

- MediaPipe Tasks Vision HandLandmarker 기반 양손 추적
- MVP 7요소 판정: 옥타브 키, 왼손 검지/중지/약지, 오른손 검지/중지/약지
- 4단계 캘리브레이션과 localStorage 저장
- 알토, 테너, 소프라노 실음 표기 전환
- 원본 색소폰 운지표 좌표를 재사용한 SVG 운지 도식
- 관절 각도와 시계열 안정도를 활용한 노랑 자세 경고
- 1.5초 정답 유지 판정과 다음 음 진행
- 옥타브 키 자동 감지 및 수동 토글 폴백
- localStorage 기반 연습 리포트

## 데이터 출처

운지 데이터는 프로젝트 상위 폴더의 `01 Source/generate-alto-sax-fingering-chart.mjs`에서 추출했습니다.

재생성:

```bash
node tools/build-fingering-data.mjs
```

## 한계

MVP는 에어 모드 연습 자세를 기준으로 합니다. 실제 색소폰을 잡은 연주 자세에서는 키와 손가락이 카메라에서 가려질 수 있어 정확도가 떨어집니다. 새끼손가락, 팜 키, 사이드 키로만 갈리는 음들은 현재 자동 채점 범위에서 제외됩니다.
