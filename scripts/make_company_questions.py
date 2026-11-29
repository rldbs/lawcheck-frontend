"""가상 B사 직원 질문 기록(시연용)을 만든다.

실제 서비스에서는 검증 서버의 실행 기록(GET /api/logs)과 질문 분류 결과가 이 자리에 들어온다.
여기서는 월별 건수를 정해 두고, 고정 시드로 날짜·부서·문장 변형을 섞어 재현 가능하게 만든다.
이름·사번 같은 개인 식별 정보는 만들지 않는다.

    python scripts/make_company_questions.py
"""
import json
import random
from datetime import date
from pathlib import Path

random.seed(20261129)
OUT = Path(__file__).resolve().parents[1] / "prototype" / "data" / "company-questions.json"
MONTHS = ["2026-09", "2026-10", "2026-11"]
LAST_DAY = {"2026-09": 30, "2026-10": 31, "2026-11": 29}   # 11월은 오늘(29일)까지
DEPTS = ["개발", "영업", "생산", "경영지원"]

# (주제, 조항 ID 또는 None, 월별 건수, 질문 문장 변형)
TOPICS = [
    ("연차휴가 신청", "b-work-20", [42, 38, 51], [
        "연차 쓰려면 며칠 전까지 신청해야 하나요?", "다음 주 금요일 연차 오늘 신청해도 되나요?",
        "연차 신청 기한이 바뀌었다던데 지금은 며칠 전인가요?", "반차도 연차처럼 미리 신청해야 하나요?"]),
    ("재택근무", "b-remote-4", [12, 47, 39], [
        "재택근무 일주일에 몇 번까지 가능해요?", "10월부터 재택 주 2회로 바뀐 거 맞나요?",
        "재택근무 신청은 누가 승인하나요?", "이번 주 재택 두 번 써도 되나요?"]),
    ("경조사 휴가", "b-welfare-8", [18, 15, 21], [
        "결혼하면 경조사 휴가 며칠 받나요?", "장인어른 장례 때 휴가 며칠인가요?",
        "자녀 결혼식 경조사 휴가 있나요?", "부고 휴가는 주말 포함인가요?"]),
    ("출장 숙박비", "b-travel-6", [22, 25, 19], [
        "부산 출장 숙박비 한도 얼마예요?", "출장 숙박비 초과하면 어떻게 하나요?",
        "지방 출장 숙박비는 1박에 얼마까지인가요?", "서울 출장 숙박 12만 원 넘으면 자비인가요?"]),
    ("교육비 지원", "b-edu-3", [9, 11, 26], [
        "교육비 지원 올해 남은 금액 내년으로 넘어가나요?", "온라인 강의도 교육비 지원되나요?",
        "자기계발 교육비 연간 한도가 얼마죠?", "연말 전에 교육비 꼭 써야 하나요?"]),
]
# 규정에 근거가 없어 답하지 못한 질문 (REVIEW · 규정 공백)
GAPS = [
    ("주차 지원", [6, 7, 9], ["회사 주차 지원 있나요?", "주차비 정산 되나요?", "주차 등록은 어디서 하나요?"]),
    ("자녀 학자금", [3, 5, 8], ["자녀 대학 학자금 지원 있나요?", "자녀 학자금 신청 기간이 언제예요?"]),
    ("반려동물 휴가", [2, 4, 6], ["반려동물 장례도 경조사 휴가 되나요?", "반려견 수술 때 휴가 쓸 수 있나요?"]),
    ("법인카드 분실", [1, 2, 1], ["법인카드 잃어버리면 어떻게 하나요?"]),
    ("사내 동호회 지원", [2, 1, 3], ["동호회 활동비 지원 있나요?"]),
]
# 주제는 맞지만 날짜가 모호해 다시 물은 비율
AMBIGUOUS_RATE = 0.05

items = []
def add(month, topic, article_id, verdict, reason, question, cluster=None):
    day = random.randint(1, LAST_DAY[month])
    items.append({
        "id": f"q-{len(items) + 1:04d}",
        "asked_on": f"{month}-{day:02d}",
        "dept": random.choice(DEPTS),
        "topic": topic,
        "article_id": article_id,
        "gap_cluster": cluster,
        "verdict": verdict,
        "reason_code": reason,
        "question": question,
    })

for topic, article_id, counts, variants in TOPICS:
    for month, n in zip(MONTHS, counts):
        for _ in range(n):
            q = random.choice(variants)
            if random.random() < AMBIGUOUS_RATE:
                add(month, topic, article_id, "REVIEW", "DATE_ROLE_AMBIGUOUS", q)
            else:
                add(month, topic, article_id, "PASS", None, q)

for cluster, counts, variants in GAPS:
    for month, n in zip(MONTHS, counts):
        for _ in range(n):
            add(month, None, None, "REVIEW", "QUESTION_REQUIREMENTS_UNRESOLVED", random.choice(variants), cluster)

items.sort(key=lambda x: (x["asked_on"], x["id"]))
for i, it in enumerate(items, 1):
    it["id"] = f"q-{i:04d}"

OUT.write_text(json.dumps({
    "_about": "가상 B사 직원 질문 기록. 시연용으로 만든 데이터이며 scripts/make_company_questions.py로 다시 만들 수 있다. 개인 식별 정보는 없다.",
    "generated_for": "가상 B사",
    "privacy": {"min_group_size": 5},
    "items": items,
}, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"{len(items)} questions → {OUT}")
