"use strict";

/*
 * LawCheck 프론트엔드 프로토타입
 * - 화면 전환: 클릭한 지점에서 원형으로 펼쳐지는 전환 (Web Animations API)
 * - 법령 질의: LawAPI(api.js)가 돌려준 RunResult를 그대로 그린다.
 *   판정은 하지 않는다. 데이터 출처(예시 파일 / 검증 서버)는 config.js에서 바꾼다.
 */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/* ------------------------------------------------------------------ */
/* 화면 전환                                                           */
/* ------------------------------------------------------------------ */
const Router = (() => {
  const main = $("#views");
  const header = $("#site-header");
  const views = new Map($$(".view", main).map((el) => [el.dataset.view, el]));
  let current = "home";
  let busy = false;
  let lastPointer = { x: 0, y: 0, t: 0 };

  document.addEventListener("pointerdown", (e) => {
    lastPointer = { x: e.clientX, y: e.clientY, t: performance.now() };
  }, true);

  function markNav(target, root = header) {
    $$("[data-nav]", root).forEach((el) => {
      if (el.dataset.nav === target) el.setAttribute("aria-current", "page");
      else el.removeAttribute("aria-current");
    });
  }

  function originFrom(event, trigger) {
    if (event && (event.clientX || event.clientY)) return { x: event.clientX, y: event.clientY };
    if (performance.now() - lastPointer.t < 600) return { x: lastPointer.x, y: lastPointer.y };
    if (trigger && trigger.getBoundingClientRect) {
      const r = trigger.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return { x: innerWidth / 2, y: innerHeight / 2 };
  }

  function showInstant(target) {
    views.forEach((el, name) => { el.hidden = name !== target; });
    current = target;
    markNav(target);
    window.scrollTo(0, 0);
  }

  function go(target, event, trigger, after) {
    if (!views.has(target) || busy) return;
    if (target === current) {
      if (after) after();
      return;
    }
    try { history.pushState({ view: target }, "", "#" + target); } catch (err) { /* 일부 환경에서는 기록 변경이 막혀 있음 */ }
    if (reduceMotion.matches || !Element.prototype.animate) {
      showInstant(target);
      if (after) after();
      return;
    }

    busy = true;
    const { x, y } = originFrom(event, trigger);
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const from = `circle(0px at ${x}px ${y}px)`;
    const to = `circle(${radius}px at ${x}px ${y}px)`;
    const view = views.get(target);
    const placeholder = document.createComment("view");

    const overlay = document.createElement("div");
    overlay.className = "reveal";
    overlay.setAttribute("aria-hidden", "true");
    const wave = document.createElement("div");
    wave.className = "reveal-wave";
    const sheet = document.createElement("div");
    sheet.className = "reveal-sheet";
    const headerCopy = header.cloneNode(true);
    headerCopy.removeAttribute("id");
    markNav(target, headerCopy);

    view.replaceWith(placeholder);
    view.hidden = false;
    sheet.append(headerCopy, view);
    overlay.append(wave, sheet);
    document.body.append(overlay);

    const easing = "cubic-bezier(0.7, 0, 0.3, 1)";
    wave.animate([{ clipPath: from }, { clipPath: to }], { duration: 560, easing, fill: "both" });
    const sheetAnim = sheet.animate([{ clipPath: from }, { clipPath: to }], { duration: 660, delay: 110, easing, fill: "both" });
    view.animate([{ opacity: 0, transform: "translateY(24px)" }, { opacity: 1, transform: "none" }],
      { duration: 520, delay: 300, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "backwards" });

    sheetAnim.finished.then(() => {
      placeholder.replaceWith(view);
      views.forEach((el, name) => { el.hidden = name !== target; });
      current = target;
      markNav(target);
      window.scrollTo(0, 0);
      overlay.remove();
      busy = false;
      if (after) after();
    });
  }

  function fromLocation(e) {
    const target = (e && e.state && e.state.view) || location.hash.slice(1) || "home";
    if (views.has(target) && target !== current && !busy) showInstant(target);
  }
  window.addEventListener("popstate", fromLocation);
  window.addEventListener("hashchange", fromLocation);

  const initial = location.hash.slice(1);
  showInstant(views.has(initial) ? initial : "home");
  try { history.replaceState({ view: current }, "", location.hash || "#home"); } catch (err) { /* 무시 */ }

  return { go, get current() { return current; } };
})();

/* ------------------------------------------------------------------ */
/* 공통: data-go 버튼                                                  */
/* ------------------------------------------------------------------ */
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-go]");
  if (!el) return;
  e.preventDefault();
  const preset = el.dataset.question ? { q: el.dataset.question, d: el.dataset.date || "" } : null;
  if (preset) Ask.fill(preset.q, preset.d);
  Router.go(el.dataset.go, e, el, preset ? () => Ask.run() : null);
});

