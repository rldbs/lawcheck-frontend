"use strict";

/*
 * LawCheck 프론트엔드 프로토타입
 * - 화면 전환: 클릭한 지점에서 원형으로 펼쳐지는 전환 (Web Animations API)
 * - 법령 질의: 서버 판정(PASS / REVIEW)을 흉내 낸 로컬 규칙으로 결과 상태를 보여 줌
 *   ※ 실제 판정은 백엔드 검증 모듈이 하며, 프론트는 응답대로 그리기만 한다.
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
/* 법령 질의                                                           */
/* ------------------------------------------------------------------ */
const Ask = (() => {
  const form = $("#ask-form");
  const qInput = $("#ask-q");
  const dInput = $("#ask-d");
  const submitBtn = $("#ask-submit");
  const submitLabel = $("#ask-submit-label");
  const error = $("#ask-error");
  const notice = $("#edited-notice");
  const loading = $("#result-loading");
  const passBox = $("#result-pass");
  const reviewBox = $("#result-review");
  const steps = $$("#progress li");

  const CHECKS = ["요청 범위", "질의 요건 충족", "근거 확정", "원문 무결성", "시점 일치", "주장 근거", "주장 포괄", "질문 완결성", "적용 범위"];
  $("#checklist").append(...CHECKS.map((c) => Object.assign(document.createElement("li"), { textContent: c })));

  const SUGGESTIONS = [
    { q: "2014년 12월 30일 기준 국경일에 관한 법률 제2조에서 제헌절은 몇 월 며칠인가요?", d: "2014-12-30", meta: "국경일에 관한 법률 · 기준일 2014. 12. 30." },
    { q: "2022년 6월 1일 가상 A법의 지원금 상한은?", d: "2022-06-01", meta: "가상 A법 · 기준일 2022. 6. 1." },
    { q: "2023년 1월 1일 가상 A법의 지원금 상한은?", d: "2023-01-01", meta: "가상 A법 · 기준일 2023. 1. 1." },
  ];
  const sugBox = $("#suggestions");
  SUGGESTIONS.forEach((s) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "suggestion";
    const text = document.createElement("span");
    text.append(Object.assign(document.createElement("b"), { textContent: s.q }), Object.assign(document.createElement("i"), { textContent: s.meta }));
    b.append(text);
    b.insertAdjacentHTML("beforeend", '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 5l7 7-7 7"/></svg>');
    b.addEventListener("click", () => { fill(s.q, s.d); run(); });
    sugBox.append(b);
  });

  let phase = "answered";
  let timers = [];
  let lastAsked = { q: qInput.value, d: dInput.value };

  const fmt = (v) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
    return m ? `${m[1]}. ${Number(m[2])}. ${Number(m[3])}.` : "";
  };

  /* 서버 판정을 흉내 낸 규칙 (프로토타입 전용) */
  function judge(q, d) {
    const text = String(q || "");
    const hasDate = /^\d{4}-\d{2}-\d{2}$/.test(d || "");
    const holiday = /제헌절|국경일/.test(text);
    const demo = /지원금|A법|a법/.test(text);
    if (!holiday && !demo) {
      return { kind: "review", code: "QUESTION_REQUIREMENTS_UNRESOLVED", reason: "질문에서 법령이나 조항을 특정하지 못했어요.",
        title: "이 질문에는 답할 근거를 찾지 못했어요.",
        body: "LawCheck는 공개 승인된 법령에서 근거를 찾은 질문에만 답합니다. 어떤 법의 어떤 내용이 궁금한지, 언제 기준인지 함께 적어 주세요." };
    }
    if (!hasDate) {
      return { kind: "review", code: "DATE_UNRESOLVED", reason: "기준일을 정할 수 없어요.",
        title: "어느 날짜 기준인지 알려 주세요.",
        body: "같은 질문이라도 날짜에 따라 근거 조문이 달라질 수 있어요. 기준일 칸에 날짜를 넣거나, 질문에 날짜를 적어 주세요." };
    }
    if (holiday) {
      if (d < "2005-12-29" || d > "2026-11-19") {
        return { kind: "review", code: "NO_SUPPORTED_EVIDENCE", reason: "선택한 기준일에 공개된 근거가 없어요.",
          title: "그 날짜에는 답할 근거가 아직 없어요.",
          body: "국경일에 관한 법률은 기준일 2005. 12. 29.부터 2026. 11. 19.까지의 시행본만 공개되어 있어요. 이 범위 안의 날짜로 다시 물어보세요." };
      }
      const old = d < "2014-12-30";
      return { kind: "pass", title: "제헌절은 7월 17일입니다.", law: "국경일에 관한 법률", article: "제2조 제2호",
        quote: old ? "2. 제헌절 7월 17일" : "2. 제헌절: 7월 17일",
        eff: old ? "~ 2014. 12. 29. 시행본" : "시행 2014. 12. 30.",
        version: old ? "2014. 12. 29.까지 시행본" : "2014. 12. 30. 시행",
        snap: "kr-001424-a2-20261119-v1", official: true,
        note: old ? "2014. 12. 30.부터는 「2. 제헌절: 7월 17일」로 표기가 바뀌었고, 날짜는 같습니다."
                  : "하루 전인 2014. 12. 29. 기준으로 물으면, 이전 시행본 「2. 제헌절 7월 17일」이 근거가 됩니다." };
    }
    if (d < "2022-01-01") {
      return { kind: "review", code: "NO_SUPPORTED_EVIDENCE", reason: "선택한 기준일에 공개된 근거가 없어요.",
        title: "그 날짜에는 답할 근거가 아직 없어요.",
        body: "가상 A법은 기준일 2022. 1. 1. 이후만 지원해요. 이 범위 안의 날짜로 다시 물어보세요." };
    }
    const v1 = d < "2023-01-01";
    return { kind: "pass", title: v1 ? "지원금 상한은 100만 원입니다." : "지원금 상한은 200만 원입니다.",
      law: "가상 A법", article: "지원금 상한 · 시연용",
      quote: v1 ? "지원금의 상한은 100만 원으로 한다." : "지원금의 상한은 200만 원으로 한다.",
      eff: v1 ? "시행 2022. 1. 1. ~ 2022. 12. 31. · v1" : "시행 2023. 1. 1. ~ · v2",
      version: v1 ? "v1 · 2022. 1. 1. 시행" : "v2 · 2023. 1. 1. 시행",
      snap: "demo-snapshot-1", official: false,
      note: v1 ? "2023. 1. 1.부터는 v2 시행본에 따라 상한이 200만 원입니다." : "2022. 12. 31.까지는 v1 시행본에 따라 상한이 100만 원이었습니다." };
  }

  function setField(box, name, value) {
    $$(`[data-field="${name}"]`, box).forEach((el) => { el.textContent = value; });
  }

  function render(res, animate) {
    notice.hidden = true;
    loading.hidden = true;
    const box = res.kind === "pass" ? passBox : reviewBox;
    passBox.hidden = box !== passBox;
    reviewBox.hidden = box !== reviewBox;
    box.classList.remove("is-stale", "is-entering");
    setField(box, "asked", lastAsked.q);
    setField(box, "title", res.title);
    if (res.kind === "pass") {
      ["law", "article", "quote", "eff", "snap", "note", "version"].forEach((k) => setField(box, k, res[k]));
      setField(box, "date", fmt(lastAsked.d) || "질문에서 찾음");
      $('[data-field="official"]', box).hidden = !res.official;
      $('[data-field="official"]', box).textContent = "국가법령정보센터 원문 ↗";
    } else {
      ["body", "code", "reason"].forEach((k) => setField(box, k, res[k]));
    }
    if (animate) { void box.offsetWidth; box.classList.add("is-entering"); }
  }

  function markEdited() {
    error.hidden = true;
    if (phase === "loading") return;
    phase = "edited";
    notice.hidden = false;
    [passBox, reviewBox].forEach((b) => b.classList.add("is-stale"));
  }

  function setStep(n) {
    steps.forEach((li, i) => {
      li.classList.toggle("is-done", i < n);
      li.classList.toggle("is-active", i === n);
      $("span", li).textContent = i < n ? "완료" : i === n ? "진행 중" : "대기";
    });
  }

  function run() {
    if (phase === "loading") return;
    const q = qInput.value.trim();
    if (!q) { error.hidden = false; qInput.focus(); return; }
    timers.forEach(clearTimeout);
    phase = "loading";
    lastAsked = { q, d: dInput.value };
    const res = judge(q, dInput.value);

    error.hidden = true;
    notice.hidden = true;
    passBox.hidden = true;
    reviewBox.hidden = true;
    loading.hidden = false;
    submitBtn.disabled = true;
    submitLabel.textContent = "확인 중";
    $("#loading-title").textContent = (fmt(lastAsked.d) ? fmt(lastAsked.d) + " 기준으로 " : "") + "근거를 확인하고 있어요";
    setStep(0);

    const last = res.kind === "pass" ? 2 : 1;
    timers = [
      setTimeout(() => setStep(1), 650),
      setTimeout(() => setStep(last), 1300),
      setTimeout(() => {
        phase = "answered";
        submitBtn.disabled = false;
        submitLabel.textContent = "질문하기";
        render(res, true);
      }, last === 2 ? 2000 : 1500),
    ];
  }

  function fill(q, d) {
    qInput.value = q;
    dInput.value = d || "";
    markEdited();
  }

  form.addEventListener("submit", (e) => { e.preventDefault(); run(); });
  qInput.addEventListener("input", markEdited);
  dInput.addEventListener("input", markEdited);

  $("#copy-answer").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const text = `${$('[data-field="title"]', passBox).textContent}\n근거: ${$('[data-field="law"]', passBox).textContent} ${$('[data-field="article"]', passBox).textContent} — ${$('[data-field="quote"]', passBox).textContent}`;
    try { await navigator.clipboard.writeText(text); btn.textContent = "복사됨"; }
    catch { btn.textContent = "복사할 수 없어요"; }
    setTimeout(() => { btn.textContent = "답변 복사"; }, 1500);
  });

  render(judge(qInput.value, dInput.value), false);

  return { run, fill, markEdited };
})();

