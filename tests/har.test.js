const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { compare, comparePages } = require("../har");
const { analyze } = require("../engine");

function demoCapture(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, "../examples/har", name + ".har"), "utf8"));
}
function example(name) {
  const capture = demoCapture(name);
  capture.log.entries = capture.log.entries.filter(e => e.request.url === "https://portal.example/club");
  return capture;
}
function entry(archive) {
  return archive.log.entries[0];
}

test("the full demo finds a regression on /login while /club improves", () => {
  const before = demoCapture("before"), after = demoCapture("after");
  const result = comparePages(before, after, {cookieName: "session"});
  assert.deepEqual([result.previousOnly, result.currentOnly, result.selectedIndex], [0, 0, null]);
  assert.deepEqual(result.pages.map(p => p.label), ["https://portal.example/club", "https://portal.example/login"]);
  for (const page of result.pages) {
    assert.deepEqual(page.input, compare(before, after, {page: page.label, cookieName: "session"}));
  }
  const [club, login] = result.pages.map(page => analyze(page.input));
  assert.deepEqual([club.resolved, club.added, login.added], [3, 0, 1]);
  assert.deepEqual(login.rows.filter(r => r.status === "added").map(r => r.id), ["HDR-01"]);
});

test("coverage counts distinct eligible URLs, including origin and query, without exporting either path or query", () => {
  const before = example("after"), after = example("after");
  function visit(capture, url, status = 200) {
    const e = structuredClone(entry(capture));
    e.request.url = url;
    e.response.status = status;
    capture.log.entries.push(e);
    return e;
  }
  const url = "https://portal.example/private-path?ticket=secret-value";
  visit(before, url);
  visit(after, url);
  const last = visit(after, url + "#latest");
  last.response.headers = [{name: "Content-Type", value: "text/html"}];
  visit(after, url, 304);
  for (const unmatched of ["https://other.example/club", "https://portal.example/club?q=1"]) {
    visit(before, unmatched);
    visit(before, unmatched + "#again");
  }
  visit(after, "http://portal.example/club");
  visit(after, "http://portal.example/club");
  visit(before, "https://portal.example/error", 500);
  const batch = comparePages(before, after, {page: url + "#top"});
  assert.deepEqual([batch.pages.length, batch.previousOnly, batch.currentOnly, batch.selectedIndex], [2, 2, 1, 1]);
  const selected = batch.pages[batch.selectedIndex];
  assert.equal(selected.input.current.headers["x-content-type-options"], null);
  assert.doesNotMatch(JSON.stringify(batch), /secret-value/);
  assert.doesNotMatch(JSON.stringify(selected.input), /private-path/);
  assert.throws(() => comparePages(before, after, {page: "https://other.example/club"}), /일치하지 않습니다/);
});

test("disjoint captures report coverage and do not classify an unobserved page as resolved", () => {
  const before = example("before"), after = example("after");
  entry(after).request.url += "?new";
  assert.throws(() => comparePages(before, after), /이전에만 1개 · 현재에만 1개/);
});

test("query variants keep their own evidence when visits arrive in a different order", () => {
  const before = example("after");
  const second = structuredClone(entry(before));
  second.request.url += "?section=public";
  second.response.headers = [{name: "Content-Type", value: "text/html"}];
  before.log.entries.push(second);
  const after = structuredClone(before);
  after.log.entries.reverse();
  const result = comparePages(before, after, {page: second.request.url});
  assert.equal(result.selectedIndex, 0);
  assert.deepEqual(result.pages.map(p => {
    const report = analyze(p.input);
    return [report.currentIssues, report.added, report.resolved];
  }), [[2, 0, 0], [0, 0, 0]]);
});