/* ------------------------------------------------------------------ */
/* 홈: 기준일 데모 · 검색창                                            */
/* ------------------------------------------------------------------ */
(() => {
  const demo = {
    v1: { caption: "기준일 2022. 6. 1.의 답", value: "100만 원", quote: "“지원금의 상한은 100만 원으로 한다.”", meta: "근거 v1 · 2022. 1. 1. ~ 2022. 12. 31. 시행" },
    v2: { caption: "기준일 2023. 1. 1.의 답", value: "200만 원", quote: "“지원금의 상한은 200만 원으로 한다.”", meta: "근거 v2 · 2023. 1. 1. 부터 시행" },
  };
  $$("[data-demo]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const d = demo[btn.dataset.demo];
      $$("[data-demo]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      $("#demo-caption").textContent = d.caption;
      $("#demo-value").textContent = d.value;
      $("#demo-value").classList.toggle("is-changed", btn.dataset.demo === "v2");
      $("#demo-quote").textContent = d.quote;
      $("#demo-meta").textContent = d.meta;
    });
  });

  $("#home-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = $("#home-q").value.trim() || $("#home-q").placeholder;
    Ask.fill(q, $("#home-d").value);
    Router.go("ask", null, e.submitter || $("#home-form .qb-submit"), () => Ask.run());
  });
})();

