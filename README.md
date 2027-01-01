# 🫧 KOMI & MOMO BUBBLE SHOOTER

코미와 모모 버블을 아래 대포로 쏘아 올려 **같은 색 3개 이상을 붙여 터뜨리는** 클래식 버블 슈터(퍼즐 보블 방식).
`Vite + TypeScript + HTML5 Canvas + Web Audio` 로 만든 **0원 정적 웹게임**이며, 외부 CDN·서버·유료 API 없이 GitHub Pages에서 그대로 실행됩니다.

- 플레이: <https://ajak-75.github.io/komi-momo-bubble-merge/>
- 만든 곳: Ajak Studio

> **로컬 실험 브랜치 `exp/canvas-no-html`** (푸시·배포 안 함)
> 화면의 HUD·버튼·메뉴·패널을 HTML DOM에서 전부 `<canvas>` 안(`src/ui.ts`)으로 옮기고, 캔버스 버튼 스프링/모션 블러 궤적/화면 흔들림/비네트/피치 변화 효과음과 2026-12-19 캐릭터 스프라이트(왕실 커플·골프 모모·왕관 대왕 코미 등), 스테이지 난이도 곡선(1~3 안전 워밍업 → 4~20 `dropEvery` 11→5 타이머 + HUD 카운트다운 배지)과 캐릭터 해금 사다리를 얹은 실험본입니다.

> **로컬 실험 브랜치 `exp/bubble-luxe-gold`** (푸시·배포 안 함) — **Midnight Purple + Champagne Gold** 럭셔리 UI
> 배경·HUD·버튼·메뉴·캐릭터 도감을 미드나잇 퍼플 벨벳과 샴페인 골드 유리(글라스모피즘) 스타일로 전면 개편(`src/luxe.ts` 팔레트 공유). `PLAY`·`CONTINUE`·`NEXT STAGE`·`RESUME`은 새틴 샴페인 골드 버튼, 보조 버튼·아이콘 칩은 플럼 글래스 + 골드 헤어라인. 대포는 벨벳 거치대 + 브러시드 골드 플레이트·게이지 링으로 재단장하고, 위험선은 임박 시(≤2발)에만 로즈 코랄 `#FF7B8E` 점등필.
> 플레이 피드백 반영: **폭탄·무지개 버블/버튼/상점 아이콘은 캐릭터가 아닌 클래식 드로잉**(어두운 철구 폭탄 + 골드 파이프 스파크 / 유리 광택 프리즘 레인보우 오브, `src/specialArt.ts`)으로 되돌렸고, 골프 모모·왕실 커플은 `캐릭터 도감` 해금 사다리에만 남습니다.
> OG 커버(1200×630)도 같은 팔레트의 실제 게임 스프라이트 메달리온 커버 `assets/og-cover-luxe.jpg`로 교체(`scripts/build_og_luxe.py`).

## v6 — 조준선 점선·벽 튕김 표시 겹침 수정

착지 예고 점선 원 안으로 조준 점선이 뚫고 들어가고, 벽 바로 옆 착지 칸에서는 벽 튕김 `(` `)` 표시가 원 테두리에 박히던 문제를 고쳤습니다. 물리·탄도(`src/core/aim.ts`·`game.ts`)는 그대로 두고 `src/render.ts` `drawAim()` 그림만 정리했습니다.

- 착지 예고 원(또는 꽉 찬 판에서 닿는 버블) 중심에서 `BUBBLE_RADIUS + 4` 안에 드는 조준 점은 그리지 않습니다.
- 벽 튕김 셰브런은 착지 예고 원 중심에서 `BUBBLE_RADIUS + 18` 안이면 그리지 않습니다(멀리 튕기는 뱅크샷 셰브런은 그대로).
- 폭탄 예고의 주황 점선 폭발 링 안쪽에도 조준 점이 겹치지 않습니다(`blastRadius + 8`).
- `public/sw.js` `bubble-shooter-v5`.

## v5 — 첫 화면 0.5초 직관 개편 + HUD 코인 잘림 수정

