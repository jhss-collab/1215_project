# MerryRoute 배포 가이드 (GitHub → Vercel)

## 저장소 구조

GitHub 저장소(`jhss-collab/1215_project`)의 구조는 다음과 같습니다.

```
1215_project/                 ← 저장소 루트
├── 기획서(.md)
└── merryroute/               ← 실제 서비스 (Vercel의 Root Directory)
    ├── api/                  ← 서버리스 API (/api/options, /api/course, /api/llm-check)
    ├── lib/                  ← 공통 로직
    ├── public/               ← 화면 (index.html, app.js, style.css)
    ├── data/places.json      ← 장소 데이터 (현재 예시)
    ├── vercel.json
    └── server.js             ← 로컬 실행용 (배포에서는 사용하지 않음)
```

## 키 정책

- 서버에는 API 키를 두지 않습니다. 방문자가 화면에서 **샘플 코스**를 고르거나, **자신의 API 키로 AI 추천**을 고릅니다.
- 방문자가 입력한 키는 추천 요청마다 헤더로만 전달되고 저장되지 않습니다.
- 그래서 Vercel 환경 변수에 API 키를 넣을 필요가 없습니다. 운영 비용이 방문자 사용량으로 늘어나지 않습니다.

## 1. GitHub에 올리기

직접 푸시하시는 순서는 그대로 따르시면 됩니다.

## 2. Vercel에서 가져오기 (Import)

1. Vercel 대시보드에서 **Add New → Project** 를 선택하고 `jhss-collab/1215_project` 저장소를 Import 합니다.
2. **Root Directory** 를 `merryroute` 로 지정합니다. (이 설정을 빼면 배포가 실패하거나 화면이 나오지 않습니다.)
3. **Framework Preset** 은 `Other` 로 둡니다. (`vercel.json`에 이미 설정되어 있습니다.)
4. 환경 변수는 필요하지 않습니다. 모델을 바꾸고 싶을 때만 `LLM_MODEL`(예: `gemini-2.5-flash`)을 추가하세요. 제공사를 바꾸려면 `LLM_PROVIDER`(`google` 또는 `anthropic`)를 씁니다. 기본값은 Google Gemini입니다.
5. **Deploy** 를 누릅니다.

## 3. 배포 후 확인

- 메인 주소에서 **샘플 코스**를 골라 결과가 나오는지 확인하세요.
- **AI 추천**을 고르고 키를 입력한 뒤 **키 확인** 버튼을 누르세요. "연결 확인 완료"가 나오면 정상입니다.

## 자주 생기는 문제

| 증상 | 원인 | 해결 |
|---|---|---|
| 배포 실패 또는 화면이 404 | Root Directory가 `merryroute`가 아님 | Settings → General → Root Directory를 `merryroute`로 바꾸고 Redeploy |
| AI 추천이 계속 샘플 코스로 대체됨 | 입력한 키가 틀리거나 사용 한도 초과 | 화면의 원인·해결 문구를 확인하고, 키 확인 버튼으로 다시 점검 |
| 추천이 한참 걸리다가 실패 | 서버리스 함수 제한 시간 초과 | `vercel.json`의 `maxDuration`을 플랜 한도 안에서 조정 |
| 요청 제한이 느슨함 | 서버리스는 인스턴스마다 횟수를 따로 셈 | 실서비스라면 외부 저장소 기반 제한으로 교체 |

## 참고

- 장소 데이터(`data/places.json`)는 아직 예시입니다. 실제 정보로 바꾼 뒤 다시 푸시하면 자동으로 재배포됩니다.
- 로컬 실행은 `node server.js` 로 합니다. 로컬과 배포가 같은 코드를 씁니다.
