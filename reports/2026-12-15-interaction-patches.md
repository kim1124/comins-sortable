# Sortable 0.1.8 상호작용 패치

- **작업일:** 2026-12-15 KST
- **기준:** `com-interaction-fixes-0.1.8`, `031f4c1` 위 로컬 변경
- **상태:** 로컬 완료 (집중 구현·검증 범위), 미출시

남은 8개 후보의 결함을 수정하거나 기존 계약을 명시했다. 패키지 버전은
0.1.7을 유지하며 커밋·원격 작업·게시를 실행하지 않았다.

## 변경

| 항목 | 로컬 결과 |
|---|---|
| S01 | 기본 복사·테이블 미리보기의 라디오 이름을 삽입 전에 제거. 원본 form 안팎 드롭·취소 8개 Chromium 조합 통과. 소비자 `copyElement`와 커스텀 렌더러는 앱 소유. |
| S02 | DOM 트랜잭션은 영향 영역에 남아 있는 스냅샷 항목만 복원. 피드백은 삭제되거나 영향 영역 밖으로 옮겨진 원본을 재삽입하지 않음. 원본·동료 삭제, 외부 추가, 다른 영역으로 옮긴 동료와 정상 롤백을 대조. |
| S03 | `pull` 뒤 pending 상태, 목적지 평가 뒤 활성 드래그 동일성을 확인. 취소·파괴 후 표시 재생성 방지. pending pull은 after-drag 0회, active accept는 1회이며 cancel 후 다음 드래그 통과. |
| S04 | Vue 이벤트 계약 유지. 개발 fixture에서 errorHandler 없음: `error`·모델 롤백. errorHandler가 소비: `drop`·모델 반영. 프로덕션 Vue의 예외 소비 가능성은 제한으로 문서화. |
| S05 | 기존 입력 계약 유지. 입력 불변 pointerup은 accept 재평가 0회. 좌표·수정키·대기 입력은 이동 처리 1회. 스크롤은 알림 유무와 무관하게 accept 1회·거부로 종료. |
| S06 | auto인 출발 영역의 남는 항목이 2개 미만일 때 활성화 전 첫 두 위치로 방향 보강. 명시적 방향 우선 유지. 가로·세로, 교차축 5/25px 대조. 전체 목록 추가 탐색 없음. |
| S07 | 양쪽 감지 구간을 축 크기 절반 이하로 제한. 30px 컨테이너 양 끝·중심 및 정확한 경계 단위 검사, 실제 Chromium 양 끝·중심 통과. |
| S08 | 목록·Grid 직접 hit 및 여백 fallback 유지. 두 항목에서 A→B 직접 hit/뒤 여백 모두 `swapItemId=B`, 최종 `[B,A]`, `drop`, 정리 확인. |

한영 Vue·수락·복제·스크롤·종료·고급 정렬 가이드와 CHANGELOG, 후보 상태를
갱신했다. README의 설치/API 및 0.1.7 생성 릴리스 요약에는 변경이 없어
출시된 계약과 버전을 유지했다. 대량 목록 측정 attachment에 p95를 추가했고
기존 1,000개 중앙값 16ms/목록 읽기 20회 기준을 유지했다.

## 검증

- 의존성·공개 API·버전·빌드 설정 변경 없음. 기존 설치를 사용했으며 필수
  게이트에서 license 및 package policy를 확인했다.
- 원본 HEAD의 제품 소스와 신규 단위 회귀를 별도 임시 디렉터리에서 실행:
  라디오, 취소·파괴, 외부 삭제·이동, 작은 스크롤에 12 FAIL 확보.
  자동 방향 회귀를 추가한 원본 scope 검사에서는 가로 교차축 25px도 FAIL.
  수정본에서 해당 회귀 모두 PASS.
- `npm run verify`: PASS. policy 85, unit 358, docs/license/typecheck/build/
  공개 타입·Vue SFC 양성 및 음성 타입 검사 통과. skip 0.
- Chromium 단일 worker 영향 검사: `patch-0.1.8`, `rollback`, `geometry`,
  `auto-scroll`, `external-scroll` 81 PASS. 추가 30px와 목록·Grid
  직접 hit/여백 비교 5 PASS. 두 여백 사례는 중복 검증이며 합계 독립 사례는 84개.
- 첫 브라우저 실행의 로컬 서버 `listen EPERM`은 환경 제한으로 분류하여
  허용 환경에서 실행했다. 초기 라디오 helper는 원본에 dragging 표시가
  있다는 이동 전용 가정 때문에 실패해 별도 복제 미리보기 검증으로 수정했다.
  swap 대상은 컨테이너에 가려진 좌표를 실제 hit로 바로잡았다.
- `com-check`: 설정된 check 명령이 없어 exit 3, 미실행. 대신 위 저장소
  필수 명령과 요구사항 판정표를 적용했다.
- `git diff --check`, `npm run docs:sync`, `npm run check:docs`: PASS.

## 잔여 리스크

전체 Firefox/WebKit·공개 Playground·성능 게이트·독립 교차 리뷰는 상위
오케스트레이터 담당이며 이 집중 결과만으로 그 통과를 주장하지 않는다.
실제 Safari와 물리 터치는 이 작업에서 실행하지 않았다. Vue 프로덕션 빌드의
예외 전파를 보장하지 않으며 앱이 소비한 예외를 자동 롤백할 수 없다.
0.1.8의 버전 변경과 배포 승인은 별도다.

## S02 독립 검토 후속

두 독립 검토가 `onChange`에서 끄는 원본을 외부 aside로 이동하고 예외를
던지면 DOM 트랜잭션은 보존하지만 피드백이 원본을 다시 가져오는 경로를
재현했다. 수정 전 피드백 단위 회귀에서도 outside 사례 FAIL을 확인했다.
피드백은 현재 부모가 원래 부모 또는 현재 placeholder 목적지인 경우에만
복원하도록 제한했다. 외부 이동·삭제는 유지하며 정상 목적지 이동은 되돌린다.

- 집중 단위 feedback/DOM transaction 20 PASS.
- 집중 Chromium: 외부 삭제·외부 aside 이동·일반 거부·callback-error 정상 롤백 4 PASS. 종료 1회와 원본 소유권, 양 영역 순서 및 표시 정리를 확인했다.
- S02 후속 최종 `npm run verify`: policy 85 / unit 361 PASS, skip 0. docs/license/typecheck/build/공개 타입 및 Vue SFC 검사 PASS.
- 위 358개 단위 및 84개 브라우저 기록은 S02 후속 수정 전 증거다. 후속 전체 브라우저·Playground·성능은 상위 오케스트레이터가 최종 변경본으로 재검증한다.
