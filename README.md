# LawCheck Frontend

> **그날 시행된 법으로 답합니다.**
> 질문의 기준일에 효력이 있던 조문만 근거로 답하고, 인용을 검증한 답만 보여 주는 법령 질의 서비스 **LawCheck**의 프론트엔드 디자인·프로토타입입니다.

영남대학교 학교 AI 프로젝트(팀 LawCheck)에서 **프론트엔드 전담**으로 사용자 화면과 관리자 화면 설계를 맡았습니다. 이 저장소는 그 과정에서 제가 만든 **디자인 기준, 동작하는 프로토타입, 작업 기록**을 정리한 개인 저장소입니다. 팀 서버 코드는 포함하지 않습니다.

![홈 화면](docs/screenshots/01-home.png)

## 바로 실행

빌드 도구 없이 HTML·CSS·JS만으로 동작합니다.

```bash
git clone https://github.com/rldbs/lawcheck-frontend.git
cd lawcheck-frontend/prototype
python -m http.server 8000
```

브라우저에서 `http://localhost:8000`을 엽니다. 법령 데이터(`data/laws.json`)를 읽기 때문에 `index.html`을 파일로 바로 열지 말고 로컬 서버로 여세요.

## 화면

| 홈 → 법령 질의 (클릭 지점에서 원형 전환) | 검증 통과 답변 (PASS) |
|---|---|
| ![전환](docs/screenshots/02-reveal.png) | ![PASS](docs/screenshots/03-answer-pass.png) |
| **근거 확인 중 (3단계 진행)** | **근거 없는 질문 → 답변 보류 (REVIEW)** |
| ![로딩](docs/screenshots/04-loading.png) | ![REVIEW](docs/screenshots/05-answer-review.png) |
| **법령 선택 리스트박스** | **시행본 비교** |
| ![법령 선택](docs/screenshots/06-law-picker.png) | ![비교](docs/screenshots/07-compare.png) |

<img src="docs/screenshots/08-mobile-home.png" alt="모바일 홈" width="260">

## 기업용 (멘토링 반영 · 가상 B사 시연)

같은 엔진을 **회사마다 다른 사내 규정**에 붙인 버전입니다. 홈 상단의 **[기업용]**을 누르면 강조색이 바뀌면서 기업용 공간으로 넘어갑니다.

- **직원 질문**: 승인된 규정 조항으로만 답합니다. 날짜를 비우면 오늘 기준으로 답하고, 개정 전 날짜를 넣으면 그때 판본으로 답합니다. 근거가 없으면 답하지 않고 인사팀 문의로 안내합니다.
- **관리자 리포트**: 질문 기록을 화면에서 직접 집계해 보여 줍니다.
  - 이번 달 보고 문장 (복사 가능)
  - 많이 묻는 주제와 3개월 추이
  - 규정에 근거가 없는 질문(규정 공백)
  - 개정 뒤 문의 변화
- **개인정보**: 이름·사번은 기록하지 않고, 한 달 5건 미만인 주제는 '기타'로 묶습니다.

| 기업용으로 전환 | 기업용 소개 |
|---|---|
| ![전환](docs/screenshots/09-biz-reveal.png) | ![기업용 홈](docs/screenshots/10-biz-home.png) |
| **직원 질문 (재택근무 · 개정 후 판본)** | **관리자 리포트** |
| ![직원 질문](docs/screenshots/11-biz-ask.png) | ![리포트](docs/screenshots/12-biz-report.png) |

"가상 B사"와 규정 문구, 질문 기록은 모두 시연용으로 만든 데이터입니다. 질문 기록은 `scripts/make_company_questions.py`로 다시 만들 수 있습니다.

## 구현한 것

- **클릭 지점에서 펼쳐지는 화면 전환**: 누른 위치를 중심으로 강조색 원이 먼저 퍼지고, 다음 화면이 원형으로 열립니다. Web Animations API의 `clip-path`를 사용했습니다. 동작 줄이기 설정 사용자에게는 즉시 전환합니다.
- **질문 흐름이 보이는 질의 화면**
  - Enter 안내를 넣었습니다.
  - 질문을 고치면 이전 답을 흐리게 하고 "Enter를 누르면 새로 답해요"를 띄웁니다.
  - 제출하면 `기준일 확인 → 그날의 조문 검색 → 인용 검증` 3단계 진행 후 결과가 올라옵니다.
- **결과 상태 설계**
  - `PASS`일 때만 답변과 인용 원문을 보여 줍니다.
  - 근거가 없거나(`NO_SUPPORTED_EVIDENCE`), 날짜가 불분명하거나(`DATE_UNRESOLVED`), 질문이 특정되지 않으면(`QUESTION_REQUIREMENTS_UNRESOLVED`) 답 대신 **이유와 다시 물어볼 예시**를 보여 줍니다.
