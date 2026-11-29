"use strict";

/*
 * LawCheck 프론트엔드 프로토타입
 * - 화면 전환: 클릭한 지점에서 원형으로 펼쳐지는 전환 (Web Animations API)
 * - 질의 화면: createAsk()로 만든 같은 엔진을 법령(LawAPI)과 기업 규정(BizAPI)에 각각 붙인다.
 *   화면은 판정하지 않고, api.js가 돌려준 RunResult를 그대로 그린다.
 */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const Asks = {};   // 화면 이름 → 질의 화면 인스턴스

/* ------------------------------------------------------------------ */
/* 공통 문구 도우미                                                     */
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
const todayKST = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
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
const el = (tag, props, ...children) => {
  const node = Object.assign(document.createElement(tag), props || {});
  node.append(...children.filter((c) => c != null && c !== ""));
  return node;
};

const CHECK_LABELS = {
  "REQUEST/SCOPE": "요청 범위", QUERY_REQUIREMENT_COVERAGE: "질의 요건 충족", EVIDENCE_RESOLUTION: "근거 확정",
  SOURCE_INTEGRITY: "원문 무결성", TEMPORAL: "시점 일치", CLAIM_SUPPORT: "주장 근거",
  CLAIM_COVERAGE: "주장 포괄", QUESTION_COMPLETENESS: "질문 완결성", APPLICABILITY_SCOPE: "적용 범위",
};

function reasonsFor(term, extraForUnresolved) {
  return {
    QUESTION_REQUIREMENTS_UNRESOLVED: {
      title: "이 질문에는 답할 근거를 찾지 못했어요.",
      body: extraForUnresolved || `공개 승인된 ${term}에서 근거를 찾은 질문에만 답합니다. 어떤 ${term}의 어떤 내용이 궁금한지, 언제 기준인지 함께 적어 주세요.`,
      reason: `질문에서 ${term}이나 조항을 특정하지 못했어요.` },
    DATE_UNRESOLVED: {
      title: "어느 날짜 기준인지 알려 주세요.",
      body: "같은 질문이라도 날짜에 따라 근거 조문이 달라질 수 있어요. 기준일 칸에 날짜를 넣거나, 질문에 날짜를 적어 주세요.",
      reason: "기준일을 정할 수 없어요." },
    DATE_ROLE_AMBIGUOUS: {
      title: "질문에 날짜가 여러 개예요.",
      body: "어느 날짜를 기준으로 볼지 기준일 칸에 하나를 넣어 다시 물어봐 주세요.",
      reason: "질문 속 날짜 중 무엇이 기준인지 정할 수 없어요." },
    NO_SUPPORTED_EVIDENCE: {
      title: "그 날짜에는 답할 근거가 없어요.",
      body: "선택한 기준일의 판본에서 이 내용의 근거를 찾지 못했어요. 그때는 해당 내용이 없었거나, 공개된 기준일 범위 밖일 수 있어요. 오른쪽의 범위를 확인하고 다시 물어보세요.",
      reason: "선택한 기준일에 공개된 근거가 없어요." },
    TEMPORAL_MISMATCH: {
      title: "기준일과 맞지 않는 판본을 인용해 답을 막았어요.",
      body: "그날 시행 중이던 조문으로 다시 확인해야 해요. 기준일을 확인하고 다시 물어보세요.",
      reason: "기준일과 인용한 판본이 맞지 않아요." },
    EVIDENCE_WITHDRAWN: {
      title: "근거가 공개 중지돼 답변을 숨겼어요.",
      body: "당시에는 통과한 답변이지만 지금은 근거 공개가 중지됐어요. 판정 기록은 보존돼요.",
      reason: "근거가 공개 중지됐어요." },
    RETRIEVAL_UNAVAILABLE: {
      title: "근거 조회가 잠시 실패했어요.",
      body: "잠시 후 같은 질문을 다시 보내 주세요.",
      reason: "근거 조회 서비스에 연결하지 못했어요." },
    _default: { title: "이 질문에는 지금 답을 보여 드릴 수 없어요.", body: "판정 사유를 확인하고 질문이나 기준일을 바꿔 다시 물어보세요.", reason: "" },
  };
}

