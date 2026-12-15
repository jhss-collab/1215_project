# MerryRoute (MVP) — 로컬 실행

PRD(`christmas_outing_planner_prd.md`)를 기준으로 만든 크리스마스 나들이 코스 추천 웹 서비스의 MVP입니다.

## 실행 방법

요구 사항: Node.js 18 이상 (외부 패키지 설치 불필요)

```powershell
cd C:\Users\SJH\Desktop\1215_project\merryroute

# AI 연결 (선택): 키가 없으면 규칙 기반 샘플 코스로 동작합니다
$env:ANTHROPIC_API_KEY = "여기에_발급받은_키"

node server.js
```

브라우저에서 http://127.0.0.1:3000 을 엽니다.

## 구조

| 경로 | 역할 |
|---|---|
| `server.js` | HTTP 서버, 입력 검증, 후보 필터링, LLM 호출, 응답 검증 |
| `data/places.json` | 큐레이션 장소 데이터 (현재는 **예시 placeholder 20곳**) |
| `public/` | 메인 / 조건 입력 / 생성 중 / 결과 / 오류 화면 (단일 페이지) |

API:
- `GET /api/options` — 입력 선택지와 AI 연결 여부
- `POST /api/course` — 조건을 받아 코스를 반환 (분당 20회 제한)

## PRD 대비 동작

- 장소명·주소·지도 링크는 AI 응답이 아니라 `places.json`에서 가져옵니다.
- AI는 후보 `place_id` 안에서만 고르며, 후보에 없는 ID가 나오면 재시도합니다 (최대 2회).
- API 키는 서버 환경 변수로만 읽고 클라이언트 응답에 포함하지 않습니다.
- 후보가 부족하면 이동 수단·관심 활동·예산 조건을 단계적으로 완화하고 화면에 알립니다.
- 체류 시간은 장소 데이터의 `default_visit_minutes`만 사용합니다.

## 알려둘 점

- **장소 데이터는 예시입니다.** 실제 서비스 전에 시범 지역을 정하고, 장소를 직접 확인해 `places.json`을 채워 주세요. (`verified`, 출처 URL, 확인일 필드 추가 권장)
- PRD는 Next.js를 권장했지만, 이번 MVP는 로컬에서 바로 실행할 수 있도록 외부 의존성이 없는 Node.js 서버로 만들었습니다. 배포 단계에서 Next.js로 옮길 수 있습니다.
- PRD에 있던 Mermaid 플로우 파일(`christmas_outing_user_flow.mmd`)은 이번 작업 범위에 포함하지 않았습니다.
- 모델 이름은 `LLM_MODEL` 환경 변수로 바꿀 수 있습니다 (기본값 `claude-haiku-5-5`).
