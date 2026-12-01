const byId = id => document.getElementById(id);
const { agents, statuses, analyze, rateChange } = TraceEngine;
let report;
let activeFilter = "all";
let imported = null;
let uploadVersion = 0;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function badge(row) {
  return el("span", "badge " + row.status, statuses[row.status]);
}
function evidenceCell(label, value) {
  const box = el("div", "observation");
  box.append(el("span", "meta", label), el("div", "observed-value", value));
  return box;
}
function actionLabel(row) {
  if (row.after.state === "unknown") return ["추가 수집", agents[row.agent] + " 담당자가 같은 서비스의 현재 관측값을 기록한 뒤 다시 불러오세요."];
  if (row.after.state === "review") return ["다음 조치", row.action];
  return ["재점검 기준", row.purpose];
}
function evidenceRow(row, expanded) {
  const details = el("details", "finding");
  details.open = expanded;
  const summary = el("summary", "finding-heading");
  const identity = el("div", "identity");
  identity.append(el("span", "code", row.id), el("span", "finding-title", row.title));
  summary.append(identity, badge(row), el("span", "chevron"));
  const body = el("div", "finding-body");
  const evidence = el("div", "observations");
  evidence.append(evidenceCell("이전 배포", row.before.text), evidenceCell("현재 배포", row.after.text));
  const [label, advice] = actionLabel(row);
  const action = el("p", "action-line");
  action.append(el("strong", "", label + " "), document.createTextNode(advice));
  body.append(evidence);
  if (rateChange(row)) body.append(el("p", "delta", rateChange(row)));
  const source = el("a", "source", "OWASP 참고 문서");
  source.href = row.source;
  source.target = "_blank";
  source.rel = "noopener noreferrer";
  body.append(action, source);
  details.append(summary, body);
  return details;
}
const filterRows = {
  all: () => true,
  review: row => row.after.state === "review",
  resolved: row => row.status === "resolved",
  unknown: row => row.after.state === "unknown"
};
function renderRows() {
  const visible = report.rows.filter(filterRows[activeFilter]);
  byId("count").textContent = visible.length + " / " + report.rows.length + "개 항목";
  for (const button of byId("filters").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(activeFilter === button.dataset.filter));
  }
  byId("rows").replaceChildren(...visible.map((row, i) => evidenceRow(row, i === 0)));
  if (!visible.length) byId("rows").append(el("p", "empty", "이 조건에 해당하는 점검 항목이 없습니다."));
}
function renderRoster() {
  const roster = byId("roster");
  roster.replaceChildren();
  const labels = {header: "HD", cookie: "CK", auth: "AU"};
  for (const [agent, name] of Object.entries(agents)) {
    const rows = report.rows.filter(row => row.agent === agent);
    const issues = rows.filter(row => row.after.state === "review").length;
    const missing = rows.filter(row => row.after.state === "unknown").length;
    const line = el("div", "agent");
    const state = [issues && "검토 " + issues, missing && "보류 " + missing].filter(Boolean).join(" · ");
    line.append(el("span", "agent-code", labels[agent]), el("strong", "", name), el("span", "agent-state", state || "전체 충족"));
    roster.append(line);
  }
}
function show(input, name) {
  const next = analyze(input);
  report = next;
  activeFilter = "all";
  byId("error").hidden = true;
  byId("service").textContent = next.service;
  byId("origin").textContent = name;
  byId("issues").textContent = next.currentIssues;
  byId("resolved").textContent = next.resolved;
  byId("added").textContent = next.added;
  byId("previous").textContent = "이전 배포 " + next.previousIssues + "건";
  byId("answer").replaceChildren();
  byId("question").value = "";
  renderRows();
  renderRoster();
}
function ask(question) {
  const search = TraceSearch.answer(question, report);
  const container = byId("answer");
  container.replaceChildren(el("h3", "", search.title));
  if (search.note) container.append(el("p", "", search.note));
  for (const row of search.rows) {
    const item = el("div", "answer-item");
    item.append(el("span", "code", row.id), el("b", "", row.title + " · " + statuses[row.status]),
      el("p", "", "이전 " + row.before.text + " → 현재 " + row.after.text + ". " + rateChange(row)),
      el("p", "", actionLabel(row)[1]));
    container.append(item);
  }
}
function save(text, type, filename) {
  const url = URL.createObjectURL(new Blob([text], {type}));
  const link = el("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
byId("sample").addEventListener("change", event => {
  ++uploadVersion;
  const sample = event.target.value;
  show(sample === "imported" ? imported : TraceExamples[sample], sample === "imported" ? "내 기록" : "시연 데이터");
});
byId("upload").addEventListener("change", async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  const version = ++uploadVersion;
  try {
    if (file.size > 65536) throw Error("64 KB 이하의 JSON 파일을 선택하세요.");
    const text = await file.text();
    if (version !== uploadVersion) return;
    let input;
    try { input = JSON.parse(text.replace(/^\uFEFF/, "")); }
    catch { throw Error("유효한 JSON 파일을 선택하세요. 다운로드한 예시의 형식을 확인하세요."); }
    show(input, "내 기록");
    imported = input;
    if (!byId("sample").querySelector('[value="imported"]')) {
      byId("sample").add(new Option("불러온 기록", "imported"));
    }
    byId("sample").value = "imported";
  } catch (error) {
    if (version !== uploadVersion) return;
    byId("error").textContent = error.message;
    byId("error").hidden = false;
  }
});
byId("filters").addEventListener("click", event => {
  const key = event.target.closest("button")?.dataset.filter;
  if (!key) return;
  activeFilter = key;
  renderRows();
});
byId("ask-form").addEventListener("submit", event => {
  event.preventDefault();
  ask(byId("question").value);
});
document.querySelector(".suggestions").addEventListener("click", event => {
  if (event.target.tagName !== "BUTTON") return;
  byId("question").value = event.target.textContent;
  ask(event.target.textContent);
});
byId("example-download").addEventListener("click", () => {
  save(JSON.stringify(TraceExamples.release, null, 2) + "\n", "application/json", "trace-example.json");
});
byId("export").addEventListener("click", () => {
  const lines = ["TraceRoom 배포 보안 리뷰", report.service, "",
    `이전 조치 필요 ${report.previousIssues}건 / 현재 ${report.currentIssues}건 / 개선 ${report.resolved}건 / 신규 ${report.added}건 / 현재 판단 보류 ${report.unknown}건`, ""];
  for (const row of report.rows) {
    const [label, advice] = actionLabel(row);
    lines.push(`[${row.id}] ${row.title} · ${statuses[row.status]}`, "이전  " + row.before.text, "현재  " + row.after.text);
    if (rateChange(row)) lines.push(rateChange(row));
    lines.push(label + "  " + advice, "참고  " + row.source, "");
  }
  save("\uFEFF" + lines.join("\r\n"), "text/plain;charset=utf-8", "trace-room-report.txt");
});
show(TraceExamples.release, "시연 데이터");
