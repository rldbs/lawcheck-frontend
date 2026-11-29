# 데이터와 서버 연결

화면 코드(`app.js`)는 판정을 하지 않습니다. 데이터는 모두 `api.js`의 `LawAPI`를 거쳐서 받습니다. 데이터 출처는 `config.js`의 `mode` 한 줄로 바꿉니다.

```
화면 (app.js)
   │  LawAPI.laws() / LawAPI.ask() / LawAPI.articles()
   ▼
데이터 계층 (api.js)
   ├─ mode: "mock"   → data/laws.json 을 DB처럼 읽고, 서버와 같은 모양의 응답을 만든다
   └─ mode: "server" → 팀 검증 서버에 요청한다
```

같은 엔진을 데이터 묶음마다 하나씩 만들어 씁니다.

| 인스턴스 | 데이터 | 쓰는 화면 |
|---|---|---|
| `LawAPI` | `data/laws.json` (`config.js` 설정을 따름) | 법령 질의, 시행본 비교 |
| `BizAPI` | `data/company.json` (날짜가 없으면 오늘 기준) | 기업용 직원 질문 |

기업용 관리자 리포트(`biz.js`)는 `data/company-questions.json`의 질문 기록을 직접 집계합니다. 실제 서비스에서는 검증 서버의 실행 기록(`GET /api/logs`)에 질문 주제 분류를 붙인 값이 이 자리에 들어옵니다. 지금의 `LogEntry`에는 질문 본문과 주제가 없으므로(관리자 목록에서 질문 본문을 노출하지 않는 설계), 리포트용으로 **주제 분류와 익명 집계 API**를 따로 정해야 합니다.

## 지금: 예시 데이터 (`mode: "mock"`)

`prototype/data/laws.json`이 DB 역할을 합니다. 필드 이름은 팀 API 스키마를 따릅니다.

| JSON | 대응하는 팀 스키마 |
|---|---|
| `laws[]` (`law_id`, `title`, `snapshot_id`, `coverage`) | `LawSummary` (`GET /api/laws`) |
| `articles[].versions[]` (`article_version_id`, `validity_id`, `source_document_id`, `text`, `interval`) | `ArticleVersion` (`GET /api/articles/{article_id}/versions`) |
| `interval` (`effective_start`, `effective_end`, `end_status`) | `EffectiveInterval`. `effective_end`는 그 날을 포함하지 않음 |

`aliases`, `keywords`, `facts`, `mock_answer`는 서버가 없을 때 판정을 흉내 내려고 넣은 값입니다. 서버로 옮기면 쓰지 않습니다.

### 팀 수집 자료에서 만들기

`scripts/build_laws_from_team.py`가 팀 저장소의 수집 로더(`backend/app/ingestion`의 `national_history`, `law_history`)를 불러 조문별 시행본을 읽습니다.

- **본문·시행일**: 로더 결과(`text`, `valid_from`, `valid_to`, `end_status`)를 그대로 옮깁니다. 원문 URL·MST·공포번호는 manifest에서 가져옵니다.
- **facts**: 한 조문에 여러 사실이 있는 경우(국경일 다섯 개, 어린이날과 어린이주간)에 씁니다. 각 시행본 본문에서 정규식으로 이름과 날짜를 뽑아 `{aliases, answer, quote}`로 저장합니다. 그래서 1949년 판본에는 한글날 fact가 없고, 그 시점의 한글날 질문은 보류됩니다.
- **기간**: 팀 데이터의 `coverage_to`, `valid_to`는 그 날을 포함하지 않습니다. 화면용 `coverage.to`는 포함하는 마지막 날로 바꿉니다.

새 법령을 추가할 때는 스크립트의 `LOADERS`와 `FACT_RULES`에 한 줄씩 더합니다.

**법령이나 시행본을 추가하려면** `laws.json`에 항목만 추가하면 됩니다. 법령 선택 목록, 홈의 공개 법령 표, 답할 수 있는 범위, 시행본 비교 탭이 모두 이 파일에서 그려집니다.

### 흉내 내는 판정 순서

`api.js`의 `mockAsk()`가 서버 응답(`RunResult`)과 같은 모양으로 돌려줍니다.

1. 질문(과 고른 법령)에서 조항을 찾는다 → 못 찾으면 `REVIEW` · `QUESTION_REQUIREMENTS_UNRESOLVED`
2. 기준일을 정한다 (기준일 칸 → 질문 속 날짜)
   - 날짜가 둘 이상 → `DATE_ROLE_AMBIGUOUS`
   - 날짜가 없음 → `DATE_UNRESOLVED`
3. 법령의 지원 기간 안인지, 그날 시행 중인 시행본이 있는지 확인한다 → 없으면 `NO_SUPPORTED_EVIDENCE`
4. 있으면 `PASS`, `release_allowed: true`, 인용 1건

화면은 응답을 받아 `interaction === "ANSWER"`, `verdict === "PASS"`, `release_allowed === true`, 답변·인용 있음을 **모두** 만족할 때만 답변을 그립니다. 그 외에는 사유 코드와 다시 물어볼 방법을 보여 줍니다.

## 나중: 팀 서버 (`mode: "server"`)

`prototype/config.js`에서 세 값만 바꿉니다.

```js
window.LAWCHECK_CONFIG = {
  mode: "server",
  apiBase: "http://127.0.0.1:8000",   // 검증 서버 주소
  token: "<시연용 사용자 토큰>"        // 운영 토큰은 커밋하지 않는다
};
```

| 화면 동작 | 호출 |
|---|---|
| 질문하기 | `POST /api/ask` `{ question, reference_date?, law_ids? }` |
| 날짜 역할 선택 | `POST /api/ask` `{ question, clarification_response }` (응답에 `clarification.options`가 오면 선택지 버튼을 그림) |
| 법령 목록·지원 범위 | `GET /api/laws?limit=100` |

### 연결 전에 확인할 것

- **CORS**: 화면과 서버의 주소(포트)가 다르면 서버가 화면 주소를 허용해야 합니다. 같은 서버에서 `prototype/` 폴더를 함께 서비스하면 이 문제가 없습니다.
- **인용의 법령명·조항 이름**: 공개 인용(`PublicCitation`)에는 법령명과 "제2조 제2호" 같은 조항 이름이 없습니다. 지금은 예시 데이터에서 `article_version_id`로 찾아 보여 줍니다. 서버 모드에서는 이 값이 없어 "인용 조문"과 ID로 표시됩니다. 응답에 `law_title`, `article_label`을 추가할지 팀과 정해야 합니다.
- **시행본 비교**: 서버 모드에서는 조항 ID를 알아야 `GET /api/articles/{article_id}/versions`를 부를 수 있습니다. 그 전까지 비교 화면은 예시 데이터로 그립니다.
- **실행 토큰 입력**: 팀 사용자 화면에는 토큰 입력칸이 있습니다. 이 프로토타입은 `config.js`에서 받습니다. 실제 화면에서는 기존 방식(입력칸)을 유지합니다.
