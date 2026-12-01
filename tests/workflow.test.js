const { test } = require("node:test");
const assert = require("node:assert/strict");
const { analyze, rateChange } = require("../engine");
const { route, answer } = require("../retrieval");
const samples = require("../examples");

test("first release isolates new, persistent and resolved evidence", () => {
  const report = analyze(samples.release);
  assert.deepEqual([report.previousIssues, report.currentIssues, report.resolved, report.added, report.unknown], [4, 2, 3, 1, 0]);
  assert.deepEqual(report.rows.map(r => [r.id, r.status]), [
    ["AUTH-01", "added"], ["COOKIE-01", "ongoing"], ["COOKIE-02", "resolved"],
    ["HDR-01", "resolved"], ["HDR-02", "resolved"]
  ]);
  assert.equal(report.rows[0].change, 20);
  assert.equal(rateChange(report.rows[0]), "실패율이 20%p 상승했습니다.");
});
test("follow-up release recalculates the answer from the active evidence", () => {
  const report = analyze(samples.fixed);
  assert.deepEqual([report.previousIssues, report.currentIssues, report.resolved], [2, 0, 2]);
  const [auth] = answer("로그인 실패가 늘었어?", report).rows;
  assert.equal(rateChange(auth), "실패율이 19%p 하락했습니다.");
  assert.deepEqual(answer("무엇부터 고칠까", report).rows, []);
});
test("missing fields and zero attempts lead to abstention", () => {
  const report = analyze(samples.partial);
  assert.deepEqual([report.unknown, report.resolved, report.currentIssues], [4, 1, 0]);
  assert.equal(answer("어떤 기록이 부족해?", report).rows.length, 4);
  assert.equal(report.rows.find(r => r.agent === "auth").change, null);
});
test("a newly collected failing check is not counted as a new regression", () => {
  const report = analyze({service: "실습", baseline: {}, current: {sessionCookie: {secure: false}}});
  assert.deepEqual([report.currentIssues, report.added], [1, 0]);
  assert.equal(report.rows.find(r => r.id === "COOKIE-02").status, "unverified");
});
test("all nine transitions are handled for observed and missing evidence", () => {
  const observations = [true, false, null];
  const expected = [["clear", "added", "unknown"], ["resolved", "ongoing", "unknown"], ["clear", "unverified", "unknown"]];
  observations.forEach((before, b) => observations.forEach((after, a) => {
    const pair = {service: "전이", baseline: {sessionCookie: {secure: before}}, current: {sessionCookie: {secure: after}}};
    assert.equal(analyze(pair).rows.find(r => r.id === "COOKIE-02").status, expected[b][a]);
  }));
});
test("explicit absent header, omitted observation, and case-insensitive nosniff", () => {
  const pair = {service: "헤더", baseline: {headers: {}}, current: {headers: {"x-content-type-options": null}}};
  const get = () => analyze(pair).rows.find(r => r.id === "HDR-01");
  assert.equal(get().status, "unverified");
  pair.current.headers["x-content-type-options"] = " NoSniff ";
  assert.equal(get().status, "clear");
});
test("the auth threshold includes 20% and five failures and requires both", () => {
  for (const [attempts, failures, result] of [[25, 5, "review"], [26, 5, "pass"], [20, 4, "pass"], [0, 0, "unknown"]]) {
    const pair = {service: "집계", baseline: {}, current: {auth15m: {attempts, failures}}};
    assert.equal(analyze(pair).rows.find(r => r.id === "AUTH-01").after.state, result);
  }
});
test("rejects invalid counts, raw cookie fields, and malformed input", () => {
  for (const current of [null, [], {auth15m: {attempts: 1, failures: 2}}, {auth15m: {attempts: 3}},
    {auth15m: {attempts: 1.5, failures: 0}}, {sessionCookie: {value: "example"}}, {sessionCookie: {secure: "true"}},
    {headers: {"referrer-policy": "line\nbreak"}}, {headers: {"set-cookie": "example"}}]) {
    assert.throws(() => analyze({service: "검증", baseline: {}, current}));
  }
});
test("offline retrieval routes paraphrases and declines unrelated questions", () => {
  for (const [q, intent] of [
    ["로그인 실패 비율이 올랐나요?", "AUTH-01"], ["자바스크립트가 쿠키를 읽나요?", "COOKIE-01"],
    ["서버 응답 헤더 점검", "header"], ["어떤 부분을 먼저 고칠까?", "priority"], ["해결된 문제가 있어?", "fixed"],
    ["수집되지 않은 데이터", "missing"], ["오늘 점심 메뉴 추천", null], ["날씨 알려줘", null], ["", null]
  ]) assert.equal(route(q), intent, q);
});
test("unmatched query terms still affect confidence when a question contains a known phrase", () => {
  assert.equal(route("로그인 실패율"), "AUTH-01");
  assert.equal(route("로그인 실패율 대신 다음 주 동아리 체육대회 좌석 배치와 간식 구매 계획표를 만들어 줘"), null);
});
test("priority and group answers refer to the same evidence IDs as the report", () => {
  const report = analyze(samples.release);
  assert.deepEqual(answer("조치 우선순위", report).rows.map(r => r.id), ["AUTH-01", "COOKIE-01"]);
  assert.deepEqual(answer("쿠키 설정을 보여줘", report).rows.map(r => r.agent), ["cookie", "cookie"]);
  assert.deepEqual(answer("점심 추천", report).rows, []);
});