/* ------------------------------------------------------------------ */
/* 화면 전환                                                           */
/* ------------------------------------------------------------------ */
const Router = (() => {
  const main = $("#views");
  const header = $("#site-header");
  const views = new Map($$(".view", main).map((v) => [v.dataset.view, v]));
  let current = "home";
  let busy = false;
  let lastPointer = { x: 0, y: 0, t: 0 };

  document.addEventListener("pointerdown", (e) => {
    lastPointer = { x: e.clientX, y: e.clientY, t: performance.now() };
  }, true);

  const modeOf = (target) => (views.get(target) && views.get(target).dataset.mode) || "law";

  function markNav(target, root = header) {
    root.dataset.mode = modeOf(target);
    $$("[data-nav]", root).forEach((n) => {
      if (n.dataset.nav === target) n.setAttribute("aria-current", "page");
      else n.removeAttribute("aria-current");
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
    views.forEach((v, name) => { v.hidden = name !== target; });
    current = target;
    markNav(target);
    window.scrollTo(0, 0);
  }

  function go(target, event, trigger, after) {
    if (!views.has(target) || busy) return;
    if (target === current) { if (after) after(); return; }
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

    const overlay = el("div", { className: "reveal" });
    overlay.setAttribute("aria-hidden", "true");
    const wave = el("div", { className: "reveal-wave" });
    if (modeOf(target) === "biz") wave.style.background = "var(--biz)";
    const sheet = el("div", { className: "reveal-sheet" });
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
      views.forEach((v, name) => { v.hidden = name !== target; });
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
/* 공통: data-go 버튼 (data-question이 있으면 그 화면의 질문으로 바로 실행) */
/* ------------------------------------------------------------------ */
document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-go]");
  if (!btn) return;
  e.preventDefault();
  const target = btn.dataset.go;
  const ask = Asks[target];
  const preset = btn.dataset.question && ask;
  if (preset) ask.fill(btn.dataset.question, btn.dataset.date || "");
  Router.go(target, e, btn, preset ? () => ask.run() : null);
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
    Asks.ask.fill(q, $("#home-d").value);
    Router.go("ask", null, e.submitter || $("#home-form .qb-submit"), () => Asks.ask.run());
  });
})();