/* ------------------------------------------------------------------ */
/* 화면 문구                                                           */
/* ------------------------------------------------------------------ */
const fmtDate = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
  return m ? `${m[1]}. ${Number(m[2])}. ${Number(m[3])}.` : "";
};
const dayBefore = (v) => {
  const d = new Date(v + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
const scopeText = (law) => {
  const s = law.scope || [];
  if (!s.length) return "";
  return s.length <= 2 ? s.join(", ") : `${s.slice(0, 2).join(", ")} 외 ${s.length - 2}개 조항`;
};
const coverageText = (law) => {
  if (law.coverageText) return law.coverageText;
  if (!law.coverage) return "공개 준비 중";
  return `${fmtDate(law.coverage.from)} ~ ${law.coverage.to ? fmtDate(law.coverage.to) : ""}`.trim();
};

const CHECK_LABELS = {
  "REQUEST/SCOPE": "요청 범위", QUERY_REQUIREMENT_COVERAGE: "질의 요건 충족", EVIDENCE_RESOLUTION: "근거 확정",
  SOURCE_INTEGRITY: "원문 무결성", TEMPORAL: "시점 일치", CLAIM_SUPPORT: "주장 근거",
  CLAIM_COVERAGE: "주장 포괄", QUESTION_COMPLETENESS: "질문 완결성", APPLICABILITY_SCOPE: "적용 범위",
};

const REASONS = {
  QUESTION_REQUIREMENTS_UNRESOLVED: {
    title: "이 질문에는 답할 근거를 찾지 못했어요.",
    body: "LawCheck는 공개 승인된 법령에서 근거를 찾은 질문에만 답합니다. 어떤 법의 어떤 내용이 궁금한지, 언제 기준인지 함께 적어 주세요.",
    reason: "질문에서 법령이나 조항을 특정하지 못했어요." },
  DATE_UNRESOLVED: {
    title: "어느 날짜 기준인지 알려 주세요.",
    body: "같은 질문이라도 날짜에 따라 근거 조문이 달라질 수 있어요. 기준일 칸에 날짜를 넣거나, 질문에 날짜를 적어 주세요.",
    reason: "기준일을 정할 수 없어요." },
  DATE_ROLE_AMBIGUOUS: {
    title: "질문에 날짜가 여러 개예요.",
    body: "어느 날짜를 기준으로 볼지 기준일 칸에 하나를 넣어 다시 물어봐 주세요.",
    reason: "질문 속 날짜 중 무엇이 기준인지 정할 수 없어요." },
  NO_SUPPORTED_EVIDENCE: {
    title: "그 날짜에는 답할 근거가 아직 없어요.",
    body: "선택한 기준일에 공개된 시행본이 없어요. 오른쪽의 지원 기간 안에서 날짜를 골라 다시 물어보세요.",
    reason: "선택한 기준일에 공개된 근거가 없어요." },
  TEMPORAL_MISMATCH: {
    title: "기준일과 맞지 않는 시행본을 인용해 답을 막았어요.",
    body: "그날 시행 중이던 조문으로 다시 확인해야 해요. 기준일을 확인하고 다시 물어보세요.",
    reason: "기준일과 인용한 시행본이 맞지 않아요." },
  EVIDENCE_WITHDRAWN: {
    title: "근거가 공개 중지돼 답변을 숨겼어요.",
    body: "당시에는 통과한 답변이지만 지금은 근거 공개가 중지됐어요. 판정 기록은 보존돼요.",
    reason: "근거가 공개 중지됐어요." },
  RETRIEVAL_UNAVAILABLE: {
    title: "근거 조회가 잠시 실패했어요.",
    body: "잠시 후 같은 질문을 다시 보내 주세요.",
    reason: "근거 조회 서비스에 연결하지 못했어요." },
};
const REASON_DEFAULT = { title: "이 질문에는 지금 답을 보여 드릴 수 없어요.", body: "판정 사유를 확인하고 질문이나 기준일을 바꿔 다시 물어보세요.", reason: "" };

/* ------------------------------------------------------------------ */
/* 법령 선택 리스트박스 (키보드: ↑↓ Enter Space Esc)                    */
/* ------------------------------------------------------------------ */
const Picker = (() => {
  const btn = $("#law-btn");
  const list = $("#law-list");
  const label = $("#law-label");
  let options = [];
  let active = -1;
  let onChange = () => {};

  const enabled = (i) => options[i] && options[i].getAttribute("aria-disabled") !== "true";
  function setActive(i) {
    options.forEach((o, j) => o.classList.toggle("is-active", j === i));
    active = i;
    if (options[i]) list.setAttribute("aria-activedescendant", options[i].id);
  }
  function open() {
    list.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    setActive(options.findIndex((o) => o.getAttribute("aria-selected") === "true"));
    list.focus();
  }
  function close(focusBtn) {
    list.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    if (focusBtn) btn.focus();
  }
  function select(i, silent) {
    if (!enabled(i)) return;
    options.forEach((o, j) => o.setAttribute("aria-selected", String(j === i)));
    label.textContent = options[i].dataset.title;
    if (!silent) onChange();
  }
  function move(step) {
    let i = active;
    for (let n = 0; n < options.length; n++) {
      i = (i + step + options.length) % options.length;
      if (enabled(i)) { setActive(i); return; }
    }
  }

  function setLaws(laws) {
    const items = [{ law_id: "", title: "질문에서 찾기", note: "질문 속 법령명을 자동으로 찾아요", status: "auto" }]
      .concat(laws.map((l) => ({
        law_id: l.law_id, title: l.title, status: l.status,
        note: l.status === "pending" ? "공개 준비 중이에요" : [scopeText(l), "기준일 " + coverageText(l)].filter(Boolean).join(" · "),
      })));
    list.replaceChildren(...items.map((it, i) => {
      const li = document.createElement("li");
      li.id = "law-opt-" + i;
      li.setAttribute("role", "option");
      li.dataset.value = it.law_id;
      li.dataset.title = it.title;
      li.setAttribute("aria-selected", String(i === 0));
      if (it.status === "pending") li.setAttribute("aria-disabled", "true");
      const title = Object.assign(document.createElement("span"), { className: "opt-title", textContent: it.title });
      if (it.status === "demo") title.append(Object.assign(document.createElement("span"), { className: "tag", textContent: "시연용" }));
      li.append(title, Object.assign(document.createElement("span"), { className: "opt-note", textContent: it.note }));
      li.addEventListener("click", () => { select(i); close(true); });
      li.addEventListener("mousemove", () => { if (enabled(i)) setActive(i); });
      return li;
    }));
    options = Array.from(list.children);
    select(0, true);
  }

  btn.addEventListener("click", () => (list.hidden ? open() : close(true)));
  btn.addEventListener("keydown", (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(); } });
  list.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(active); close(true); }
    else if (e.key === "Escape") { e.preventDefault(); close(true); }
    else if (e.key === "Tab") { close(false); }
  });
  document.addEventListener("pointerdown", (e) => {
    if (!list.hidden && !$("#law-picker").contains(e.target)) close(false);
  });

  return {
    setLaws,
    selectedId: () => { const o = options.find((x) => x.getAttribute("aria-selected") === "true"); return o ? o.dataset.value : ""; },
    reset: () => select(0, true),
    onChange: (fn) => { onChange = fn; },
  };
})();