test("the HAR pair yields three resolved settings, one persistent cookie issue and an unmeasured login rate", () => {
  const observations = compare(example("before"), example("after"), {cookieName: "session"});
  const report = analyze(observations);
  assert.equal(report.service, "portal.example");
  assert.deepEqual([report.previousIssues, report.currentIssues, report.resolved, report.added, report.unknown], [4, 1, 3, 0, 1]);
  assert.equal(report.rows.find(row => row.id === "COOKIE-01").status, "ongoing");
  assert.equal(report.rows.find(row => row.id === "AUTH-01").change, null);
});

test("Chrome-style sanitized input and ambiguity preserve unknown cookie flags", () => {
  const data = example("after");
  const r = entry(data).response;
  const flags = () => compare(data, data, {cookieName: "session"}).current.sessionCookie;
  assert.equal(compare(data, data).current.sessionCookie, undefined);
  r.cookies = [];
  assert.equal(flags(), undefined);
  r.cookies = [{name: "session", secure: true}, {name: "other", httpOnly: false}];
  assert.deepEqual(flags(), {secure: true});
  r.cookies.push({name: "session", secure: false, path: "/another"});
  assert.equal(flags(), undefined);
  r.cookies = [{name: "Session", httpOnly: false}];
  assert.equal(flags(), undefined);
});

test("verified absence, unavailable headers, duplicate values and a single known value have distinct evidence", () => {
  const data = example("before");
  const r = entry(data).response;
  const headers = () => compare(data, data).current.headers;
  assert.equal(headers()["x-content-type-options"], null);
  for (const missing of [undefined, [], [null]]) {
    r.headers = missing;
    assert.deepEqual(headers(), {});
  }
  r.headers = [{name: "REFERRER-POLICY", value: " NO-REFERRER "}, {name: "X-Content-Type-Options", value: ""}];
  assert.deepEqual(headers(), {"referrer-policy": "no-referrer"});
  r.headers.push({name: "Referrer-Policy", value: "unsafe-url"});
  assert.deepEqual(headers(), {});
  r.headers = [{name: "Referrer-Policy", value: "origin,strict-origin"}];
  assert.deepEqual(headers(), {"x-content-type-options": null});
});

test("only the last eligible HTML document for the exact URL in each file supplies evidence", () => {
  const a = example("before");
  const b = example("after");
  a.log.entries.push(structuredClone(entry(b)));
  for (const modify of [
    e => { e.request.method = "POST"; }, e => { e.response.status = 304; },
    e => { e.response.content.mimeType = "image/png"; }, e => { e._resourceType = "fetch"; }
  ]) {
    const irrelevant = structuredClone(entry(a));
    modify(irrelevant);
    a.log.entries.push(irrelevant);
  }
  assert.deepEqual(compare(a, b).baseline, compare(a, b).current);
  entry(b).request.url += "?version=2";
  assert.throws(() => compare(a, b), /같은 URL/);
});

test("multiple common pages require selection, and fragments do not identify separate network requests", () => {
  const data = example("after");
  const other = structuredClone(entry(data));
  other.request.url += "?version=2";
  other.response.headers = [{name: "Content-Type", value: "text/html"}];
  data.log.entries.push(other);
  assert.throws(() => compare(data, data), /공통 페이지가 2개/);
  assert.equal(compare(data, data, {page: other.request.url + "#top"}).current.headers["referrer-policy"], null);
  assert.throws(() => compare(data, data, {page: "https://other.example/"}), /일치하지 않습니다/);
});

test("repeated visits count as one common page and both modes select the last eligible response", () => {
  const before = example("before");
  const after = example("after");
  const latest = structuredClone(entry(after));
  latest.request.url += "#last-visit";
  latest.response.headers = [{name: "Content-Type", value: "text/html"}];
  after.log.entries.push(latest, {...latest, response: {...latest.response, status: 304}});
  const automatic = compare(before, after);
  assert.equal(automatic.current.headers["x-content-type-options"], null);
  const extra = structuredClone(entry(after));
  extra.request.url += "?second";
  before.log.entries.push(extra);
  after.log.entries.push(extra, extra);
  assert.throws(() => compare(before, after), /공통 페이지가 2개/);
  assert.deepEqual(compare(before, after, {page: latest.request.url}), automatic);
});