첫 화면에서 "무엇을 하는 게임인지"를 0.5초에 보이도록 **설명을 걷어내고 한 줄 행동 + 그림 하나 + 시작 버튼 하나**만 남겼습니다.

- 타이틀: `KO ⌄` 언어 선택(왼쪽) · 사운드 아이콘 버튼(오른쪽) / `KOMI & MOMO` · 금색 `버블 슈터` · `BUBBLE SHOOTER` · 한 줄 약속 `겨냥해서 쏘고 3개 터뜨려요!` (EN: `Aim, shoot, pop three!`).
- 그림 하나: 천장의 실제 버블 6개(어두운 이웃 3 + 빛나는 민트 3) · **실제 게임 대포**(`src/cannon.ts` 로 분리해 플레이 화면과 같은 거치대·배럴·머즐 칼라·반동판을 그대로 사용) · 대포에서 민트 3개로 이어지는 점선 조준선 · `3개 팡!` 골드 배지.
- 버튼 하나: 진행 중이면 `▶ 이어서 하기 (N탄)`(그 스테이지 시작), 새로 시작이면 `▶ 플레이`. 아래 줄에 `처음부터` 텍스트 링크(진행 중일 때만) + `도감 · 상점 ⌄` 필.
- `도감 · 상점` 을 누르면 캔버스 바텀 시트가 열립니다: 캐릭터 도감 10칸 · 최고/별/스탬프 · 폭탄/무지개 코인 상점 · 닫기 (기존 기능 손실 0). 시트가 열리면 홍보 링크는 숨습니다.
- 첫 화면에서 제거: 4줄 설명 박스 · 20칸 스테이지 길 · 최고/별/스탬프 3칸 · 캐릭터 도감 10칸 · 특수 버블 상점 2칸 · 점수/스테이지 상태 칩.
- **HUD 코인 잘림 수정**: 게임 중 상단 HUD 의 코인 칩이 `24,…` 로 잘리던 문제를 코인 숫자에 맞춰 칩 폭을 늘리고(최대 108), 별·줄 추가 배지를 오른쪽으로 흘려 배치해 해결. 5~6자리(`24,160`·`99,999`)는 19px 그대로, 더 긴 금액은 글자를 한두 단계 줄이거나 `1.2B` 로 줄여 절대 `…` 가 나오지 않습니다.
- `src/render.ts` 는 대포 거치대를 `src/cannon.ts` (`drawLaunchDock`)로 옮겨 공유하고, 타이틀에서는 플레이 필드 프레임(상단 음영·벽면 레일) 없이 부드러운 비네트만 그립니다. `public/sw.js` `bubble-shooter-v4`.

## v4 — 타이틀 하단 홍보 링크 (Ajak Studio ↗ · Ajak ↗)

`KOMI & MOMO MATCH` 와 같은 두 링크를 메뉴 푸터에 얹었습니다.

- 캔버스가 그리던 정적 문구(`버블 슈터 · Ajak Studio`)를 없애고, 그 자리에 **실제 `<a href>` 두 개**를 둡니다: `Ajak Studio ↗` → `https://ajakstudio.com/`, `Ajak ↗` → `https://komi.ajakstudio.com/` (`target="_blank" rel="noopener noreferrer"`, `<nav class="promo-row" aria-label="Ajak 링크">`).
- 메뉴(`menu`) 화면에서만 보이고, 플레이·일시정지·클리어·게임오버에서는 `app.ts` `syncPromo()` 가 즉시 `hidden` 으로 숨깁니다.
- `src/ui.ts`: 메뉴 레이아웃의 옛 `about` 띠를 HTML 링크 행 높이(44px 터치 + 여백 = 56 CSS px, `setCssScale` 로 월드 단위 환산)로 예약하고 `ui.promoAnchor` 로 중심을 알려 줍니다. `app.ts` 가 `renderer.toClient()` 로 화면 좌표를 잡습니다.
- `src/styles.css`: 미드나잇 퍼플/샴페인 골드 필(32px, `::after` 로 44px 터치, 320px 폰은 30px + `::after` 확장). `public/sw.js` `bubble-shooter-v3`.