/* ------------------------------------------------------------------ */
/* 법령 질의                                                           */
/* ------------------------------------------------------------------ */
const Ask = (() => {
  const form = $("#ask-form");
  const qInput = $("#ask-q");
  const dInput = $("#ask-d");
  const submitBtn = $("#ask-submit");
  const submitLabel = $("#ask-submit-label");
  const fieldError = $("#ask-error");
  const notice = $("#edited-notice");
  const boxes = { empty: $("#result-empty"), loading: $("#result-loading"), pass: $("#result-pass"), review: $("#result-review"), error: $("#result-error") };
  const steps = $$("#progress li");

  const SUGGESTIONS = [
    { q: "2014년 12월 30일 기준 국경일에 관한 법률 제2조에서 제헌절은 몇 월 며칠인가요?", d: "2014-12-30", meta: "국경일에 관한 법률 · 기준일 2014. 12. 30." },
    { q: "2022년 6월 1일 가상 A법의 지원금 상한은?", d: "2022-06-01", meta: "가상 A법 · 기준일 2022. 6. 1." },
    { q: "2023년 1월 1일 가상 A법의 지원금 상한은?", d: "2023-01-01", meta: "가상 A법 · 기준일 2023. 1. 1." },
  ];

  let phase = "idle";          // idle | loading | answered | edited
  let seq = 0;
  let stepTimers = [];
  let lastRequest = null;

  function show(name) {
    Object.entries(boxes).forEach(([k, el]) => { el.hidden = k !== name; el.classList.remove("is-stale"); });
  }
  function setField(box, name, value) {
    $$(`[data-field="${name}"]`, box).forEach((el) => { el.textContent = value == null ? "" : value; });
  }
  function enter(box) {
    box.classList.remove("is-entering");
    void box.offsetWidth;
    box.classList.add("is-entering");
  }
  function setStep(n) {
    steps.forEach((li, i) => {
      li.classList.toggle("is-done", i < n);
      li.classList.toggle("is-active", i === n);
      $("span", li).textContent = i < n ? "완료" : i === n ? "진행 중" : "대기";
    });
  }
  function suggestionButton(s, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "suggestion";
    const text = document.createElement("span");
    text.append(Object.assign(document.createElement("b"), { textContent: s.q }), Object.assign(document.createElement("i"), { textContent: s.meta }));
    b.append(text);
    b.insertAdjacentHTML("beforeend", '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 5l7 7-7 7"/></svg>');
    b.addEventListener("click", onClick);
    return b;
  }

  /* ---------- 결과 그리기 (app.js의 원래 공개 규칙과 동일) ---------- */
  async function renderPass(run, request) {
    const box = boxes.pass;
    const c = run.citations[0];
    const info = await LawAPI.describeCitation(c);
    setField(box, "asked", request.question);
    setField(box, "title", run.final_answer);
    setField(box, "law", info.law ? info.law.title : "인용 조문");
    setField(box, "article", info.article ? info.article.label : c.article_version_id);
    setField(box, "quote", c.quote);
    setField(box, "eff", c.effective_date ? `시행 ${fmtDate(c.effective_date)}` : "");
    setField(box, "snap", run.provenance && run.provenance.snapshot_id);
    setField(box, "run", run.run_id);
    setField(box, "date", fmtDate(run.reference_date || request.reference_date) || "질문에서 찾음");
    setField(box, "version", c.effective_date ? `${fmtDate(c.effective_date)} 시행` : c.article_version_id);
    const link = $('[data-field="official"]', box);
    link.hidden = !c.source_url;
    if (c.source_url) { link.href = c.source_url; link.textContent = "국가법령정보센터 원문 ↗"; }

    let note = "";
    if (info.prev) note = `${fmtDate(dayBefore(info.version.interval.effective_start))}까지는 이전 시행본 「${info.prev.text}」이 근거였어요.`;
    else if (info.next) note = `${fmtDate(info.next.interval.effective_start)}부터는 새 시행본 「${info.next.text}」이 근거가 돼요.`;
    setField(box, "note", note);
    $(".aside-note", box).hidden = !note;

    const checks = run.checks || [];
    const passed = checks.filter((k) => k.result === "PASS").length;
    $("#check-count").textContent = `${passed} / ${checks.length}`;
    $("#checklist").replaceChildren(...checks.map((k) => {
      const li = document.createElement("li");
      li.textContent = CHECK_LABELS[k.check_type] || k.check_type;
      if (k.result === "FAIL" || k.result === "ERROR") li.className = "is-fail";
      else if (k.result !== "PASS") li.className = "is-skip";
      return li;
    }));
    show("pass");
    enter(box);
  }

  function renderWithheld(run, request) {
    const box = boxes.review;
    const code = (run.reason_codes || [])[0] || "";
    const copy = REASONS[code] || REASON_DEFAULT;
    const status = $("#review-status");
    status.classList.remove("status-review", "status-block", "status-error");
    if (run.verdict === "BLOCK") { status.classList.add("status-block"); $("#review-status-text").textContent = "차단 · 답변 비공개"; }
    else if (run.verdict === "PASS") { status.classList.add("status-error"); $("#review-status-text").textContent = "현재 공개 보류"; }
    else { status.classList.add("status-review"); $("#review-status-text").textContent = "검토 필요 · 답변 보류"; }
    $("#review-verdict").textContent = run.verdict || "";
    setField(box, "asked", request.question);
    setField(box, "title", copy.title);
    setField(box, "body", copy.body);
    setField(box, "code", code || "—");
    setField(box, "reason", copy.reason);

    const sug = $("#suggestions");
    const options = run.clarification && run.clarification.options;
    if (options && options.length) {
      sug.replaceChildren(...options.map((o) => suggestionButton(
        { q: `${o.role} · ${o.date}`, meta: "이 날짜를 기준으로 다시 확인" },
        () => run_({ question: request.question, clarification_response: { parent_run_id: run.run_id, clarification_id: run.clarification.clarification_id, option_id: o.option_id } }))));
    } else {
      sug.replaceChildren(...SUGGESTIONS.map((s) => suggestionButton(s, () => { fill(s.q, s.d); run(); })));
    }
    show("review");
    enter(box);
  }

  function renderError(err, request) {
    const box = boxes.error;
    $("#error-code").textContent = err && err.status ? "HTTP " + err.status : "";
    $("#error-title").textContent = err && err.status === 401 ? "실행 토큰을 확인해 주세요." :
      err && err.status === 403 ? "이 실행에 접근할 권한이 없어요." : "요청을 처리하지 못했어요.";
    $("#error-body").textContent = (err && err.message) || "연결을 확인한 뒤 다시 시도해 주세요.";
    $("#error-retry").onclick = () => run_(request);
    show("error");
    enter(box);
  }

  function render(run, request) {
    if (run.run_status !== "COMPLETED") {
      return renderError({ message: run.run_status === "RUNNING" ? "검증이 아직 진행 중이에요. 잠시 후 다시 확인해 주세요." : "검증을 마치지 못했어요. 같은 질문을 다시 보내 주세요.", status: 0 }, request);
    }
    const publishable = run.interaction === "ANSWER" && run.verdict === "PASS" && run.release_allowed === true &&
      typeof run.final_answer === "string" && run.final_answer.trim() && Array.isArray(run.citations) && run.citations.length > 0;
    return publishable ? renderPass(run, request) : renderWithheld(run, request);
  }

  /* ---------- 요청 ---------- */
  async function run_(request) {
    const mine = ++seq;
    lastRequest = request;
    phase = "loading";
    stepTimers.forEach(clearTimeout);
    fieldError.hidden = true;
    notice.hidden = true;
    submitBtn.disabled = true;
    submitLabel.textContent = "확인 중";
    const d = fmtDate(request.reference_date);
    $("#loading-title").textContent = (d ? d + " 기준으로 " : "") + "근거를 확인하고 있어요";
    setStep(0);
    show("loading");
    stepTimers = [setTimeout(() => setStep(1), 650), setTimeout(() => setStep(2), 1300)];

    let result, failure;
    try { result = await LawAPI.ask(request); } catch (err) { failure = err; }
    if (mine !== seq) return;
    stepTimers.forEach(clearTimeout);
    phase = "answered";
    submitBtn.disabled = false;
    submitLabel.textContent = "질문하기";
    if (failure) renderError(failure, request);
    else await render(result, request);
  }

  function run() {
    if (phase === "loading") return;
    const question = qInput.value.trim();
    if (!question) { fieldError.hidden = false; qInput.focus(); return; }
    const request = { question };
    if (dInput.value) request.reference_date = dInput.value;
    const lawId = Picker.selectedId();
    if (lawId) request.law_ids = [lawId];
    run_(request);
  }

  function markEdited() {
    fieldError.hidden = true;
    if (phase !== "answered" && phase !== "edited") return;
    phase = "edited";
    notice.hidden = false;
    [boxes.pass, boxes.review, boxes.error].forEach((b) => b.classList.add("is-stale"));
  }

  function fill(q, d) {
    qInput.value = q;
    dInput.value = d || "";
    Picker.reset();
    markEdited();
  }

  form.addEventListener("submit", (e) => { e.preventDefault(); run(); });
  qInput.addEventListener("input", markEdited);
  dInput.addEventListener("input", markEdited);
  Picker.onChange(markEdited);

  $("#copy-answer").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const box = boxes.pass;
    const text = `${$('[data-field="title"]', box).textContent}\n근거: ${$('[data-field="law"]', box).textContent} ${$('[data-field="article"]', box).textContent} — ${$('[data-field="quote"]', box).textContent}`;
    try { await navigator.clipboard.writeText(text); btn.textContent = "복사됨"; }
    catch { btn.textContent = "복사할 수 없어요"; }
    setTimeout(() => { btn.textContent = "답변 복사"; }, 1500);
  });

  return { run, fill, markEdited };
})();

