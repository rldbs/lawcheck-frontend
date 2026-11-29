"""팀 저장소의 법령 수집 자료로 prototype/data/laws.json 을 만든다.

팀 저장소(backend/app/ingestion)의 로더가 국가법령정보센터 원문 HTML과 manifest에서
조문별 시행본(본문, 시행 시작·종료일)을 읽는다. 이 스크립트는 그 결과를 화면용 JSON으로 옮긴다.

    python scripts/build_laws_from_team.py <팀 저장소 루트>

- 조문 본문과 시행일은 팀 로더 결과를 그대로 쓴다. 이 스크립트가 조문을 고치지 않는다.
- facts(질문 키워드 → 답변·인용 구절)는 서버 없이 시연할 때만 쓰는 값이다.
  아래 FACT_RULES의 정규식으로 각 시행본 본문에서 뽑아내므로, 문구가 바뀌면 답도 따라 바뀐다.
- 팀 로더의 coverage_to 와 valid_to 는 그 날을 포함하지 않는다. 화면용 coverage.to 는 하루 전(포함)으로 바꾼다.
"""
import json
import re
import sys
from datetime import date, timedelta
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "prototype" / "data" / "laws.json"

# 팀 로더: (모듈, 함수, 인자)
LOADERS = [
    ("backend.app.ingestion.national_history", "load_national_history", ()),
    ("backend.app.ingestion.law_history", "load_bundle", ("law-000190",)),
    ("backend.app.ingestion.law_history", "load_bundle", ("law-000187",)),
]

HOLIDAY_ALIASES = {
    "3·1절": ["3·1절", "3ㆍ1절", "3.1절", "삼일절", "31절"],
    "제헌절": ["제헌절"],
    "광복절": ["광복절"],
    "개천절": ["개천절"],
    "한글날": ["한글날"],
}


def has_batchim(word):
    ch = word.strip()[-1]
    if "가" <= ch <= "힣":
        return (ord(ch) - 0xAC00) % 28 != 0
    return ch in "0123456789"  # 숫자로 끝나면 대략 받침 있음으로 처리


def topic_particle(word):
    return "은" if has_batchim(word) else "는"


def holiday_facts(text):
    """국경일법 제2조: 각 국경일 이름과 날짜 (1949년 한 줄 형식, 2005·2014년 호 형식 모두)."""
    facts = []
    lines = text.split("\n")
    names = []
    for name, aliases in HOLIDAY_ALIASES.items():
        pat = "|".join(re.escape(a) for a in aliases)
        m = re.search(rf"({pat})\s*:?\s*(\d+)월\s*(\d+)일", text)
        if not m:
            continue
        line = next((ln.strip() for ln in lines if m.group(0) in ln), m.group(0))
        quote = line if "\n" in text else m.group(0)
        names.append(name)
        facts.append({
            "key": name,
            "aliases": aliases,
            "answer": f"{name}{topic_particle(name)} {m.group(2)}월 {m.group(3)}일입니다.",
            "quote": quote,
        })
    if names:
        facts.append({
            "key": "국경일 목록",
            "general": True,
            "aliases": ["국경일"],
            "answer": f"국경일은 {', '.join(names)}입니다.",
            "quote": text,
        })
    return facts


def date_name_facts(text, rules):
    facts = []
    for rule in rules:
        m = re.search(rule["pattern"], text)
        if not m:
            continue
        span = m.group(0)
        if text[max(0, m.start() - 3):m.start()] == "매년 ":
            span = "매년 " + span
        facts.append({"key": rule["key"], "aliases": rule["aliases"], "answer": rule["answer"](m), "quote": span})
    return facts


CHILD_RULES = [
    {"key": "어린이날", "aliases": ["어린이날"], "pattern": r"(\d+)월 (\d+)일을 어린이날로",
     "answer": lambda m: f"어린이날은 {m.group(1)}월 {m.group(2)}일입니다."},
    {"key": "어린이주간", "aliases": ["어린이주간", "어린이 주간"], "pattern": r"(\d+)월 (\d+)일부터 (\d+)월 (\d+)일까지를 어린이주간으로",
     "answer": lambda m: f"어린이주간은 {m.group(1)}월 {m.group(2)}일부터 {m.group(3)}월 {m.group(4)}일까지입니다."},
]
DISABILITY_RULES = [
    {"key": "장애인 주간", "aliases": ["장애인 주간", "장애인주간"], "pattern": r"(\d+)월 (\d+)일을 장애인의 날로 하며, 장애인의 날부터 1주간을 장애인 주간으로",
     "answer": lambda m: f"장애인 주간은 장애인의 날({m.group(1)}월 {m.group(2)}일)부터 1주간입니다."},
    {"key": "장애인의 날", "aliases": ["장애인의 날", "장애인의날", "장애인 날"], "pattern": r"(\d+)월 (\d+)일을 장애인의 날로",
     "answer": lambda m: f"장애인의 날은 {m.group(1)}월 {m.group(2)}일입니다."},
]

FACT_RULES = {
    "law-001424": holiday_facts,
    "law-000190": lambda text: date_name_facts(text, CHILD_RULES),
    "law-000187": lambda text: date_name_facts(text, DISABILITY_RULES),
}
EXTRA_ALIASES = {
    "law-001424": ["국경일에 관한 법률", "국경일법", "국경일"],
    "law-000190": ["아동복지법"],
    "law-000187": ["장애인복지법"],
}

