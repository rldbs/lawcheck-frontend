"use strict";

/*
 * 기업용 관리자 리포트 (가상 B사 · 시연용)
 *
 * data/company-questions.json 의 질문 기록을 화면에서 직접 집계한다.
 * 실제 서비스에서는 검증 서버의 실행 기록(GET /api/logs)에 주제 분류를 붙인 값이 이 자리에 들어온다.
 * 개인정보: 이름·사번은 기록에 없고, 한 달 5건 미만인 주제는 '기타'로 묶는다.
 */
const BizReport = (() => {
  let data = null;
  let month = null;

  async function load() {
    if (data) return data;
    const [rules, log] = await Promise.all([
      fetch("./data/company.json", { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error("규정 데이터를 읽지 못했어요."); return r.json(); }),
      fetch("./data/company-questions.json", { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error("질문 기록을 읽지 못했어요."); return r.json(); }),
    ]);
    const months = Array.from(new Set(log.items.map((i) => i.asked_on.slice(0, 7)))).sort();
    const topics = new Map(rules.articles.map((a) => {
      const law = rules.laws.find((l) => l.law_id === a.law_id);
      return [a.topic, { article: a, law }];
    }));
    data = { rules, log, months, topics, minGroup: (log.privacy && log.privacy.min_group_size) || 5 };
    return data;
  }

  const monthLabel = (m) => `${Number(m.slice(5, 7))}월`;
  const prevOf = (m) => data.months[data.months.indexOf(m) - 1] || null;
  const inMonth = (m) => data.log.items.filter((i) => i.asked_on.startsWith(m));
  const countBy = (items, key) => items.reduce((acc, i) => { const k = i[key]; if (k) acc.set(k, (acc.get(k) || 0) + 1); return acc; }, new Map());
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const change = (now, before) => {
    if (!before) return { text: "새로 집계", cls: "up", ratio: null };
    const r = now / before;
    if (r >= 1.5) return { text: `${r.toFixed(1)}배`, cls: "up", ratio: r };
    const d = Math.round(((now - before) / before) * 100);
    return { text: `${d > 0 ? "+" : ""}${d}%`, cls: d > 0 ? "up" : "down", ratio: r };
  };
  const topSamples = (items, n) => {
    const c = countBy(items, "question");
    return Array.from(c.entries()).sort((a, b) => b[1] - a[1]).slice(0, n).map(([q]) => q);
  };

  function compute(m) {
    const now = inMonth(m);
    const p = prevOf(m);
    const before = p ? inMonth(p) : [];
    const gaps = now.filter((i) => i.reason_code === "QUESTION_REQUIREMENTS_UNRESOLVED");
    const pass = now.filter((i) => i.verdict === "PASS");
    const check = now.filter((i) => i.verdict !== "PASS" && i.reason_code !== "QUESTION_REQUIREMENTS_UNRESOLVED");

    const tNow = countBy(now.filter((i) => i.topic), "topic");
    const tBefore = countBy(before.filter((i) => i.topic), "topic");
    let topicRows = Array.from(tNow.entries()).map(([topic, count]) => ({
      topic, count, before: tBefore.get(topic) || 0,
      series: data.months.map((mm) => inMonth(mm).filter((i) => i.topic === topic).length),
      samples: topSamples(now.filter((i) => i.topic === topic), 3),
      ref: data.topics.get(topic),
    })).sort((a, b) => b.count - a.count);
    const small = topicRows.filter((r) => r.count < data.minGroup);
    topicRows = topicRows.filter((r) => r.count >= data.minGroup);
    const otherTopics = small.reduce((s, r) => s + r.count, 0);

    const gNow = countBy(gaps, "gap_cluster");
    const gBefore = countBy(before.filter((i) => i.reason_code === "QUESTION_REQUIREMENTS_UNRESOLVED"), "gap_cluster");
    let gapRows = Array.from(gNow.entries()).map(([cluster, count]) => ({
      cluster, count, before: gBefore.get(cluster) || 0,
      sample: topSamples(gaps.filter((i) => i.gap_cluster === cluster), 1)[0],
      pendingRule: data.rules.laws.find((l) => l.status === "pending" && l.aliases.some((a) => cluster.includes(a))),
    })).sort((a, b) => b.count - a.count);
    const smallGaps = gapRows.filter((r) => r.count < data.minGroup);
    gapRows = gapRows.filter((r) => r.count >= data.minGroup);

    const rise = topicRows.filter((r) => r.before >= data.minGroup).map((r) => ({ r, ratio: r.count / r.before })).sort((a, b) => b.ratio - a.ratio)[0];

    return {
      m, p, total: now.length, totalBefore: before.length, pass: pass.length, gaps: gaps.length, check: check.length,
      topicRows, otherTopics, otherTopicCount: small.length,
      gapRows, otherGaps: smallGaps.reduce((s, r) => s + r.count, 0), otherGapCount: smallGaps.length,
      rise: rise && rise.ratio >= 1.3 ? rise.r : null,
    };
  }

  /* 개정 뒤 문의 변화: 기록 기간 안에서 시행된 개정만 */
  function revisions() {
    const out = [];
    for (const a of data.rules.articles) {
      a.versions.forEach((v, i) => {
        if (i === 0) return;
        const start = v.interval.effective_start;
        const startMonth = start.slice(0, 7);
        const idx = data.months.indexOf(startMonth);
        if (idx < 1) return;  // 개정 전 달의 기록이 있어야 비교할 수 있다
        const law = data.rules.laws.find((l) => l.law_id === a.law_id);
        const series = data.months.map((mm) => ({ m: mm, n: inMonth(mm).filter((q) => q.topic === a.topic).length, after: mm >= startMonth }));
        out.push({ article: a, law, prev: a.versions[i - 1], cur: v, start, series, beforeN: series[idx - 1].n, afterN: series[idx].n });
      });
    }
    return out;
  }

  function diffWords(a, b) {
    const wa = a.split(" "), wb = b.split(" ");
    let p = 0; while (p < wa.length && p < wb.length && wa[p] === wb[p]) p++;
    let s = 0; while (s < wa.length - p && s < wb.length - p && wa[wa.length - 1 - s] === wb[wb.length - 1 - s]) s++;
    return { from: wa.slice(p, wa.length - s).join(" "), to: wb.slice(p, wb.length - s).join(" ") };
  }

  /* ---------- 그리기 ---------- */
  function summaryParts(r) {
    const parts = [];
    const diff = r.totalBefore ? Math.round(((r.total - r.totalBefore) / r.totalBefore) * 100) : null;
    parts.push(["", `${monthLabel(r.m)} 질문은 `], ["strong", `${r.total}건`]);
    if (diff !== null) parts.push(["", `으로 전월보다 ${Math.abs(diff)}% ${diff >= 0 ? "늘었습니다" : "줄었습니다"}. `]);
    else parts.push(["", "입니다. "]);
    parts.push(["", "그중 "], ["strong", `${pct(r.pass, r.total)}%`], ["", "는 규정 조항으로 바로 답했습니다. "]);
    if (r.topicRows[0]) parts.push(["", "가장 많이 물은 주제는 "], ["hl", `${r.topicRows[0].topic}(${r.topicRows[0].count}건)`], ["", "입니다. "]);
    if (r.rise) parts.push(["hl", r.rise.topic], ["", ` 문의는 전월 ${r.rise.before}건에서 ${r.rise.count}건으로 늘었습니다. `]);
    if (r.gaps) {
      parts.push(["", "규정에 근거가 없어 답하지 못한 질문은 "], ["strong", `${r.gaps}건`]);
      if (r.gapRows.length) {
        parts.push(["", "이며, "], ["hl", r.gapRows.slice(0, 2).map((g) => `${g.cluster}(${g.count}건)`).join(", ")], ["", " 순입니다. "]);
        parts.push(["strong", `${r.gapRows[0].cluster} 관련 규정 마련을 검토해 주세요.`]);
      } else {
        parts.push(["", "입니다."]);
      }
    }
    return parts;
  }

  function renderMonths() {
    const box = document.getElementById("report-months");
    box.replaceChildren(...data.months.map((m) => {
      const b = el("button", { type: "button", textContent: `${m.slice(0, 4)}. ${monthLabel(m)}` });
      b.setAttribute("aria-pressed", String(m === month));
      b.addEventListener("click", () => { month = m; render(); });
      return b;
    }));
  }

  function render() {
    renderMonths();
    const r = compute(month);

    const summary = document.getElementById("report-summary");
    summary.replaceChildren(...summaryParts(r).map(([kind, text]) =>
      kind === "strong" ? el("strong", { textContent: text }) : kind === "hl" ? el("span", { className: "hl", textContent: text }) : document.createTextNode(text)));

    const diff = r.totalBefore ? Math.round(((r.total - r.totalBefore) / r.totalBefore) * 100) : null;
    const kpi = (label, value, sub, cls) => el("div", null, el("dt", { textContent: label }),
      el("dd", { className: cls || "" }, value), el("span", { className: "kpi-sub", textContent: sub }));
    document.getElementById("report-kpis").replaceChildren(
      kpi("질문 수", `${r.total}건`, diff === null ? "첫 집계 달" : `전월 ${r.totalBefore}건 · ${diff >= 0 ? "+" : ""}${diff}%`),
      kpi("바로 답한 비율", `${pct(r.pass, r.total)}%`, `규정 조항으로 답한 질문 ${r.pass}건`),
      kpi("규정 공백", `${r.gaps}건`, "근거가 없어 담당자 문의로 안내", "warn"),
      kpi("확인이 필요했던 질문", `${r.check}건`, "날짜가 여러 개라 다시 물어본 경우"),
    );

    document.getElementById("trend-legend").textContent = `막대: ${data.months.map(monthLabel).join(" · ")}`;
    const max = Math.max(1, ...r.topicRows.map((t) => t.count));
    const seriesMax = Math.max(1, ...r.topicRows.flatMap((t) => t.series));
    const topicItems = r.topicRows.map((t, i) => {
      const c = change(t.count, t.before);
      const ref = t.ref ? `${t.ref.law.title} ${t.ref.article.label}` : "";
      const spark = el("span", { className: "spark" }, ...t.series.map((n, j) => {
        const s = el("span", { className: data.months[j] === month ? "is-now" : "" });
        s.style.height = Math.max(2, Math.round((n / seriesMax) * 34)) + "px";
        s.title = `${monthLabel(data.months[j])} ${n}건`;
        return s;
      }));
      spark.setAttribute("aria-label", t.series.map((n, j) => `${monthLabel(data.months[j])} ${n}건`).join(", "));
      const bar = el("span", { className: "topic-bar" }, el("span"));
      bar.firstChild.style.width = Math.round((t.count / max) * 100) + "%";
      const summaryRow = el("summary", null,
        el("span", { className: "rank", textContent: String(i + 1) }),
        el("span", { className: "topic-name" }, el("strong", { textContent: t.topic }), bar, el("span", { className: "ref", textContent: ref })),
        spark,
        el("span", { className: "topic-count" }, el("b", { textContent: `${t.count}건` }), el("small", { className: c.cls, textContent: c.text })));
      const samples = el("ul", { className: "topic-samples" }, ...t.samples.map((q) => el("li", { textContent: q })));
      return el("li", null, el("details", null, summaryRow, samples));
    });
    if (r.otherTopics) topicItems.push(el("li", null, el("details", null, el("summary", null,
      el("span", { className: "rank", textContent: "–" }),
      el("span", { className: "topic-name" }, el("strong", { textContent: `기타 ${r.otherTopicCount}개 주제` }), el("span", { className: "ref", textContent: "5건 미만이라 묶어서 표시" })),
      el("span"), el("span", { className: "topic-count" }, el("b", { textContent: `${r.otherTopics}건` }))))));
    document.getElementById("report-topics").replaceChildren(...topicItems);

    const gapItems = r.gapRows.map((g) => {
      const c = change(g.count, g.before);
      const action = g.pendingRule ? `「${g.pendingRule.title}」이 공개 준비 중이에요. 승인하면 바로 답할 수 있어요.` : "규정 신설 또는 안내 문구 추가를 검토하세요.";
      return el("li", null,
        el("strong", { textContent: g.cluster }),
        el("span", { className: "gap-count" }, `${g.count}건 `, el("small", { textContent: c.text })),
        el("span", { className: "gap-sample", textContent: `“${g.sample}”` }),
        el("span", { className: "gap-action", textContent: action }));
    });
    if (r.otherGaps) gapItems.push(el("li", { className: "is-other" },
      el("strong", { textContent: `기타 ${r.otherGapCount}개 주제` }), el("span", { className: "gap-count", textContent: `${r.otherGaps}건` }),
      el("span", { className: "gap-sample", textContent: "한 달 5건 미만이라 질문 내용은 표시하지 않아요." })));
    if (!gapItems.length) gapItems.push(el("li", null, el("span", { className: "gap-sample", textContent: "이번 달에는 규정 공백 질문이 없어요." })));
    document.getElementById("report-gaps").replaceChildren(...gapItems);

    const changes = revisions();
    const changeBox = document.getElementById("report-changes");
    if (!changes.length) {
      changeBox.replaceChildren(el("p", { className: "empty-note", textContent: "기록 기간 안에 시행된 개정이 없어요." }));
    } else {
      const sMax = Math.max(1, ...changes.flatMap((c) => c.series.map((s) => s.n)));
      changeBox.replaceChildren(...changes.map((c) => {
        const d = diffWords(c.prev.text, c.cur.text);
        const text = el("p", null,
          el("strong", { textContent: `${c.law.title} ${c.article.label} 개정` }),
          `(「${d.from}」 → 「${d.to}」, ${fmtDate(c.start)} 시행) 뒤 ${c.article.topic} 문의가 `,
          el("span", { className: "hl", textContent: `${monthLabel(data.months[data.months.indexOf(c.start.slice(0, 7)) - 1])} ${c.beforeN}건 → ${monthLabel(c.start.slice(0, 7))} ${c.afterN}건` }),
          "으로 바뀌었어요. 개정 안내가 충분했는지 확인해 보세요.");
        const bars = el("div", { className: "change-bars", role: "img" });
        bars.setAttribute("aria-label", c.series.map((s) => `${monthLabel(s.m)} ${s.n}건`).join(", "));
        c.series.forEach((s) => {
          const i = el("i");
          i.style.height = Math.max(4, Math.round((s.n / sMax) * 88)) + "px";
          bars.append(el("div", { className: s.after ? "after" : "" },
            s.m === c.start.slice(0, 7) ? el("span", { className: "change-mark", textContent: "개정" }) : null,
            el("b", { textContent: String(s.n) }), i, el("span", { textContent: monthLabel(s.m) })));
        });
        return el("div", { className: "change-row" }, text, bars);
      }));
    }

    const copyBtn = document.getElementById("copy-report");
    copyBtn.onclick = async () => {
      const lines = [summary.textContent.trim(), "", "많이 묻는 주제"]
        .concat(r.topicRows.map((t, i) => `${i + 1}. ${t.topic} ${t.count}건 (${change(t.count, t.before).text})`))
        .concat(["", "규정에 근거가 없는 질문"], r.gapRows.map((g) => `- ${g.cluster} ${g.count}건`));
      try { await navigator.clipboard.writeText(lines.join("\n")); copyBtn.textContent = "복사됨"; }
      catch { copyBtn.textContent = "복사할 수 없어요"; }
      setTimeout(() => { copyBtn.textContent = "보고 문구 복사"; }, 1500);
    };
  }

  function renderTeaser() {
    const latest = data.months[data.months.length - 1];
    const r = compute(latest);
    document.getElementById("teaser-list").replaceChildren(...r.topicRows.slice(0, 3).map((t, i) =>
      el("li", null, el("span", { className: "rank", textContent: String(i + 1) }), el("span", { textContent: t.topic }),
        el("span", { className: "delta", textContent: `${t.count}건 · ${change(t.count, t.before).text}` }))));
    const g = r.gapRows[0];
    document.getElementById("teaser-gap").textContent = g
      ? `${monthLabel(latest)}에 규정에 없는 질문 ${r.gaps}건. 가장 많은 건 '${g.cluster}'(${g.count}건)이에요.`
      : "";
  }

  async function init() {
    try {
      await load();
    } catch (err) {
      const msg = el("p", { className: "empty-note", textContent: err.message + " 로컬 서버(python -m http.server)로 열어 주세요." });
      document.getElementById("report-summary").replaceChildren(msg);
      document.getElementById("teaser-gap").textContent = err.message;
      return;
    }
    month = data.months[data.months.length - 1];
    render();
    renderTeaser();
  }

  init();
  return { compute: (m) => compute(m) };
})();