/* ------------------------------------------------------------------ */
/* 시행본 비교 (조항별 시행본 데이터로 그림)                            */
/* ------------------------------------------------------------------ */
const Compare = (() => {
  const tabsEl = $("#view-compare .tabs");
  const panelsEl = $("#cmp-panels");

  function wordDiff(a, b) {
    let p = 0;
    while (p < a.length && p < b.length && a[p] === b[p]) p++;
    let s = 0;
    while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
    // 단어 단위로 넓혀서 '1' 대신 '100만'처럼 보이게
    while (p > 0 && a[p - 1] !== " " && /[0-9가-힣A-Za-z]/.test(a[p - 1]) && (a.length - s > p || b.length - s > p) && /[0-9가-힣A-Za-z]/.test((a[p] || b[p] || ""))) p--;
    while (s > 0 && /[0-9가-힣A-Za-z]/.test(a[a.length - s] || "") && a[a.length - s] !== " " && /[0-9가-힣A-Za-z]/.test(a[a.length - s - 1] || b[b.length - s - 1] || "")) s--;
    return { pre: a.slice(0, p), oldMid: a.slice(p, a.length - s), newMid: b.slice(p, b.length - s), post: a.slice(a.length - s) };
  }

  function textWith(pre, mid, post, tag) {
    const p = document.createElement("p");
    p.className = "cmp-text";
    p.append(pre);
    if (mid) p.append(Object.assign(document.createElement(tag), { textContent: mid }));
    p.append(post);
    return p;
  }

  function panel(article, index) {
    const law = article.law;
    const vs = article.versions;
    const prev = vs[vs.length - 2];
    const cur = vs[vs.length - 1];
    const startDate = (law.coverage && law.coverage.from) || vs[0].interval.effective_start;
    const ms = (d) => Date.parse(d + "T00:00:00Z");
    let endDate = law.coverage && law.coverage.to;
    if (!endDate) endDate = new Date(ms(cur.interval.effective_start) + (ms(cur.interval.effective_start) - ms(startDate))).toISOString().slice(0, 10);
    const pos = (d) => Math.min(100, Math.max(0, ((ms(d) - ms(startDate)) / (ms(endDate) - ms(startDate))) * 100));

    const sec = document.createElement("section");
    sec.className = "cmp-panel";
    sec.id = "panel-" + article.article_id;
    sec.setAttribute("role", "tabpanel");
    sec.setAttribute("aria-labelledby", "tab-" + article.article_id);
    sec.hidden = index !== 0;

    // 시행 기간 막대
    const tl = document.createElement("div");
    tl.className = "timeline";
    const bar = document.createElement("div");
    bar.className = "timeline-bar";
    vs.forEach((v, i) => {
      const left = pos(v.interval.effective_start < startDate ? startDate : v.interval.effective_start);
      const right = v.interval.effective_end ? pos(v.interval.effective_end) : 100;
      const seg = document.createElement("span");
      seg.className = "tl-seg" + (i === vs.length - 1 ? " is-current" : "");
      seg.style.left = left + "%";
      seg.style.width = Math.max(0, right - left) + "%";
      bar.append(seg);
      if (i > 0) {
        const mark = document.createElement("span");
        mark.className = "tl-mark";
        mark.style.left = left + "%";
        bar.append(mark);
      }
    });
    const labels = document.createElement("div");
    labels.className = "timeline-labels";
    labels.append(Object.assign(document.createElement("span"), { textContent: fmtDate(startDate) }));
    vs.slice(1).forEach((v) => {
      const l = Object.assign(document.createElement("span"), { className: "tl-mark-label", textContent: `${fmtDate(v.interval.effective_start)} 개정 시행` });
      l.style.left = pos(v.interval.effective_start) + "%";
      labels.append(l);
    });
    labels.append(Object.assign(document.createElement("span"), { textContent: law.coverage && law.coverage.to ? fmtDate(law.coverage.to) : "계속 시행" }));
    tl.append(bar, labels);

    // 나란히 비교
    const diff = wordDiff(prev.text, cur.text);
    const cols = document.createElement("div");
    cols.className = "cmp-cols";
    const col = (title, v, textEl) => {
      const c = document.createElement("div");
      c.className = "cmp-col";
      const head = document.createElement("div");
      head.className = "cmp-head";
      const end = v.interval.effective_end ? fmtDate(dayBefore(v.interval.effective_end)) : "";
      head.append(Object.assign(document.createElement("strong"), { textContent: title }),
        Object.assign(document.createElement("span"), { textContent: `${fmtDate(v.interval.effective_start)} ~ ${end}`.trim() }));
      c.append(head, textEl, Object.assign(document.createElement("span"), { className: "cmp-meta", textContent: v.mst ? "MST " + v.mst : v.article_version_id }));
      return c;
    };
    cols.append(col("이전 시행본", prev, textWith(diff.pre, diff.oldMid, diff.post, "del")),
                col("현행 시행본", cur, textWith(diff.pre, diff.newMid, diff.post, "ins")));

    // 요약
    const note = document.createElement("section");
    note.className = "aside-note";
    note.innerHTML = '<span class="note-line" aria-hidden="true"></span>';
    const changed = diff.oldMid && diff.newMid ? `「${diff.oldMid}」 → 「${diff.newMid}」` : diff.newMid ? `「${diff.newMid}」 추가` : `「${diff.oldMid}」 삭제`;
    note.append(Object.assign(document.createElement("p"), { textContent: `바뀐 부분: ${changed} · ${fmtDate(cur.interval.effective_start)}부터 시행. 기준일이 그 전이면 이전 시행본을 인용해요.` }));

    sec.append(tl, cols, note);
    return sec;
  }

  function selectTab(tab) {
    $$('[role="tab"]', tabsEl).forEach((t) => {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    });
    tab.focus();
  }

  async function load() {
    let articles;
    try { articles = (await LawAPI.articles()).filter((a) => a.versions.length >= 2 && a.law); }
    catch (err) {
      panelsEl.replaceChildren(Object.assign(document.createElement("p"), { className: "empty-note", textContent: err.message }));
      return;
    }
    tabsEl.replaceChildren(...articles.map((a, i) => {
      const t = document.createElement("button");
      t.type = "button";
      t.id = "tab-" + a.article_id;
      t.setAttribute("role", "tab");
      t.setAttribute("aria-controls", "panel-" + a.article_id);
      t.setAttribute("aria-selected", String(i === 0));
      t.tabIndex = i === 0 ? 0 : -1;
      t.textContent = `${a.law.title} ${a.label} `;
      if (a.law.status === "demo") t.append(Object.assign(document.createElement("small"), { textContent: "시연용" }));
      return t;
    }));
    panelsEl.replaceChildren(...articles.map(panel));
    const tabs = $$('[role="tab"]', tabsEl);
    tabs.forEach((t, i) => {
      t.addEventListener("click", () => selectTab(t));
      t.addEventListener("keydown", (e) => {
        if (e.key === "ArrowRight") selectTab(tabs[(i + 1) % tabs.length]);
        if (e.key === "ArrowLeft") selectTab(tabs[(i - 1 + tabs.length) % tabs.length]);
      });
    });
  }
  return { load };
})();