# 서버 없이 기준일 개념을 보여 주는 가상 법령 (팀 계약 시험용 가상 A법과 같은 값)
DEMO_LAW = {
    "law_id": "demo-a", "title": "가상 A법", "status": "demo", "snapshot_id": "demo-snapshot-1",
    "coverage": {"from": "2022-01-01", "to": None}, "source_url": None, "aliases": ["가상 A법", "A법"],
}
DEMO_ARTICLE = {
    "article_id": "demo-a-support-cap", "law_id": "demo-a", "label": "지원금 상한", "topic": "지원금 상한",
    "keywords": ["지원금"],
    "versions": [
        {"article_version_id": "demo-a-v1", "validity_id": "demo-validity-1", "source_document_id": "demo-source-1",
         "mst": None, "source_url": None, "text": "지원금의 상한은 100만 원으로 한다.",
         "interval": {"effective_start": "2022-01-01", "effective_end": "2023-01-01", "end_status": "KNOWN"},
         "facts": [{"key": "지원금 상한", "aliases": ["지원금"], "answer": "지원금 상한은 100만 원입니다.", "quote": "지원금의 상한은 100만 원으로 한다."}]},
        {"article_version_id": "demo-a-v2", "validity_id": "demo-validity-2", "source_document_id": "demo-source-2",
         "mst": None, "source_url": None, "text": "지원금의 상한은 200만 원으로 한다.",
         "interval": {"effective_start": "2023-01-01", "effective_end": None, "end_status": "OPEN_CONFIRMED"},
         "facts": [{"key": "지원금 상한", "aliases": ["지원금"], "answer": "지원금 상한은 200만 원입니다.", "quote": "지원금의 상한은 200만 원으로 한다."}]},
    ],
}


def day_before(iso):
    return (date.fromisoformat(iso) - timedelta(days=1)).isoformat() if iso else None


def convert(bundle):
    law_id = bundle["law_id"]
    sources = {s["source_id"]: s for s in bundle["sources"]}
    versions = []
    for v in bundle["versions"]:
        src = sources.get(v["source_id"], {})
        facts = FACT_RULES[law_id](v["text"])
        versions.append({
            "article_version_id": v["version_id"],
            "validity_id": v["validity_id"],
            "source_document_id": v["source_id"],
            "mst": src.get("mst"),
            "source_url": src.get("url"),
            "promulgation": f"법률 제{int(src['promulgation_no'])}호 ({src['promulgated_on']})" if src.get("promulgation_no") else None,
            "text": v["text"],
            "interval": {"effective_start": v["valid_from"], "effective_end": v["valid_to"], "end_status": v["end_status"] or "UNKNOWN"},
            "facts": facts,
        })
    versions.sort(key=lambda x: x["interval"]["effective_start"])
    latest = versions[-1]["text"]
    title_m = re.match(r"제\d+조(?:의\d+)?\(([^)]+)\)", latest)
    keywords = sorted({a for v in versions for f in v["facts"] for a in f["aliases"]} | set(EXTRA_ALIASES.get(law_id, [])) - {bundle["law_name"]}, key=len, reverse=True)
    article = {
        "article_id": versions[0]["article_version_id"].rsplit("-", 2)[0],
        "law_id": law_id,
        "label": f"제{bundle['article_no']}조",
        "topic": title_m.group(1) if title_m else bundle["law_name"],
        "keywords": keywords,
        "versions": versions,
    }
    law = {
        "law_id": law_id,
        "title": bundle["law_name"],
        "status": "published",
        "snapshot_id": None,
        "coverage": {"from": bundle["coverage_from"], "to": day_before(bundle["coverage_to"])},
        "source_url": f"https://www.law.go.kr/LSW/lsInfoP.do?lsId={bundle['official_law_id']}",
        "aliases": EXTRA_ALIASES.get(law_id, [bundle["law_name"]]),
    }
    return law, article


def main(team_root):
    root = Path(team_root).resolve()
    if not (root / "backend" / "app" / "ingestion").is_dir():
        sys.exit(f"팀 저장소 루트가 아닙니다: {root}")
    sys.path.insert(0, str(root))
    import importlib
    laws, articles = [], []
    for module, func, args in LOADERS:
        bundle = getattr(importlib.import_module(module), func)(*args)
        law, article = convert(bundle)
        laws.append(law)
        articles.append(article)
        print(f"{law['title']} {article['label']}: 시행본 {len(article['versions'])}개, 질문 키워드 {len(article['keywords'])}개")
    laws.append(DEMO_LAW)
    articles.append(DEMO_ARTICLE)
    OUT.write_text(json.dumps({
        "_about": "팀 저장소의 국가법령정보센터 수집 자료(backend/app/ingestion)를 scripts/build_laws_from_team.py로 변환한 데이터. "
                  "조문 본문·시행일은 팀 로더 결과 그대로다. effective_end와 원본 coverage_to는 그 날을 포함하지 않으며, "
                  "coverage.to는 포함하는 마지막 날이다. facts는 서버 없이 시연할 때만 쓰는 값이고 '가상 A법'은 시연용 가상 법령이다.",
        "generated_from": "team ingestion loaders",
        "laws": laws,
        "articles": articles,
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"→ {OUT}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