/* ------------------------------------------------------------------ */
/* 목록 선택 (법령 / 규정) · 키보드: ↑↓ Enter Space Esc                */
/* ------------------------------------------------------------------ */
function createPicker(root, prefix) {
  const picker = $('[data-role="law-picker"]', root);
  const btn = $('[data-role="law-btn"]', root);
  const list = $('[data-role="law-list"]', root);
  const label = $('[data-role="law-label"]', root);
  list.id = prefix + "-list";
  btn.setAttribute("aria-controls", list.id);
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

  function setLaws(laws, term) {
    const items = [{ law_id: "", title: "질문에서 찾기", note: `질문 속 ${term} 이름이나 주제로 찾아요`, status: "auto" }]
      .concat(laws.map((l) => ({
        law_id: l.law_id, title: l.title, status: l.status,
        note: l.status === "pending" ? "공개 준비 중이에요" : [scopeText(l), "기준일 " + coverageText(l)].filter(Boolean).join(" · "),
      })));
    list.replaceChildren(...items.map((it, i) => {
      const li = el("li", { id: `${prefix}-opt-${i}` });
      li.setAttribute("role", "option");
      li.dataset.value = it.law_id;
      li.dataset.title = it.title;
      li.setAttribute("aria-selected", String(i === 0));
      if (it.status === "pending") li.setAttribute("aria-disabled", "true");
      const title = el("span", { className: "opt-title", textContent: it.title });
      if (it.status === "demo") title.append(el("span", { className: "tag", textContent: "시연용" }));
      li.append(title, el("span", { className: "opt-note", textContent: it.note }));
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
    if (!list.hidden && !picker.contains(e.target)) close(false);
  });

  return {
    setLaws,
    selectedId: () => { const o = options.find((x) => x.getAttribute("aria-selected") === "true"); return o ? o.dataset.value : ""; },
    reset: () => select(0, true),
    onChange: (fn) => { onChange = fn; },
  };
}

/* ------------------------------------------------------------------ */
/* 질의 화면 (법령 / 기업 규정 공용)                                    */
/* ------------------------------------------------------------------ */
function createAsk(mount, opt) {
  // 템플릿 복제 + 문구 채우기
  const tpl = $("#ask-template").innerHTML;
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  mount.innerHTML = tpl
    .replaceAll("{{term}}", esc(opt.term)).replaceAll("{{unit}}", esc(opt.unit))
    .replaceAll("{{placeholder}}", esc(opt.placeholder)).replaceAll("{{initial}}", esc(opt.initial))
    .replaceAll("{{initialDate}}", esc(opt.initialDate)).replaceAll("{{disclaimer}}", esc(opt.disclaimer));
  const R = (role) => $(`[data-role="${role}"]`, mount);
  $$("[data-role]", mount).forEach((n) => { if (!n.id) n.id = `${opt.prefix}-${n.dataset.role}`; });

  const api = opt.api;
  const REASONS = reasonsFor(opt.term, opt.unresolvedBody);
  const picker = createPicker(mount, opt.prefix + "-law");
  const form = R("form");
  const qInput = R("q");
  const dInput = R("d");
  const submitBtn = R("submit");
  const submitLabel = R("submit-label");
  const fieldError = R("error");
  const notice = R("edited-notice");
  const boxes = { empty: R("result-empty"), loading: R("result-loading"), pass: R("result-pass"), review: R("result-review"), error: R("result-error") };
  const steps = $$("li", R("progress"));
  const compareLink = R("compare-link");
  if (opt.compareView) compareLink.dataset.go = opt.compareView; else compareLink.hidden = true;

  let phase = "idle";          // idle | loading | answered | edited
  let seq = 0;
  let stepTimers = [];

  function show(name) {
    Object.entries(boxes).forEach(([k, b]) => { b.hidden = k !== name; b.classList.remove("is-stale"); });
  }
  function setField(box, name, value) {
    $$(`[data-field="${name}"]`, box).forEach((n) => { n.textContent = value == null ? "" : value; });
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
    const b = el("button", { type: "button", className: "suggestion" },
      el("span", null, el("b", { textContent: s.q }), el("i", { textContent: s.meta })));
    b.insertAdjacentHTML("beforeend", '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 5l7 7-7 7"/></svg>');
    b.addEventListener("click", onClick);
    return b;
  }

  /* ---------- 결과 그리기 ---------- */
  async function renderPass(run, request) {
    const box = boxes.pass;
    const c = run.citations[0];
    const info = await api.describeCitation(c);
    setField(box, "asked", request.question);
    setField(box, "title", run.final_answer);
    setField(box, "law", info.law ? info.law.title : `인용 ${opt.unit}`);
    setField(box, "article", info.article ? info.article.label + (info.article.topic && opt.showTopic ? ` (${info.article.topic})` : "") : c.article_version_id);
    setField(box, "quote", c.quote);
    setField(box, "eff", c.effective_date ? `시행 ${fmtDate(c.effective_date)}` : "");
    setField(box, "snap", run.provenance && run.provenance.snapshot_id);
    setField(box, "run", run.run_id);
    setField(box, "date", fmtDate(run.reference_date || request.reference_date) || "질문에서 찾음");
    const promul = info.version && info.version.promulgation ? " · " + info.version.promulgation.replace(/\s*\(.*\)$/, "") : "";
    setField(box, "version", (c.effective_date ? `${fmtDate(c.effective_date)} 시행` : c.article_version_id) + promul);
    const link = $('[data-field="official"]', box);
    link.hidden = !c.source_url;
    if (c.source_url) { link.href = c.source_url; link.textContent = "국가법령정보센터 원문 ↗"; }

    let note = "";
    if (info.fact && info.fact.general && (info.prev || info.next)) {
      // 목록형 답(예: 국경일 종류)은 조문 전체 대신 답이 같은지만 알려 준다
      const other = info.prev ? info.prevAnswer : info.nextAnswer;
      const edge = info.prev ? `${fmtDate(dayBefore(info.version.interval.effective_start))}까지의 이전 판본` : `${fmtDate(info.next.interval.effective_start)}부터의 새 판본`;
      note = other === run.final_answer ? `${edge}도 내용은 같고 표기만 달라요.` : `${edge}에서는 「${other || "해당 내용 없음"}」이었어요.`;
    } else if (info.prev) {
      const until = fmtDate(dayBefore(info.version.interval.effective_start));
      note = !info.prevQuote ? `${until}까지의 이전 판본에는 이 내용이 없었어요.`
        : info.prevQuote === c.quote ? `${until}까지의 이전 판본도 문구가 같아요.`
        : `${until}까지는 이전 판본 「${info.prevQuote}」이 근거였어요.`;
    } else if (info.next) {
      const from = fmtDate(info.next.interval.effective_start);
      note = !info.nextQuote ? `${from}부터의 새 판본에는 이 내용이 없어요.`
        : info.nextQuote === c.quote ? `${from}부터의 새 판본도 문구가 같아요.`
        : `${from}부터는 새 판본 「${info.nextQuote}」이 근거가 돼요.`;
    }
    setField(box, "note", note);
    $(".aside-note", box).hidden = !note;

    const checks = run.checks || [];
    R("check-count").textContent = `${checks.filter((k) => k.result === "PASS").length} / ${checks.length}`;
    R("checklist").replaceChildren(...checks.map((k) => {
      const li = el("li", { textContent: CHECK_LABELS[k.check_type] || k.check_type });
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
    const copy = REASONS[code] || REASONS._default;
    const status = R("review-status");
    status.classList.remove("status-review", "status-block", "status-error");
    if (run.verdict === "BLOCK") { status.classList.add("status-block"); R("review-status-text").textContent = "차단 · 답변 비공개"; }
    else if (run.verdict === "PASS") { status.classList.add("status-error"); R("review-status-text").textContent = "현재 공개 보류"; }
    else { status.classList.add("status-review"); R("review-status-text").textContent = "검토 필요 · 답변 보류"; }
    R("review-verdict").textContent = run.verdict || "";
    setField(box, "asked", request.question);
    setField(box, "title", copy.title);
    setField(box, "body", copy.body);
    setField(box, "code", code || "—");
    setField(box, "reason", copy.reason);

    const options = run.clarification && run.clarification.options;
    R("suggestions").replaceChildren(...(options && options.length
      ? options.map((o) => suggestionButton({ q: `${o.role} · ${o.date}`, meta: "이 날짜를 기준으로 다시 확인" },
          () => send({ question: request.question, clarification_response: { parent_run_id: run.run_id, clarification_id: run.clarification.clarification_id, option_id: o.option_id } })))
      : opt.suggestions.map((s) => suggestionButton(s, () => { fill(s.q, s.d); run_(); }))));
    show("review");
    enter(box);
  }

  function renderError(err, request) {
    const box = boxes.error;
    R("error-code").textContent = err && err.status ? "HTTP " + err.status : "";
    R("error-title").textContent = err && err.status === 401 ? "실행 토큰을 확인해 주세요." :
      err && err.status === 403 ? "이 실행에 접근할 권한이 없어요." : "요청을 처리하지 못했어요.";
    R("error-body").textContent = (err && err.message) || "연결을 확인한 뒤 다시 시도해 주세요.";
    R("error-retry").onclick = () => send(request);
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
  async function send(request) {
    const mine = ++seq;
    phase = "loading";
    stepTimers.forEach(clearTimeout);
    fieldError.hidden = true;
    notice.hidden = true;
    submitBtn.disabled = true;
    submitLabel.textContent = "확인 중";
    const d = fmtDate(request.reference_date);
    R("loading-title").textContent = (d ? d + " 기준으로 " : "") + "근거를 확인하고 있어요";
    setStep(0);
    show("loading");
    stepTimers = [setTimeout(() => setStep(1), 650), setTimeout(() => setStep(2), 1300)];

    let result, failure;
    try { result = await api.ask(request); } catch (err) { failure = err; }
    if (mine !== seq) return;
    stepTimers.forEach(clearTimeout);
    phase = "answered";
    submitBtn.disabled = false;
    submitLabel.textContent = "질문하기";
    if (failure) renderError(failure, request);
    else await render(result, request);
  }

  function run_() {
    if (phase === "loading") return;
    const question = qInput.value.trim();
    if (!question) { fieldError.hidden = false; qInput.focus(); return; }
    const request = { question };
    if (dInput.value) request.reference_date = dInput.value;
    const lawId = picker.selectedId();
    if (lawId) request.law_ids = [lawId];
    send(request);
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
    picker.reset();
    markEdited();
  }

  form.addEventListener("submit", (e) => { e.preventDefault(); run_(); });
  qInput.addEventListener("input", markEdited);
  dInput.addEventListener("input", markEdited);
  picker.onChange(markEdited);

  R("copy-answer").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const box = boxes.pass;
    const text = `${$('[data-field="title"]', box).textContent}\n근거: ${$('[data-field="law"]', box).textContent} ${$('[data-field="article"]', box).textContent} — ${$('[data-field="quote"]', box).textContent}`;
    try { await navigator.clipboard.writeText(text); btn.textContent = "복사됨"; }
    catch { btn.textContent = "복사할 수 없어요"; }
    setTimeout(() => { btn.textContent = "답변 복사"; }, 1500);
  });

  async function loadCatalog() {
    let laws = [];
    try { laws = await api.laws(); }
    catch (err) {
      R("coverage-list").replaceChildren(el("p", { className: "empty-note", textContent: err.message }));
      return [];
    }
    picker.setLaws(laws, opt.term);
    R("coverage-list").replaceChildren(...laws.filter((l) => l.status !== "pending").map((l) => {
      const dt = el("dt", { textContent: l.title + " " });
      if (l.status === "demo") dt.append(el("small", { textContent: "시연용" }));
      return el("div", null, dt, el("dd", { textContent: [scopeText(l), "기준일 " + coverageText(l)].filter(Boolean).join(" · ") }));
    }));
    return laws;
  }

  return { run: run_, fill, markEdited, loadCatalog };
}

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

  /* 여러 줄 조문(각 호)은 줄마다 비교한다 */
  function compareTexts(a, b) {
    const la = a.split("\n"), lb = b.split("\n");
    const multi = la.length > 1 || lb.length > 1;
    const oldP = el("p", { className: "cmp-text" + (multi ? " cmp-multi" : "") });
    const newP = el("p", { className: "cmp-text" + (multi ? " cmp-multi" : "") });
    const changes = [];
    for (let i = 0; i < Math.max(la.length, lb.length); i++) {
      const x = la[i] || "", y = lb[i] || "";
      const d = wordDiff(x, y);
      const line = (pre, mid, post, tag) => {
        const s = el("span", { className: "cmp-line" }, pre);
        if (mid) s.append(el(tag, { textContent: mid }));
        s.append(post);
        return s;
      };
      oldP.append(line(d.pre, d.oldMid, d.post, "del"));
      newP.append(line(d.pre, d.newMid, d.post, "ins"));
      if (x !== y) changes.push({ from: x, to: y, oldMid: d.oldMid, newMid: d.newMid });
    }
    return { oldP, newP, changes };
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
    vs.slice(1).forEach((v, k) => {
      const l = Object.assign(document.createElement("span"), { className: "tl-mark-label" + (vs.length > 2 && k % 2 === 0 ? " is-low" : ""), textContent: vs.length > 2 ? fmtDate(v.interval.effective_start) : `${fmtDate(v.interval.effective_start)} 개정 시행` });
      l.style.left = pos(v.interval.effective_start) + "%";
      labels.append(l);
    });
    labels.append(Object.assign(document.createElement("span"), { textContent: law.coverage && law.coverage.to ? fmtDate(law.coverage.to) : "계속 시행" }));
    tl.append(bar, labels);

    // 나란히 비교 (판본이 셋 이상이면 비교할 두 판본을 고른다)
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
    const note = document.createElement("section");
    note.className = "aside-note";
    const noteText = el("p");
    note.append(el("span", { className: "note-line" }), noteText);
    note.firstChild.setAttribute("aria-hidden", "true");

    function showPair(i) {
      const a = vs[i - 1], b = vs[i];
      const cmp = compareTexts(a.text, b.text);
      cols.replaceChildren(col(i === vs.length - 1 ? "이전 시행본" : "앞 시행본", a, cmp.oldP),
        col(i === vs.length - 1 ? "현행 시행본" : "다음 시행본", b, cmp.newP));
      const when = `${fmtDate(b.interval.effective_start)}부터 시행`;
      if (!cmp.changes.length) {
        noteText.textContent = `이 조문의 문구는 바뀌지 않았어요. 법률의 다른 부분이 개정되면서 ${when}되는 새 판본이 나왔어요. 기준일에 맞는 판본을 인용해요.`;
      } else {
        const ex = cmp.changes.find((c) => c.oldMid || c.newMid) || cmp.changes[0];
        const what = ex.oldMid && ex.newMid ? `「${ex.oldMid}」 → 「${ex.newMid}」` : ex.newMid ? `「${ex.newMid}」 추가` : `「${ex.oldMid}」 삭제`;
        noteText.textContent = `바뀐 줄 ${cmp.changes.length}개 (예: ${what}) · ${when}. 기준일이 그 전이면 앞 판본을 인용해요.`;
      }
      $$(".pair-btn", sec).forEach((btn) => btn.setAttribute("aria-pressed", String(Number(btn.dataset.pair) === i)));
    }

    const parts = [tl];
    if (vs.length > 2) {
      const pairs = el("div", { className: "segmented pair-picker" });
      pairs.setAttribute("role", "group");
      pairs.setAttribute("aria-label", "비교할 두 판본");
      for (let i = 1; i < vs.length; i++) {
        const btn = el("button", { type: "button", className: "pair-btn", textContent: `${vs[i - 1].interval.effective_start.slice(0, 4)} → ${vs[i].interval.effective_start.slice(0, 4)}` });
        btn.dataset.pair = String(i);
        btn.addEventListener("click", () => showPair(i));
        pairs.append(btn);
      }
      parts.push(el("div", { className: "pair-row" }, el("span", { className: "fine", textContent: "비교할 판본" }), pairs));
    }
    parts.push(cols, note);
    sec.append(...parts);
    showPair(vs.length - 1);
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
/* 시작                                                                */
/* ------------------------------------------------------------------ */
Asks.ask = createAsk($('[data-ask-mount="law"]'), {
  api: LawAPI, prefix: "ask", term: "법령", unit: "조문", compareView: "compare",
  placeholder: "법령에 대해 물어보세요",
  initial: "2014년 12월 30일 기준 국경일에 관한 법률 제2조에서 제헌절은 몇 월 며칠인가요?",
  initialDate: "2014-12-30",
  disclaimer: "법률 자문이 아닌 정보 제공용 답변입니다.",
  suggestions: [
    { q: "2014년 12월 30일 기준 국경일에 관한 법률 제2조에서 제헌절은 몇 월 며칠인가요?", d: "2014-12-30", meta: "국경일에 관한 법률 · 기준일 2014. 12. 30." },
    { q: "2014년 11월 19일 기준 아동복지법상 어린이날은 언제인가요?", d: "2014-11-19", meta: "아동복지법 제6조 · 기준일 2014. 11. 19." },
    { q: "2013년 10월 31일 기준 장애인의 날은 언제인가요?", d: "2013-10-31", meta: "장애인복지법 제14조 · 기준일 2013. 10. 31." },
  ],
});

Asks["biz-ask"] = createAsk($('[data-ask-mount="biz"]'), {
  api: BizAPI, prefix: "biz", term: "규정", unit: "조항", compareView: null, showTopic: true,
  placeholder: "회사 규정에 대해 물어보세요",
  initial: "재택근무 일주일에 몇 번까지 가능해요?",
  initialDate: todayKST(),
  disclaimer: "규정 해석이 애매하면 인사팀에 확인하세요. 이름·사번은 기록하지 않아요.",
  unresolvedBody: "승인된 회사 규정에서 근거를 찾지 못했어요. 이 내용은 인사팀에 문의해 주세요. 이 질문은 관리자 리포트의 '규정에 근거가 없는 질문'에 이름 없이 집계돼요.",
  suggestions: [
    { q: "재택근무 일주일에 몇 번까지 가능해요?", d: todayKST(), meta: "재택근무 운영 규정 · 오늘 기준" },
    { q: "2026년 6월 1일 기준 연차는 며칠 전까지 신청해야 했나요?", d: "2026-06-01", meta: "취업규칙 · 기준일 2026. 6. 1." },
    { q: "부산 출장 숙박비 한도 얼마예요?", d: todayKST(), meta: "출장비 규정 · 오늘 기준" },
  ],
});

(async () => {
  $("#data-mode").textContent = LawAPI.mode === "server" ? "법령 데이터: 검증 서버" : "법령 데이터: 팀 수집 자료 변환본(data/laws.json) · 기업용: 시연용 예시";
  const laws = await Asks.ask.loadCatalog();
  $("#home-laws").replaceChildren(...laws.map((l) => {
    const name = el("strong", { textContent: l.title + " " });
    if (l.status === "demo") name.append(el("small", { textContent: "시연용" }));
    const left = el("div", { className: "law-name" }, name, scopeText(l) ? el("span", { className: "law-scope", textContent: scopeText(l) }) : null);
    return el("div", { className: "law-row" + (l.status === "pending" ? " is-muted" : "") + (l.status === "demo" ? " is-demo" : "") },
      left, el("span", { textContent: coverageText(l) }));
  }));
  await Asks["biz-ask"].loadCatalog();
  Compare.load();
  if (Asks[Router.current]) Asks[Router.current].run();
})();