test("coverage answers distinguish a missing record from a confirmed pass across releases", () => {
  for (const sample of [samples.release, samples.fixed, samples.partial]) {
    const report = analyze(sample);
    const result = answer("전부 통과한 거야?", report);
    const passed = report.rows.filter(row => row.after.state === "pass").length;
    assert.equal(result.title, `현재 점검 5개 중 ${passed}개 충족`);
    assert.equal(result.note, `판정 가능 ${report.rows.length - report.unknown}개 · 조치 필요 ${report.currentIssues}개 · 판단 보류 ${report.unknown}개`);
    assert.deepEqual(result.rows, report.rows.filter(row => row.after.state !== "pass"));
  }
});

test("a priority query with zero confirmed issues mentions unmeasured checks", () => {
  const result = answer("무엇부터 고칠까?", analyze(samples.partial));
  assert.match(result.note, /조치 대상은 0개/);
  assert.match(result.note, /4개 항목은 판단 보류/);
});

test("explicit evidence IDs take precedence over fuzzy routing and preserve the requested order", () => {
  const report = analyze(samples.release);
  assert.equal(route("cookie-01 근거"), "COOKIE-01");
  assert.deepEqual(answer("HDR-01과 cookie-02, HDR-01, HDR-99", report).rows.map(row => row.id), ["HDR-01", "COOKIE-02"]);
  assert.match(answer("HDR-01과 HDR-99", report).note, /HDR-99/);
  const absent = answer("COOKIE-99의 Secure 설정", report);
  assert.deepEqual(absent.rows, []);
  assert.match(absent.note, /COOKIE-99/);
});

test("input header names are case-insensitive but conflicting observations remain unknown", () => {
  const baseline = {headers: {"X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin"}};
  const current = {headers: {...baseline.headers, "referrer-policy": "unsafe-url"}};
  const rows = analyze({service: "헤더", baseline, current}).rows;
  assert.equal(rows.find(row => row.id === "HDR-01").status, "clear");
  const policy = rows.find(row => row.id === "HDR-02");
  assert.equal(policy.before.state, "pass");
  assert.equal(policy.after.state, "unknown");
  assert.match(policy.after.text, /여러 개/);
});

test("a small change crossing 20% is reported with its sign in both directions", () => {
  function authRow(previous, current, attempts = 10000) {
    return analyze({service: "집계", baseline: {auth15m: {attempts, failures: previous}},
      current: {auth15m: {attempts, failures: current}}}).rows.find(row => row.id === "AUTH-01");
  }
  const rise = authRow(1999, 2000);
  assert.equal(rise.status, "added");
  assert.equal(rise.change, 0.01);
  assert.match(rise.before.text, /19\.99%/);
  assert.equal(rateChange(rise), "실패율이 0.01%p 상승했습니다.");
  const fall = authRow(2000, 1999);
  assert.equal(fall.status, "resolved");
  assert.equal(rateChange(fall), "실패율이 0.01%p 하락했습니다.");
  const tiny = authRow(199999, 200000, 1000000);
  assert.match(tiny.before.text, /20% 미만/);
  assert.match(rateChange(tiny), /0\.001%p 미만 상승/);
  assert.equal(rateChange(authRow(1999, 1999)), "두 구간의 실패율이 같습니다.");
});