## v3 — 한 판이 길어지고, 깬 이유와 보상이 보입니다

라이브를 해 본 대표님의 지적 네 가지를 그대로 고쳤습니다.

| 지적 | v3에서 |
| --- | --- |
| "라운드마다 시간이 너무 짧아서 10배는 되야 할 듯" | **천장 웨이브**: 판이 비면 천장이 한 줄씩 새 버블을 내려 줍니다. 한 판이 **35~80발, 2~4분** (자동 플레이어 기준 43~78발). |
| "어떻게 깼는지 이유도 모르겠다" | 미션 달성 순간 **보드를 2초 멈추고** `🎉 미션 달성! 리본 버블 55/55 완료` 배너 → 클리어 패널 **최상단 이유 박스**(`달성 조건: 리본 버블 55개 모두 없애기 ✓` · `남은 샷 보너스: +1,275`). |
| "보상도 없다" | 클리어마다 **골드 코인 100~300 + 폭탄 +1 (★★★·스탬프 5개마다 무지개 +1) + 스탬프 +1** 이 `localStorage`에 쌓이고, 발사대 옆 **💣 / 🌈 버튼**으로 직접 꺼내 씁니다. 메뉴 상점에서 코인으로도 삼니다. |
| "그냥 정신만 없다" | HUD를 **딱 두 줄**(스테이지·코인·아이템 / 미션 목표 게이지·점수)로 정리하고, 콤보 텍스트·팝 점수·화면 흔들림·파티클을 절제했습니다(파티클 상한 900→320, 팝 점수 표시는 5개 이상일 때만). |

## 게임 규칙

- **스테이지 1 → 20**까지 이어지는 한 줄의 길입니다. 끝(🏆)이 항상 화면에 보이고, 한 판을 깨면 20칸 길의 다음 칸이 열립니다.
- 천장에 매달린 육각 격자 보드에 스테이지마다 다른 모양으로 버블이 깔린 채 시작합니다. 같은 스테이지는 **언제 다시 해도 똑같은 보드**입니다(시드 고정).
- 아래 대포를 좌우로 조준해 쏘면, 천장이나 다른 버블에 닿아 **가장 가까운 빈 칸**에 착지합니다.
- 같은 색이 **3개 이상** 붙으면 팡 터지고 점수를 얻습니다. 이어서 터뜨리면 콤보 배수가 붙습니다(x4까지).
- 천장과 연결이 끊긴 버블은 우르르 떨어지며 **낙하 보너스**를 주고, 바닥에 **통통 튀며 한 번 더 보너스**를 줍니다.
- 버블이 **위험선**을 넘으면 게임 오버. **점수 커트라인도, 샷 제한도 없습니다** — 스테이지의 미션만 깨면 다음 판이 열립니다.

### 천장 웨이브 — 한 판을 길게 만드는 장치

보드를 6~8개 지우면 천장이 **한 줄을 새로 내려 줍니다**(`FEED_EVERY = 6`). 그 줄은 미리 정해진 색 순서(시드 고정)로 내려오고, 내려올 때 **3개가 미리 붙은 채로 오지 않습니다** — 새 판이지 공짜 팡이 아닙니다.

억지 패배가 나지 않도록 두 가지를 지킵니다.

1. **지운 만큼만** 내려옵니다. 아무것도 못 지운 판에는 새 줄이 오지 않습니다.
2. **위험선 위 3줄이 남아 있을 때만** 내려옵니다. 새 줄은 그중 한 줄을 먹으므로, 천장이 아무리 내려와도 **위험선 위 2줄은 플레이어 몫**으로 남습니다. (`src/core/game.ts` `maybeFeedWave`)
3. 보드를 통째로 잘라내도 판이 비어 끝나지 않고, 남은 웨이브가 있으면 천장이 다시 채웁니다.

한 판에 쏘는 공의 수(자동 플레이어, 가장 좁은 화면 기준): **1번 48발 → 20번 71발**, 20판 평균 약 65발.

## 미션은 세 가지