/* ------------------------------------------------------------------ */
/* 법령 선택 리스트박스 (키보드: ↑↓ Enter Space Esc)                    */
/* ------------------------------------------------------------------ */
(() => {
  const btn = $("#law-btn");
  const list = $("#law-list");
  const label = $("#law-label");
  const options = $$('[role="option"]', list);
  let active = -1;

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
  function choose(i) {
    if (!enabled(i)) return;
    options.forEach((o, j) => o.setAttribute("aria-selected", String(j === i)));
    label.textContent = $(".opt-title", options[i]).firstChild.textContent.trim();
    close(true);
    Ask.markEdited();
  }
  function move(step) {
    let i = active;
    for (let n = 0; n < options.length; n++) {
      i = (i + step + options.length) % options.length;
      if (enabled(i)) { setActive(i); return; }
    }
  }

  btn.addEventListener("click", () => (list.hidden ? open() : close(true)));
  btn.addEventListener("keydown", (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(); } });
  list.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(active); }
    else if (e.key === "Escape") { e.preventDefault(); close(true); }
    else if (e.key === "Tab") { close(false); }
  });
  options.forEach((o, i) => {
    o.addEventListener("click", () => choose(i));
    o.addEventListener("mousemove", () => { if (enabled(i)) setActive(i); });
  });
  document.addEventListener("pointerdown", (e) => {
    if (!list.hidden && !$("#law-picker").contains(e.target)) close(false);
  });
})();

/* ------------------------------------------------------------------ */
/* 시행본 비교 탭                                                       */
/* ------------------------------------------------------------------ */
(() => {
  const tabs = $$('[role="tab"]');
  function select(tab) {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    });
    tab.focus();
  }
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => select(t));
    t.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") select(tabs[(i + 1) % tabs.length]);
      if (e.key === "ArrowLeft") select(tabs[(i - 1 + tabs.length) % tabs.length]);
    });
  });
})();