- **커스텀 법령 선택 리스트박스**
  - 브라우저 기본 선택창 대신 지원 기간 설명, 시연용 태그, 비활성 항목을 표시합니다.
  - 키보드(↑ ↓ Enter Space Esc)와 `aria-activedescendant`를 지원합니다.
- **시행본 비교**: 시행 기간 타임라인과 바뀐 문구 강조(`ins`/`del`)를 보여 주고, 탭은 화살표 키로 이동합니다.
- **반응형·접근성**
  - 390px 폭에서 가로 스크롤 없이 동작합니다.
  - 포커스 링, 의미 있는 HTML(`button`, `label`, `role="tab"`), `aria-live` 결과 영역을 적용했습니다.

## 법령 데이터 (팀 수집 자료)

법령 질의의 데이터는 팀 저장소가 국가법령정보센터에서 수집한 원문을 변환한 것입니다. 조문 본문과 시행일은 팀의 수집 로더 결과를 그대로 씁니다.

| 법령 | 조문 | 시행본 | 기준일 범위 |
|---|---|---|---|
| 국경일에 관한 법률 | 제2조(국경일의 종류) | 1949 · 2005 · 2014 (3개) | 1949. 10. 1. ~ 2026. 11. 19. |
| 아동복지법 | 제6조(어린이날 및 어린이주간) | 2개 | 2014. 9. 29. ~ 2014. 11. 19. |
| 장애인복지법 | 제14조(장애인의 날) | 2개 | 2013. 4. 23. ~ 2013. 10. 31. |

팀 데이터가 늘어나면 아래 명령 한 번으로 다시 만듭니다.

```bash
python scripts/build_laws_from_team.py <팀 저장소 루트>
```

예를 들어 1990년 기준 제헌절은 1949년 판본(「제헌절 7월 17일」)으로 답합니다. 2000년 기준 한글날은 그때 판본에 한글날이 없어서 답하지 않습니다. 한글날은 2005. 12. 29. 시행본부터 국경일에 들어 있습니다.

## 데이터와 서버 연결

화면 코드는 판정을 하지 않고, `api.js`의 `LawAPI`가 돌려준 응답(팀 API의 `RunResult`와 같은 모양)을 그리기만 합니다.

- **지금**: `data/laws.json`을 DB처럼 읽어 서버의 판정 순서를 흉내 냅니다. 법령·시행본·지원 기간을 바꾸려면 이 파일만 고치면 됩니다.
- **서버가 생기면**: `config.js`의 `mode`를 `"server"`로, `apiBase`와 `token`을 채우면 `POST /api/ask`, `GET /api/laws`로 바로 연결됩니다.

자세한 대응 관계와 연결 전 확인할 점은 [docs/data-and-api.md](docs/data-and-api.md)에 있습니다.

## 폴더 구조

```
prototype/
  index.html       홈 · 법령 질의 · 시행본 비교 (한 페이지, 해시 라우팅)
  styles.css       디자인 토큰과 컴포넌트 스타일
  config.js        데이터 출처 설정 (mock / server)
  api.js           데이터 계층: 법령 목록, 질문 판정, 시행본 조회
  app.js           화면: 전환, 질의 흐름, 리스트박스, 비교 탭 (판정하지 않음)
  biz.js           기업용 관리자 리포트 (질문 기록 집계)
  data/laws.json              예시 법령·조항·시행본 데이터 (팀 API 스키마 필드)
  data/company.json           가상 B사 사내 규정 (같은 구조)
  data/company-questions.json 가상 B사 직원 질문 기록 (시연용)
scripts/
  make_company_questions.py   질문 기록 예시 데이터 생성
docs/
  design-system.md   색·글자·컴포넌트·상태·모션 규칙
  data-and-api.md    데이터 파일 구조, 서버로 옮기는 방법
  worklog.md         작업 기록 (피드백 → 수정 과정)
  references.md      벤치마킹한 서비스
  screenshots/
```

## 디자인 방향

카드·알약 배지·그라데이션처럼 "AI가 만든 것 같은" 요소를 빼고, 흰 바탕에 굵은 검정 글씨와 얇은 구분선만 쓰는 **실제 서비스 사이트 문법**을 택했습니다. 강조색은 인주색(`#D9432B`) 하나만 날짜와 변경점에 씁니다. 자세한 기준은 [docs/design-system.md](docs/design-system.md)에 있습니다.

## 데이터 출처

조문 인용 예시는 [국가법령정보센터](https://www.law.go.kr/)의 「국경일에 관한 법률」 제2조 제2호 시행본 문구입니다. "가상 A법"은 시연용으로 만든 가상 법령입니다. 이 프로토타입은 법률 자문을 제공하지 않습니다.