| 미션 | 내용 |
| --- | --- |
| ◎ 색 없애기 | 지정한 색 버블을 정해진 개수만큼 터뜨리기 (터지거나 떨어져도 카운트) |
| ● 버블 없애기 | 이번 판에서 버블 N개 없애기 |
| ★ 보물 구출 | 금빛 테두리의 보물 버블을 터뜨리거나 떨어뜨려 구출 (일부는 천장 웨이브가 들고 옵니다) |

## 보상·아이템·코인

| 요소 | 내용 |
| --- | --- |
| **골드 코인** | 클리어마다 100~300 (`100 + 50×별 + 스테이지 보너스`). HUD와 메뉴에 보유량 표시. |
| **폭탄·무지개 버블** | 클리어마다 폭탄 +1, ★★★ 또는 스탬프 5개마다 무지개 +1. HUD에 수량, 발사대 옆 **💣 / 🌈 버튼**(또는 `B` / `R` 키)으로 장전 후 발사. |
| **스탬프** | 클리어 1회 = 스탬프 1개. 메뉴에 누적 표시, 5개마다 무지개 버블 보너스. |
| **코인 상점** | 메뉴에서 🪙120 → 💣 1개, 🪙300 → 🌈 1개. |
| **별 보상** | ★1~3에 따라 다음 판 특수 게이지가 15% / 35% / 60% 차서 시작합니다. |
| **저장** | `kmb.save.v3` — 이전 `kmb.save.v2`는 별·스테이지를 그대로 이어받습니다. |

## 스테이지 20판

| # | 이름 | 미션 | 목표 | 웨이브 | par | # | 이름 | 미션 | 목표 | 웨이브 | par |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 첫 발사 | ● | 190 | 26 | 56 | 11 | 민트 초원 | ◎ 민트 | 34 | 38 | 86 |
| 2 | 솜사탕 언덕 | ● | 165 | 30 | 59 | 12 | 별빛 계단 | ● | 146 | 38 | 70 |
| 3 | 보물 지킴이 | ★ | 13 | 26 | 75 | 13 | 유리 정원 | ● | 153 | 38 | 77 |
| 4 | 무지개 다리 | ◎ 민트 | 48 | 30 | 88 | 14 | 노을 언덕 | ◎ 하늘 | 34 | 40 | 97 |
| 5 | 별똥별 | ● | 120 | 32 | 60 | 15 | 무지개 동굴 | ★ | 8 | 40 | 83 |
| 6 | 두근두근 | ★ | 8 | 32 | 78 | 16 | 달빛 성 | ● | 130 | 42 | 75 |
| 7 | 달콤한 벽 | ◎ 단청꽃 | 48 | 34 | 77 | 17 | 황금 미로 | ◎ 황금 | 30 | 42 | 109 |
| 8 | 말끔 정리 | ● | 143 | 34 | 60 | 18 | 얼음 호수 | ● | 159 | 42 | 75 |
| 9 | 구름 위 산책 | ● | 149 | 36 | 72 | 19 | 별의 탑 | ● | 124 | 44 | 74 |
| 10 | 반짝 보물섬 | ★ | 8 | 36 | 68 | 20 | 왕관의 방 | ★ | 9 | 44 | 75 |

색은 3색에서 시작해 스테이지가 올라갈수록 4·5·6색으로 늘고, 보드는 **8줄에서 10줄**로 깊어집니다.
`par`은 "평범하게 잘 치는 자동 플레이어"가 쓴 발수에 맞춰 잡았습니다(`tests/balance.test.ts`가 가장 좁은 화면과 세로로 긴 화면 두 가지에서 20판 전부 클리어되는지, 1~3스테이지는 24발 이하의 빠른 승리인지, 이후는 24~140발인지 검사합니다). `exp/canvas-no-html`에서는 1~3스테이지 5~6줄·목표 38~42·타이머 0, 4~20스테이지 `dropEvery` 11→5로 곡선을 다시 잡았습니다(아래 표는 `main` 기준).

## 클리어 연출

