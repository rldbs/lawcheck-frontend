"use strict";

/*
 * 데이터 계층 · 화면은 이 파일의 LawAPI만 부른다.
 *
 *   LawAPI.laws()             → 공개 법령 목록       (서버: GET /api/laws)
 *   LawAPI.ask(request)       → 판정 결과 RunResult  (서버: POST /api/ask)
 *   LawAPI.articles()         → 조항별 시행본 목록    (서버 연결 시: GET /api/articles/{id}/versions)
 *   LawAPI.describeCitation() → 인용을 화면용 이름·기간으로 풀어 줌
 *
 * createAPI({ dataUrl })로 데이터 묶음마다 하나씩 만든다 (법령: LawAPI, 기업 규정: BizAPI).
 * mock 모드에서는 dataUrl 의 JSON 파일을 DB처럼 읽고, 서버의 판정 순서를 흉내 내서
 * 팀 API와 같은 모양의 RunResult를 돌려준다. 판정의 정답은 언제나 서버다.
 */
function createAPI(options) {
  const cfg = Object.assign({ mode: "mock", apiBase: "", token: "", dataUrl: "./data/laws.json" }, options || {});
  const CHECK_TYPES = [
    "REQUEST/SCOPE", "QUERY_REQUIREMENT_COVERAGE", "EVIDENCE_RESOLUTION", "SOURCE_INTEGRITY",
    "TEMPORAL", "CLAIM_SUPPORT", "CLAIM_COVERAGE", "QUESTION_COMPLETENESS", "APPLICABILITY_SCOPE",
  ];

  class ApiError extends Error {
    constructor(message, status) { super(message); this.status = status; }
  }

  /* ---------- 공통 ---------- */
  let dbPromise = null;
  function db() {
    if (!dbPromise) {
      dbPromise = fetch(cfg.dataUrl, { cache: "no-store" })
        .then((r) => {
          if (!r.ok) throw new ApiError("데이터 파일을 읽지 못했어요.", r.status);
          return r.json();
        })
        .catch((err) => {
          dbPromise = null;
          if (err instanceof ApiError) throw err;
          throw new ApiError("데이터 파일을 읽지 못했어요. 로컬 서버(python -m http.server)로 열어 주세요.", 0);
        });
    }
    return dbPromise;
  }

  async function server(path, options = {}) {
    const headers = Object.assign({ Accept: "application/json" }, options.headers || {});
    if (cfg.token) headers.Authorization = "Bearer " + cfg.token;
    let res;
    try {
      res = await fetch(cfg.apiBase + path, Object.assign({}, options, { headers, cache: "no-store" }));
    } catch {
      throw new ApiError("서버에 연결할 수 없어요.", 0);
    }
    if (!res.ok) throw new ApiError("서버가 요청을 처리하지 못했어요.", res.status);
    return res.json();
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || "");
  const contains = (start, end, d) => start <= d && (!end || d < end);

  function extractDates(text) {
    const found = new Set();
    for (const m of text.matchAll(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/g)) {
      found.add(`${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`);
    }
    for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) found.add(m[0]);
    return Array.from(found);
  }

  function todayKST() {
    return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  }

  /* 질문에 나온 이름 중 가장 구체적인(긴) 것을 고르고, 목록형 사실은 마지막에 */
  function pickFact(facts, q) {
    if (!facts || !facts.length) return null;
    const score = (f) => Math.max(0, ...f.aliases.filter((a) => q.includes(a)).map((a) => a.length));
    const specific = facts.filter((f) => !f.general && score(f) > 0).sort((a, b) => score(b) - score(a));
    return specific[0] || facts.find((f) => f.general && score(f) > 0) || null;
  }

  function runId() {
    return "mock-" + Math.random().toString(36).slice(2, 10);
  }

  function withheld(code, snapshotId, referenceDate, failedCheck) {
    return {
      run_id: runId(),
      parent_run_id: null,
      run_status: "COMPLETED",
      interaction: "WITHHELD",
      verdict: "REVIEW",
      release_allowed: false,
      final_answer: null,
      reason_codes: [code],
      checks: CHECK_TYPES.map((t) => ({
        check_type: t,
        result: t === failedCheck ? "FAIL" : (CHECK_TYPES.indexOf(t) < CHECK_TYPES.indexOf(failedCheck) ? "PASS" : "SKIPPED"),
        method: "RULE",
      })),
      citations: [],
      provenance: { snapshot_id: snapshotId || null },
      reference_date: referenceDate || undefined,
    };
  }

  /* ---------- mock: 서버 판정 순서를 흉내 냄 ---------- */
  async function mockAsk({ question, reference_date, law_ids }) {
    const data = await db();
    const q = String(question || "").trim();
    const usable = data.laws.filter((l) => l.status !== "pending");

    // 1) 법령·조항 특정
    const lawPool = law_ids && law_ids.length ? usable.filter((l) => law_ids.includes(l.law_id)) : usable;
    const article = data.articles.find((a) =>
      lawPool.some((l) => l.law_id === a.law_id) && a.keywords.some((k) => q.includes(k)));
    if (!article) return withheld("QUESTION_REQUIREMENTS_UNRESOLVED", null, reference_date, "QUERY_REQUIREMENT_COVERAGE");
    const law = data.laws.find((l) => l.law_id === article.law_id);

    // 2) 기준일 확정
    let date = isDate(reference_date) ? reference_date : null;
    if (!date) {
      const dates = extractDates(q);
      if (dates.length > 1) return withheld("DATE_ROLE_AMBIGUOUS", law.snapshot_id, null, "REQUEST/SCOPE");
      if (dates.length === 0) {
        if (cfg.defaultDate !== "today") return withheld("DATE_UNRESOLVED", law.snapshot_id, null, "REQUEST/SCOPE");
        date = todayKST();   // 사내 규정은 날짜가 없으면 오늘 기준으로 답한다
      } else {
        date = dates[0];
      }
    }

    // 3) 지원 범위와 그날의 시행본
    const cov = law.coverage;
    if (!cov || date < cov.from || (cov.to && date > cov.to)) {
      return withheld("NO_SUPPORTED_EVIDENCE", law.snapshot_id, date, "EVIDENCE_RESOLUTION");
    }
    const version = article.versions.find((v) => contains(v.interval.effective_start, v.interval.effective_end, date));
    if (!version) return withheld("NO_SUPPORTED_EVIDENCE", law.snapshot_id, date, "EVIDENCE_RESOLUTION");

    // 3-1) 질문이 묻는 사실(예: 제헌절, 어린이날)을 그날 판본에서 찾음
    const fact = pickFact(version.facts, q);
    if (version.facts && version.facts.length && !fact) {
      const elsewhere = article.versions.some((v) => pickFact((v.facts || []).filter((f) => !f.general), q));
      return withheld(elsewhere ? "NO_SUPPORTED_EVIDENCE" : "QUESTION_REQUIREMENTS_UNRESOLVED", law.snapshot_id, date,
        elsewhere ? "EVIDENCE_RESOLUTION" : "QUERY_REQUIREMENT_COVERAGE");
    }

    // 4) 공개 가능한 답변
    return {
      run_id: runId(),
      parent_run_id: null,
      run_status: "COMPLETED",
      interaction: "ANSWER",
      verdict: "PASS",
      release_allowed: true,
      final_answer: fact ? fact.answer : version.mock_answer,
      reason_codes: [],
      checks: CHECK_TYPES.map((t) => ({ check_type: t, result: "PASS", method: "RULE" })),
      citations: [{
        citation_id: "c1",
        article_version_id: version.article_version_id,
        validity_id: version.validity_id,
        source_document_id: version.source_document_id,
        quote: fact ? fact.quote : version.text,
        source_url: version.source_url || law.source_url || undefined,
        effective_date: version.interval.effective_start,
      }],
      provenance: { snapshot_id: law.snapshot_id },
      reference_date: date,
    };
  }

  /* ---------- 공개 함수 ---------- */
  async function ask(request) {
    if (cfg.mode === "server") {
      const body = { question: request.question };
      if (request.reference_date) body.reference_date = request.reference_date;
      if (request.law_ids && request.law_ids.length) body.law_ids = request.law_ids;
      return server("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    }
    const started = performance.now();
    const result = await mockAsk(request);
    const minimum = result.verdict === "PASS" ? 1900 : 1400;   // 진행 단계를 볼 수 있게 최소 시간 확보
    await wait(Math.max(0, minimum - (performance.now() - started)));
    return result;
  }

  async function laws() {
    if (cfg.mode === "server") {
      const page = await server("/api/laws?limit=100");
      return page.items.map((it) => ({ law_id: it.law_id, title: it.title, status: "published", snapshot_id: it.snapshot_id, coverage: null, coverageText: it.coverage, scope: [] }));
    }
    const data = await db();
    const scopeOf = (lawId) => data.articles.filter((a) => a.law_id === lawId)
      .map((a) => (a.topic && a.topic !== a.label ? `${a.label}(${a.topic})` : a.label));
    return data.laws.map((l) => ({ law_id: l.law_id, title: l.title, status: l.status, snapshot_id: l.snapshot_id, coverage: l.coverage, coverageText: null, scope: scopeOf(l.law_id) }));
  }

  async function articles() {
    // 서버 모드에서는 조항 ID를 알고 있을 때 GET /api/articles/{article_id}/versions 로 바꾼다.
    const data = await db();
    return data.articles.map((a) => Object.assign({}, a, { law: data.laws.find((l) => l.law_id === a.law_id) }));
  }

  /* 인용 → 화면 표시용 (법령명, 조항, 시행 기간, 이웃 시행본) */
  async function describeCitation(citation) {
    let data = null;
    try { data = await db(); } catch { /* 서버 모드에서 데이터 파일이 없으면 최소 정보만 */ }
    if (data) {
      for (const a of data.articles) {
        const i = a.versions.findIndex((v) => v.article_version_id === citation.article_version_id);
        if (i === -1) continue;
        const law = data.laws.find((l) => l.law_id === a.law_id);
        const version = a.versions[i];
        const prev = a.versions[i - 1] || null;
        const next = a.versions[i + 1] || null;
        // 같은 사실(예: 제헌절)이 이웃 판본에서는 어떤 문구였는지
        const fact = (version.facts || []).find((f) => f.quote === citation.quote);
        const sameFact = (v) => (v && fact ? ((v.facts || []).find((f) => f.key === fact.key) || null) : null);
        return { law, article: a, version, prev, next, fact,
          prevQuote: prev ? (fact ? (sameFact(prev) || {}).quote || null : prev.text) : null,
          nextQuote: next ? (fact ? (sameFact(next) || {}).quote || null : next.text) : null,
          prevAnswer: prev && fact ? (sameFact(prev) || {}).answer || null : null,
          nextAnswer: next && fact ? (sameFact(next) || {}).answer || null : null };
      }
    }
    return { law: null, article: null, version: null, prev: null, next: null, fact: null, prevQuote: null, nextQuote: null };
  }

  return { mode: cfg.mode, ask, laws, articles, describeCitation, ApiError, CHECK_TYPES };
}

/* 법령 서비스: config.js 설정을 따른다 */
const LawAPI = createAPI(Object.assign({ dataUrl: "./data/laws.json" }, window.LAWCHECK_CONFIG || {}));
/* 기업용(가상 B사): 지금은 예시 파일만 사용. 서버가 생기면 window.LAWCHECK_BIZ_CONFIG로 같은 방식 연결 */
const BizAPI = createAPI(Object.assign({ dataUrl: "./data/company.json", mode: "mock", defaultDate: "today" }, window.LAWCHECK_BIZ_CONFIG || {}));
