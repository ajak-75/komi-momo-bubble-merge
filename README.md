# 🫧 KOMI & MOMO BUBBLE SHOOTER

코미와 모모 버블을 아래 대포로 쏘아 올려 **같은 색 3개 이상을 붙여 터뜨리는** 클래식 버블 슈터(퍼즐 보블 방식).
`Vite + TypeScript + HTML5 Canvas + Web Audio` 로 만든 **0원 정적 웹게임**이며, 외부 CDN·서버·유료 API 없이 GitHub Pages에서 그대로 실행됩니다.

- 플레이: <https://ajak-75.github.io/komi-momo-bubble-merge/>
- 만든 곳: Ajak Studio

## 게임 규칙

- **스테이지 1 → 20**까지 이어지는 한 줄의 길입니다. 끝(🏆)이 항상 화면에 보이고, 한 판을 깨면 20칸 길의 다음 칸이 열립니다.
- 천장에 매달린 육각 격자 보드에 스테이지마다 다른 모양으로 버블이 깔린 채 시작합니다. 같은 스테이지는 **언제 다시 해도 똑같은 보드**입니다(시드 고정).
- 아래 대포를 좌우로 조준해 쏘면, 천장이나 다른 버블에 닿아 **가장 가까운 빈 칸**에 착지합니다.
- 같은 색이 **3개 이상** 붙으면 팡 터지고 점수를 얻습니다. 이어서 터뜨리면 콤보 배수가 붙습니다(x4까지).
- 천장과 연결이 끊긴 버블은 우르르 떨어지며 **낙하 보너스**를 주고, 바닥에 **통통 튀며 한 번 더 보너스**를 줍니다.
- 정해진 샷 수마다 천장이 한 줄씩 내려오고, 버블이 **위험선**을 넘으면 게임 오버. **점수 커트라인은 없습니다** — 스테이지의 미션만 깨면 다음 판이 열립니다.

## 미션은 네 가지

| 미션 | 내용 |
| --- | --- |
| ◎ 색 없애기 | 지정한 색 버블을 정해진 개수만큼 터뜨리기 (터지거나 떨어져도 카운트) |
| ● 버블 없애기 | 이번 판에서 버블 N개 없애기 |
| ★ 보물 구출 | 금빛 테두리의 보물 버블을 터뜨리거나 떨어뜨려 구출 |
| ◍ 보드 비우기 | 보드를 거의 다 비우기 (마지막 한두 개는 남아도 정리 완료) |

## 2차 재미 업그레이드 — "계속하고 싶게"

| 요소 | 내용 |
| --- | --- |
| **20 스테이지 로드맵** | HUD에 `스테이지 N / 20`과 20칸 길이 항상 표시. 클리어한 칸은 금색, 지금 칸은 청록, 끝엔 🏆. 메뉴에도 같은 길과 `별 N` 이 보여 어디까지 왔는지 한눈에 보입니다. |
| **별 3개 쾅! 쾅! 쾅!** | 스테이지 클리어마다 ★★★가 위에서 떨어져 화면을 흔들며 한 개씩 0.3초 간격으로 **쾅!** 찍힙니다. 별마다 충격음·반짝 고리·떨림이 붙고, 남은 별은 빈 별로 남습니다. |
| **그랜드 엔딩** | 스테이지 20을 깨면 금빛 패널의 **🏆 그랜드 클리어!** 화면 — 획득 별 60개 중 몇 개인지, 총점, `스테이지 1부터` 다시 도전. |
| **콤보 대형 텍스트** | 연속 팝에 따라 **콤보 x2 → GREAT! → FEVER!**, 6개 이상 한 번에 터지면 **SUPER POP!** 이 필드 한가운데에 튀어 오릅니다. |
| **손맛 파티클** | 팝마다 색별 스파크 + 별가루, 폭탄은 주황 섬광과 흔들림, 낙하는 초록 보너스. 콤보가 올라갈수록 화면 흔들림도 커집니다. |
| **낙하 바운스 보너스** | 줄이 끊겨 떨어진 버블이 바닥에서 **두 번 통통** 튀며 튈 때마다 +15점. 큰 낙하에는 **낙하** 배너와 콤보 무리가 함께 터집니다. |
| **코미 & 모모 리액션** | 발사대 옆에 코미(분홍 리본)와 모모(민트 베레모)가 서 있습니다. 조준하면 눈을 깜빡이고 고개를 따라 움직이며, 2콤보·폭탄·보물엔 **펄쩍 뛰며 하트**를 뿜고, 스택이 위험선에 가까워지면 **땀방울**을 흘리며 떨립니다. |

## 1차 재미 업그레이드 (유지)

