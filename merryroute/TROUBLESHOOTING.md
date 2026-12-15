# MerryRoute 문제 해결 가이드

## 먼저 할 일: AI 연결 점검

서버를 켠 상태에서 브라우저 주소창에 아래 주소를 입력하세요.

```
http://127.0.0.1:3000/api/llm-check
```

- `"ok": true` 이면 AI 연결은 정상입니다.
- `"ok": false` 이면 `cause`(원인)와 `fix`(해결 방법)가 함께 나옵니다.

화면에 "샘플 코스"가 나오면 결과 상단의 **원인**과 **해결** 문장을 그대로 따라 하면 됩니다.

## 실행 전 설정 (PowerShell)

```powershell
cd C:\Users\SJH\Desktop\1215_project\merryroute
$env:GOOGLE_API_KEY = "실제_키"       # Google AI Studio 키 (보통 AIza로 시작)
$env:LLM_MODEL = "gemini-2.5-flash"  # 선택. 404가 나면 다른 모델 이름으로 바꾸세요
node server.js
```

키 발급: https://aistudio.google.com/apikey

참고: `GOOGLE_API_KEY`를 설정하면 Google Gemini를 사용합니다. Anthropic Claude를 쓰려면 `$env:LLM_PROVIDER = "anthropic"`과 `$env:ANTHROPIC_API_KEY`를 설정하세요.

주의: `실제_키`, `발급받은_키` 같은 **설명 문구를 그대로 넣지 마세요.** 실제 발급받은 키 문자열만 넣어야 합니다.

중요: `$env:` 값은 **그 PowerShell 창에서만** 유효합니다. 창을 새로 열었다면 다시 설정하고 서버를 재시작하세요.

## 원인별 증상과 해결

| 화면/로그에 보이는 증상 | 원인 | 해결 |
|---|---|---|
| "AI가 연결되지 않아 규칙 기반 샘플 코스" | `GOOGLE_API_KEY`가 설정되지 않음 | 위 PowerShell 설정 후 `node server.js` 재실행 |
| `Cannot convert argument to a ByteString` 또는 "API 키 자리에 한글 등 잘못된 문자" | `발급받은_키` 같은 **설명 문구를 그대로 키로 넣음** | 실제 키 문자열로 다시 설정. 예: `$env:GOOGLE_API_KEY = "AIza...실제키..."` |
| `API key not valid` 또는 `HTTP 400` + 키 관련 메시지 | 키 값이 틀림 | Google AI Studio에서 키를 새로 발급받아 다시 설정. 복사할 때 앞뒤 공백 없는지 확인 |
| `HTTP 401` 또는 `HTTP 403` | 키가 틀렸거나 권한 없음 | 키를 새로 발급받아 다시 설정. 403이면 해당 API가 프로젝트에서 활성화됐는지 확인 |
| `HTTP 404` | 모델 이름을 찾을 수 없음 | `$env:LLM_MODEL`을 계정에서 쓸 수 있는 모델 이름으로 설정 |
| `HTTP 400` | 요청 또는 모델 설정이 거부됨 | `/api/llm-check`의 `raw` 항목(응답 본문)을 확인, 모델 이름부터 점검 |
| `HTTP 429` | 요청 한도 초과 또는 크레딧 부족 | 잠시 후 재시도, Anthropic Console에서 사용량·결제 확인 |
| `HTTP 5xx` | Anthropic 서버 쪽 일시 오류 | 잠시 후 재시도 |
| `fetch failed`, `ENOTFOUND`, `ETIMEDOUT` 등 | 인터넷 또는 네트워크 차단 | 인터넷 연결, 회사·학교 네트워크·방화벽·프록시 확인 |
| `certificate`, `UNABLE_TO_VERIFY` | 보안 프로그램이 HTTPS를 가로챔 | 보안 프로그램의 HTTPS 검사 예외 설정, 또는 사내 IT에 문의 |
| "AI 응답 형식이 맞지 않았습니다" | 모델이 지정 형식(JSON)을 지키지 않음 | 자동으로 한 번 재시도함. 반복되면 `LLM_MODEL`을 다른 모델로 변경 |
| 화면에 "추천에 실패했어요" 와 상세 문구 | 서버가 요청을 처리하지 못함 | 서버 콘솔의 `[llm]` 또는 오류 로그 줄을 복사해 전달 |

## 서버 콘솔 로그 보는 법

`node server.js`를 실행한 창에 아래 형식의 로그가 찍힙니다.

```
[llm] attempt 1 failed: LLM HTTP 401: {...}
[llm] attempt 2 failed: LLM HTTP 401: {...}
```

이 줄을 복사해 두면 원인을 바로 특정할 수 있습니다. API 키 자체는 로그에 출력되지 않습니다.

## 동작 방식 (실패해도 서비스는 계속됩니다)

- AI 호출이 실패하면 자동으로 한 번 더 시도합니다.
- 두 번 모두 실패하면 **규칙 기반 샘플 코스**를 보여 주고, 화면 상단에 원인과 해결 방법을 표시합니다.
- 응답이 나오지 않는 상태로 멈추지 않도록 호출 시간 제한(20초)을 두었습니다.

## 그래도 해결되지 않을 때 전달할 정보

1. `/api/llm-check` 화면의 전체 내용
2. 서버 콘솔의 `[llm]` 로그 줄
3. 사용한 Node.js 버전 (`node -v`)
4. `$env:LLM_MODEL` 값 (비워 두었다면 "기본값")

※ API 키 자체는 전달하지 마세요.
