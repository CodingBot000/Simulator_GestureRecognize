# Gesture Lab

제스처를 그려 보고 어떤 허용 범위에서 승인·거부되는지 로컬에서 비교하는 웹 시뮬레이터입니다. 인식 라이브러리와 브라우저 UI, 평가 CLI를 함께 제공합니다.

## 실행

Node 24.5.0을 사용합니다. `.nvmrc`와 `package-lock.json`이 재현 설치 기준입니다.

```sh
npm ci
npm run dev
```

Chrome에서 [로컬 실험실](http://localhost:5173/)을 엽니다. 개발 서버의 포트는 5173입니다. 예를 들어 Android 실기기에서 테스트할 때만 `npm run dev -- --host 0.0.0.0`으로 시작하고 같은 로컬 네트워크에서 컴퓨터의 LAN IP와 포트 5173에 접속합니다. 입력에는 보안 컨텍스트 전용 API가 없어도 작동하는 대체 경로가 있습니다.

5173을 다른 프로젝트에서 사용 중이면 `npm run dev -- --port 5176`으로 별도 실행할 수 있습니다.

- **따라 그리기 / 자유 인식**에서 캔버스에 그립니다. 프리셋을 바꾼 뒤 **원본 재평가**를 누르거나 **A/B 고정 비교**로 동일 입력을 비교합니다. 화면의 유사도는 매칭 점수입니다. 정답이 있는 표본의 비율은 평가 메뉴에서 확인합니다.
- **다중 획**에서 X의 두 선을 그린 다음 **획 판정**을 누르거나 자동 확정을 기다립니다. 자유 인식과 자유 전투에서는 **여러 획 입력**을 켜서 X를 그릴 수 있습니다.
- **데이터 수집**에서 그리기 전에 정답과 분할을 지정합니다. 저장한 원본은 실험 기록에서 재생하거나 전체 JSON으로 백업합니다. 프로파일 JSON 가져오기도 실험 기록에서 합니다.
- **평가**에서 라벨이 있는 표본을 비교하고 동일 데이터로 임계값을 스윕합니다. 바로 시험하려면 실험 기록에서 `fixtures/regression/hand-designed.json`을 가져온 후 평가의 분할을 **합성 회귀**로 선택하세요.
- **미니 전투**에서 시드와 기호를 설정하고 라운드를 시작합니다. 라운드에 적용되는 프로파일과 템플릿은 시작 시 고정됩니다. 종료 후 동일 시드의 라운드를 비교할 수 있습니다.

입력과 설정은 스스로 내보낼 때까지 현재 브라우저에 저장됩니다. 저장소 초기화는 확인 후 진행되며 복원에는 미리 내보낸 파일이 필요합니다. 외부 계정과 서버 없이 로컬에서 실행됩니다.

## 검증 명령

```sh
npm run check                   # TypeScript, ESLint, Vitest, 프로덕션 빌드
npx playwright install chromium
npm run test:e2e                # Chromium, 모바일 DPR 2, 설치된 Google Chrome
npm run fixtures:generate
npm run benchmark -- --dataset fixtures/regression/hand-designed.json --profile balanced --mode target
npm run benchmark -- --dataset fixtures/regression/synthetic.json --profile balanced
npm run preview
```

`npm run typecheck`, `npm run lint`, `npm run test`, `npm run build`를 각각 실행할 수도 있습니다. E2E는 독립 테스트 서버 포트 4175를 사용합니다. 충돌 시 `GESTURE_E2E_PORT=4176`으로 바꿀 수 있습니다. macOS 기본 경로에 Google Chrome이 있으면 E2E에 자동 포함됩니다. 다른 플랫폼에서는 설치 후 `GESTURE_CHROME=1 npm run test:e2e`로 추가합니다.

평가 CLI에는 `--split`, `--origin`, `--pointer`, `--csv` 옵션도 있습니다. `--include-derived`를 추가하면 합성 표본의 상관된 변형까지 민감도 분석에 포함합니다. Chrome 지연 실측은 Vite를 실행한 상태에서 `npx tsx scripts/measure-browser.ts`를 사용합니다.

## 다른 게임에서 사용

`npm run build`는 웹 번들 `dist/` 및 독립 엔진 `packages/gesture-engine/dist/`를 만듭니다. 엔진은 Node와 브라우저에서 사용 가능한 ESM과 TypeScript 선언 파일을 제공합니다. 워크스페이스 밖에서는 엔진 패키지를 `npm pack --workspace @gesture-lab/engine`으로 묶어 후속 프로젝트에 설치할 수 있습니다.

```ts
import { GestureEngine, presets, type GestureInput } from '@gesture-lab/engine';

const engine = new GestureEngine();
const input: GestureInput = {
  captureId: 'demo-1',
  pointerType: 'mouse',
  strokes: [[{ x: 20, y: 100, t: 0 }, { x: 140, y: 102, t: 120 }]],
};
const result = engine.recognize(input, { ...presets.balanced, targetId: 'line_h' });
// 게임에서는 성공한 captureId를 소비한 뒤 주문을 매핑한다.
if (result.status === 'accepted' && result.acceptedId === 'line_h') {
  console.log('가로 참격', result.captureId);
}
```

`rank`의 원점수와 구조 통과 순위를 직접 쓰거나 `decide`로 같은 순위에 판정 정책을 바꿔 적용할 수 있습니다.

[구현 구조](docs/ARCHITECTURE.md) · [사용자 실험 절차](docs/USER_TEST_GUIDE.md) · [검증 보고서](docs/EVALUATION_REPORT.md) · [진행 기록](docs/PROGRESS.md) · [결정 기록](docs/DECISIONS.md)
