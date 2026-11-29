/*
 * 데이터 출처 설정
 *
 * mode: "mock"   → ./data/laws.json 을 읽어 서버 판정을 흉내 낸다 (서버 없이 시연)
 * mode: "server" → 팀 검증 서버에 요청한다
 *                  POST {apiBase}/api/ask, GET {apiBase}/api/laws
 *
 * 서버로 옮길 때는 아래 세 값만 바꾸면 된다. 화면 코드(app.js)는 그대로 둔다.
 * token은 서버 시작 시 발급한 시연용 토큰만 넣고, 실제 비밀번호나 운영 토큰을 이 파일에 커밋하지 않는다.
 */
window.LAWCHECK_CONFIG = {
  mode: "mock",
  apiBase: "",
  token: ""
};