test("exports contain only the selected host, the allowlisted header evidence, and explicit cookie flags", () => {
  const data = example("after");
  const e = entry(data);
  e.request.url = "https://portal.example/private-marker?ticket=private-marker";
  e.request.headers = [{name: "Authorization", value: "private-marker"}];
  e.request.postData = {text: "private-marker"};
  e.response.content.text = "private-marker";
  e.response.cookies[0].value = "private-marker";
  e.response.headers.push({name: "Set-Cookie", value: "private-marker"});
  e.response.headers.find(h => h.name === "Referrer-Policy").value = "private-marker";
  const input = compare(data, data, {cookieName: "session"});
  assert.doesNotMatch(JSON.stringify(input), /private-marker|Authorization|Set-Cookie/);
  assert.equal(input.current.headers["referrer-policy"], "표준 목록 외의 값");
  assert.equal(analyze(input).rows.find(row => row.id === "HDR-02").after.state, "review");
});

test("invalid archives and captures containing no eligible documents identify the input to replace", () => {
  assert.throws(() => compare({}, example("after")), /이전 HAR/);
  assert.throws(() => compare(example("before"), {log: {entries: []}}), /현재 HAR/);
  const data = example("after");
  entry(data).request.url = "file:///tmp/example";
  assert.throws(() => compare(data, data), /문서를 찾지 못했습니다/);
});

test("a single Content-Type identifies HTML when capture metadata is empty", () => {
  const data = example("after");
  const r = entry(data).response;
  r.content.mimeType = "";
  r.headers = [{name: "content-TYPE", value: "Text/HTML; charset=UTF-8"},
    {name: " X-Content-Type-Options ", value: "nosniff"}];
  assert.equal(compare(data, data).current.headers["x-content-type-options"], "nosniff");
  r.content.mimeType = "image/png";
  assert.throws(() => compare(data, data), /문서를 찾지 못했습니다/);
  delete r.content;
  r.headers.push({name: "Content-Type", value: "image/png"});
  assert.throws(() => compare(data, data), /문서를 찾지 못했습니다/);
});

test("a cookie with a different scope cannot resolve an older cookie's failing flags", () => {
  const b = example("before");
  const a = example("after");
  const oldCookie = entry(b).response.cookies[0];
  const newCookie = entry(a).response.cookies[0];
  Object.assign(oldCookie, {domain: ".PORTAL.EXAMPLE", path: "/staff"});
  Object.assign(newCookie, {domain: "portal.example", path: "/club"});
  const comparePair = () => compare(b, a, {cookieName: "session"});
  const setting = () => analyze(comparePair()).rows.find(row => row.id === "COOKIE-02");
  assert.equal(setting().before.state, "unknown");
  assert.equal(setting().status, "clear");
  assert.equal(comparePair().current.sessionCookie.secure, true);
  newCookie.path = oldCookie.path;
  assert.equal(setting().status, "resolved");
  newCookie.domain = "example";
  assert.equal(setting().before.state, "unknown");
  delete newCookie.domain;
  assert.equal(setting().before.state, "unknown");
});

test("a deletion cookie is not evidence of current protection; historical evidence uses capture time", () => {
  const b = example("before");
  const a = example("after");
  const cookie = entry(a).response.cookies[0];
  entry(a).startedDateTime = "2020-01-01T12:00:00Z";
  const row = () => analyze(compare(b, a, {cookieName: "session"})).rows.find(r => r.id === "COOKIE-02");
  cookie.expires = "2019-12-31T23:59:59Z";
  assert.equal(row().status, "unknown");
  cookie.expires = "2020-01-02T00:00:00Z";
  assert.equal(row().status, "resolved");
});