| 요소 | 내용 |
| --- | --- |
| **정밀 조준 가이드** | 실제 탄도와 똑같은 점선 경로, 좌우 벽 반사(최대 4회)와 반사 지점 표식, 착지할 빈 칸의 점선 고스트. |
| **다음 버블 교체(Swap)** | 다음 버블 탭 · 발사대 버블 두 번 탭 · `S` 키로 현재·대기 버블 교체. |
| **폭탄 버블** | 조준 중 폭발 반경을 점선 원으로 미리 보여 주고, 충돌 지점 반경 안의 버블을 한꺼번에 터뜨립니다. |
| **무지개 버블** | 닿은 색 중 가장 많은 색을 골라 그 무리를 통째로 지웁니다. |
| **충전 게이지** | 팝·콤보·낙하로 발사대 둘레 링이 차고, 가득 차면 폭탄 → 무지개 순서로 장전됩니다. |
| **별 보상 ★1~3** | 스테이지별 `par` 샷 이내면 ★3, 조금 넘으면 ★2, 깨면 ★1. 별은 `localStorage`에 남고 다음 스테이지 게이지를 채웁니다(★3 +60% · ★2 +35% · ★1 +15%). |

## 스테이지 20판

| # | 이름 | 미션 | # | 이름 | 미션 |
| --- | --- | --- | --- | --- | --- |
| 1 | 첫 발사 | ◎ 분홍 8 | 11 | 민트 초원 | ◎ 민트 11 |
| 2 | 솜사탕 언덕 | ● 27개 | 12 | 별빛 계단 | ● 44개 |
| 3 | 보물 지킴이 | ★ 3 | 13 | 유리 정원 | ● 33개 |
| 4 | 무지개 다리 | ◎ 민트 9 | 14 | 노을 언덕 | ◎ 하늘 11 |
| 5 | 별똥별 | ● 33개 | 15 | 무지개 동굴 | ★ 3 |
| 6 | 두근두근 | ★ 3 | 16 | 달빛 성 | ● 48개 |
| 7 | 달콤한 벽 | ◎ 단청꽃 10 | 17 | 황금 미로 | ◎ 황금 9 |
| 8 | 말끔 정리 | ◍ 보드 비우기 | 18 | 얼음 호수 | ● 33개 |
| 9 | 구름 위 산책 | ● 44개 | 19 | 별의 탑 | ● 52개 |
| 10 | 반짝 보물섬 | ★ 4 | 20 | 왕관의 방 | ★ 4 · 최종 |

색은 3색에서 시작해 스테이지가 올라갈수록 4·5·6색으로 늘고, 보드는 **4줄(30개)에서 10줄(75개)까지** 깊어집니다. 한 판이 40초에 끝나지 않도록 초반부터 넉넉하게 깔고, 미션 목표도 보드 크기에 맞춰 올렸습니다 — 한 판 길이는 이전 판보다 두 배 안팎입니다.
가장 깊은 보드도 **위험선(약 12줄) 위로 두 줄의 여유**를 남기고, 깊은 보드일수록 천장이 내려오는 간격(`dropEvery`)도 길게 잡아 억지 패배가 나지 않습니다. 화면이 짧은 노트북 창에서도 10줄 보드가 위험선 위에 오도록, 필드 높이가 모자라면 보드를 세로 기준으로 살짝 줄이고 좌우에 같은 여백을 둡니다(`src/core/view.ts`).
20판 모두 **평범하게 잘 치는 자동 플레이어**로 클리어되는지 테스트(`tests/balance.test.ts`)가 검사하고, 그 샷 수에 맞춰 `par`를 잡았습니다(가장 좁은 화면과 세로로 긴 화면 두 가지에서 모두 클리어 확인).

## 조작

- 모바일: 화면을 **터치·드래그**해 조준(점선 가이드 + 벽 반사 미리보기), **떼면 발사**. 다음 버블 탭 또는 발사대 버블 **두 번 탭**으로 교체.
- PC: 마우스 이동 → 클릭(가이드가 마우스를 따라옵니다), 또는 `←` `→` 이동 · `Space` 발사 · `S` 교체 · `Esc` 일시정지.
- 390×844 세로 화면에서 스크롤 없이 한 판이 들어가며, 화면 크기에 맞춰 자동 리사이즈됩니다.

## 화면