1. 마지막 팡 → **보드는 그 자리에서 2초 멈춤**(파티클만 살아 있음).
2. 화면 가운데에 `🎉 미션 달성! · 보물 4/4 완료` 배너.
3. 그다음 클리어 패널: **이유 박스**(달성 조건 / 남은 샷 보너스) → 제목 → ★ 쾅! 쾅! 쾅! → 점수·클리어 보너스·별 → **획득 보상**(코인·폭탄·무지개·스탬프) → 다음 판 게이지 → 다음 스테이지.

## 1·2차 재미 요소 (유지)

- **정밀 조준 가이드**: 실제 탄도와 똑같은 점선 경로, 좌우 벽 반사(최대 4회)와 반사 지점 표식, 착지할 빈 칸의 점선 고스트, 폭탄 반경 예고.
- **다음 버블 교체(Swap)**: 다음 버블 탭 · 발사대 버블 두 번 탭 · `S` 키.
- **충전 게이지**: 팝·콤보·낙하로 발사대 둘레 링이 차고, 가득 차면 폭탄 → 무지개 순서로 장전됩니다(아이템과 별개).
- **코미 & 모모 리액션**: 조준하면 눈을 깜빡이고, 큰 팡에 펄쩍 뛰며 하트를 뿜고, 스택이 위험선에 가까워지면 땀방울을 흘립니다.
- **20 스테이지 로드맵·그랜드 엔딩**: 메뉴와 HUD 아래 길, 20판을 모두 깨면 금빛 🏆 그랜드 클리어.

## 조작

- 모바일: 화면을 **터치·드래그**해 조준(점선 가이드 + 벽 반사 미리보기), **떼면 발사**. 다음 버블 탭 또는 발사대 버블 **두 번 탭**으로 교체. 발사대 옆 **💣 / 🌈** 버튼으로 아이템 장전.
- PC: 마우스 이동 → 클릭(가이드가 마우스를 따라옵니다), 또는 `←` `→` 이동 · `Space` 발사 · `S` 교체 · `B` 폭탄 · `R` 무지개 · `Esc` 일시정지.
- 390×844 세로 화면에서 스크롤 없이 한 판이 들어가며, 화면 크기에 맞춰 자동 리사이즈됩니다.

## 화면

- **메인**: 로고 · 20칸 로드맵 · BEST·★·스탬프 · 🪙 코인과 💣/🌈 상점 · PLAY · 이어하기 · 효과음/BGM 토글
- **게임**: **1줄** 스테이지 N/20 · 이름 · 🪙 코인 · 💣/🌈 보유 · 일시정지 / **2줄** 미션 목표·진행 게이지·점수
- **일시정지**: 계속하기 · 다시 하기 · 메인 · 사운드/언어 토글
- **클리어**: 이유 박스 · ★ 쾅! 연출 · 점수·보너스·별 · 획득 보상 · 다음 게이지 · 다음 스테이지 (20스테이지는 그랜드 엔딩)
- **게임오버**: 최종 점수·스테이지 · 최고 기록 배지 · 다시 하기
- **다국어**: 기기 언어 자동 감지(한국어/영어), 설정에서 전환
- **저장**: 최고 점수·도달 스테이지·스테이지별 별·코인·아이템·스탬프·설정을 `localStorage`에 저장

## 개발

```bash
npm install
npm run dev      # http://127.0.0.1:5173
npm run build    # tsc --noEmit + vite build → docs/
npm test         # 격자·조준·매칭·게임 규칙·웨이브·보상·20스테이지 표·밸런스 봇·저장·해금 자동 테스트 94건 (vitest)
npm run verify   # 타입체크 + 테스트 + 빌드 한 번에
```

빌드 결과는 `docs/` 에 생성되며, `main` 브랜치의 `/docs` 폴더를 GitHub Pages 소스로 쓰기 때문에
별도 워크플로우 없이 배포됩니다. (`vite.config.ts` 의 `base` 는 상대 경로)

샌드박스에서 테스트를 돌릴 때는 `NODE_OPTIONS="--require ./scripts/dns-patch.cjs"` 가 필요합니다
(컨테이너에 `/etc/hosts` 가 없어 vitest의 `localhost` 조회가 실패합니다).

## 구조