/* ------------------------------------------------------------------ */
/* 시작: 법령 목록을 불러와 화면 곳곳에 채움                            */
/* ------------------------------------------------------------------ */
(async () => {
  $("#data-mode").textContent = LawAPI.mode === "server" ? "데이터: 검증 서버" : "데이터: 예시 파일(data/laws.json)";
  let laws = [];
  try { laws = await LawAPI.laws(); }
  catch (err) {
    $("#home-laws").replaceChildren(Object.assign(document.createElement("p"), { className: "empty-note", textContent: err.message }));
    $("#coverage-list").replaceChildren(Object.assign(document.createElement("p"), { className: "empty-note", textContent: err.message }));
  }
  Picker.setLaws(laws);

  $("#home-laws").replaceChildren(...laws.map((l) => {
    const row = document.createElement("div");
    row.className = "law-row" + (l.status === "pending" ? " is-muted" : "") + (l.status === "demo" ? " is-demo" : "");
    const name = Object.assign(document.createElement("strong"), { textContent: l.title + " " });
    if (l.status === "demo") name.append(Object.assign(document.createElement("small"), { textContent: "시연용" }));
    const left = document.createElement("div");
    left.className = "law-name";
    left.append(name);
    if (scopeText(l)) left.append(Object.assign(document.createElement("span"), { className: "law-scope", textContent: scopeText(l) }));
    row.append(left, Object.assign(document.createElement("span"), { textContent: coverageText(l) }));
    return row;
  }));

  $("#coverage-list").replaceChildren(...laws.filter((l) => l.status !== "pending").map((l) => {
    const div = document.createElement("div");
    const dt = Object.assign(document.createElement("dt"), { textContent: l.title + " " });
    if (l.status === "demo") dt.append(Object.assign(document.createElement("small"), { textContent: "시연용" }));
    div.append(dt, Object.assign(document.createElement("dd"), { textContent: [scopeText(l), "기준일 " + coverageText(l)].filter(Boolean).join(" · ") }));
    return div;
  }));

  Compare.load();
  if (Router.current === "ask") Ask.run();
})();