- **메인**: 로고 · 20칸 로드맵 · PLAY · 이어하기(스테이지 N / 20) · BEST·★ 총합 · 효과음/BGM 토글
- **게임**: 점수 · **스테이지 N / 20(최종은 FINAL)** · 최고점 · **20칸 길** · 미션 바(목표·진행도·이 스테이지 최고 별) · 다음 버블 · 교체 · 충전 링 · 일시정지 · 위험선 · 코미&모모
- **일시정지**: 계속하기 · 다시 하기 · 메뉴 · 사운드/언어 토글
- **클리어**: ★1~3 쾅! 연출 · 점수·보너스·별 · 다음 게이지 보상 · 다음 스테이지 (20스테이지는 그랜드 엔딩)
- **게임오버**: 사유(위험선) · 최종 점수·스테이지 · 최고 기록 배지 · 다시 하기
- **다국어**: 기기 언어 자동 감지(한국어/영어), 설정에서 전환
- **저장**: 최고 점수·도달 스테이지·스테이지별 별·설정을 `localStorage`에 저장하고 탭을 떠날 때도 안전하게 기록

## 개발

```bash
npm install
npm run dev      # http://127.0.0.1:5173
npm run build    # tsc --noEmit + vite build → docs/
npm test         # 격자·조준·매칭·게임 규칙·20스테이지 표·밸런스 봇·특수 버블·저장 자동 테스트 70건 (vitest)
npm run verify   # 타입체크 + 테스트 + 빌드 한 번에
```

빌드 결과는 `docs/` 에 생성되며, `main` 브랜치의 `/docs` 폴더를 GitHub Pages 소스로 쓰기 때문에
별도 워크플로우 없이 배포됩니다. (`vite.config.ts` 의 `base` 는 상대 경로)

## 구조

```
src/core/      DOM 없는 순수 시뮬레이션 (테스트 대상)
  types.ts     버블·색·특수종류·이벤트 타입
  hex.ts       육각 격자 기하 (열 수·중심 좌표·이웃 칸)
  aim.ts       조준 각도·벽 반사 경로 추적 (조준선 = 실제 탄도)
  match.ts     3개 이상 연결 찾기 · 천장과 끊긴 버블 찾기
  config.ts    버블 6색 정의·점수·충전·바운스 상수
  stages.ts    20스테이지 표(패턴·색·미션·par·시드)와 보드 생성기
  missions.ts  미션 종류/별 판정 (순수 함수)
  special.ts   폭탄 반경·무지개 색 선택·특수 버블 순서 (순수 함수)
  game.ts      보드·대포·발사·착지·폭발·바운스·특수 버블·미션·줄 내리기·게임오버
  storage.ts   localStorage 저장/복구 (별 기록 포함, 손상된 데이터도 안전하게)
  rng.ts       시드 고정 난수 (테스트·재현용)
src/render.ts  Canvas 렌더러 (버블·조준 점선·반사 표식·폭발 반경 예고·충전 링·특수 버블 아트·파티클·콤보 배너·코미&모모 리액션)
src/audio.ts   Web Audio 합성 효과음 + BGM (별 스탬프음·바닥 튐·그랜드 팡파레 포함)
src/i18n.ts    EN / KO 문자열
src/app.ts     화면 전환·입력·미션 HUD·20칸 길·별 스탬프 연출·그랜드 엔딩·저장·이벤트 연결
tests/         vitest 자동 테스트 67건 (밸런스 봇 포함)
scripts/       에셋 파이프라인(build_bubbles.py) · 샌드박스 검증 캡처(verify_shots.py) · DNS 패치
```

## 에셋

`work/ajak-studio/komi-pop/chars/stage-*.webp`(공식 유리 버블 컷)에서 6색을 골라
`scripts/build_bubbles.py` 로 320px WebP를 다시 뽑습니다. 테두리에 색 링을 덧그리지 않아
어두운 보드에서도 유리 가장자리가 깨끗합니다. 폭탄·무지개·보물 표식과 코미&모모의 표정(눈 감김·땀)은
이미지 없이 Canvas로 그립니다(추가 용량 0).

## English

**KOMI & MOMO BUBBLE SHOOTER** is a classic bubble shooter on a twenty-stage road. Aim the cannon at the
bottom, fire into the hex board, and pop three or more of the same colour; the dotted guide is the real
trajectory, wall bounces included, and the next bubble can be swapped into the cannon. Every stage has one
concrete mission — clear a colour, pop N bubbles, free the treasure, or tidy the board — and no score gate,
so finishing the job is what opens the next stage. A clean run earns ★1–3, and on a clear the stars slam
down one by one with a screen shake. Combos throw **COMBO x2 · GREAT! · FEVER!** banners across the field,
dropped bubbles bounce off the floor for bonus points, and Komi and Momo stand beside the cannon — blinking
while you aim, jumping with hearts on a big pop, and sweating when the stack reaches the danger line.
Stage 20 ends in a grand-clear trophy screen.

Pure static site — no backend, no CDN, no paid services. Vite + TypeScript, a hand-written hex grid and shot
tracer, and synthesised Web Audio sound. `npm test` covers the lattice, aiming, matching, drops, specials,
the stage table, a greedy-player balance run over all twenty stages, and the save file.