```
src/core/      DOM 없는 순수 시뮬레이션 (테스트 대상)
  types.ts     버블·색·특수종류·이벤트 타입
  hex.ts       육각 격자 기하 (열 수·중심 좌표·이웃 칸)
  aim.ts       조준 각도·벽 반사 경로 추적 (조준선 = 실제 탄도)
  match.ts     3개 이상 연결 찾기 · 천장과 끊긴 버블 찾기
  config.ts    버블 6색 정의·점수·충전·웨이브·상점 상수
  stages.ts    20스테이지 표(패턴·색·미션·웨이브·par·시드)와 보드·웨이브 생성기
  missions.ts  미션 종류/별 판정 (순수 함수)
  special.ts   폭탄 반경·무지개 색 선택·특수 버블 순서 (순수 함수)
  rewards.ts   클리어 보상(코인·아이템·스탬프) 계산 (순수 함수)
  game.ts      보드·대포·발사·착지·폭발·바운스·특수 버블·천장 웨이브·미션·게임오버
  storage.ts   localStorage 저장/복구 (별·코인·아이템·스탬프, v2 이어받기 포함)
  rng.ts       시드 고정 난수 (테스트·재현용)
src/render.ts  Canvas 렌더러 (버블·조준 점선·폭발 반경 예고·충전 링·특수 버블 아트·코미&모모 캐릭터 리액션·궤적/비네트)
src/ui.ts      Canvas UI 레이어 (HUD·버튼·메뉴·일시정지·클리어·해금 카드, 스프링/이징/히트 테스트)
src/audio.ts   Web Audio 합성 효과음 + BGM (별 스탬프음·바닥 튐·웨이브·그랜드 팡파레 포함)
src/i18n.ts    EN / KO 문자열 + 미션 문장 조립
src/app.ts     화면 전환·입력(캔버스 히트 테스트)·아이템/상점·클리어 2초 연출·저장·이벤트 연결
tests/         vitest 자동 테스트 94건 (밸런스 봇·해금 포함)
scripts/       에셋 파이프라인(build_bubbles.py) · 샌드박스 검증 캡처(verify_v3.py) · DNS 패치
```

## 에셋

`work/ajak-studio/komi-pop/chars/stage-*.webp`(공식 유리 버블 컷)에서 6색을 골라
`scripts/build_bubbles.py` 로 320px WebP를 다시 뽑습니다. 테두리에 색 링을 덧그리지 않아
어두운 보드에서도 유리 가장자리가 깨끗합니다. 폭탄·무지개·보물 표식과 코미&모모의 표정(눈 감김·땀)은
이미지 없이 Canvas로 그립니다(추가 용량 0).

## English

**KOMI & MOMO BUBBLE SHOOTER** is a classic bubble shooter on a twenty-stage road — and one round is now
minutes, not seconds. Aim the cannon at the bottom, fire into the hex board, and pop three or more of the
same colour; the dotted guide is the real trajectory, wall bounces included. Clear a few bubbles and the
ceiling slides a fresh row in from above, so a stage keeps feeding you bubbles for 35 to 80 shots. The feed
only ever happens while three rows of air are left above the danger line, and only after you have cleared
something, so the ceiling can never bury you by itself.

Every stage has one concrete mission — clear a colour, pop N bubbles, or free the treasures — and no score
gate. When the mission lands the board holds still for 2s and a `MISSION CLEAR!` banner says exactly what
finished it; the clear panel repeats it at the top (`CLEARED BY: all 50 Ribbon bubbles cleared ✓`,
`SHOT BONUS: +1,275`) and hands over the reward: **100–300 coins, a bomb bubble, a stamp, and a rainbow on a
perfect clear**. Coins, bombs and rainbows are kept in `localStorage`, spent from the two buttons beside the
launcher or bought in the menu shop, and the HUD is exactly two lines — stage and wallet, then the mission
gauge and score.

Pure static site — no backend, no CDN, no paid services. Vite + TypeScript, a hand-written hex grid and shot
tracer, and synthesised Web Audio sound. `npm test` covers the lattice, aiming, matching, drops, specials,
ceiling waves, rewards, the stage table, a greedy-player balance run over all twenty stages, and the save file.
