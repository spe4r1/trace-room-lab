const byId = id => document.getElementById(id);
const { agents, statuses, analyze, rateChange } = TraceEngine;
let report;
let findingNodes;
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
function evidenceRow(row) {
  const details = el("details", "finding");
  details.dataset.status = row.status;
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
  const change = rateChange(row);
  if (change) body.append(el("p", "delta", change));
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
  const nodes = visible.map(row => findingNodes.get(row.id));
  nodes.forEach((node, index) => { node.open = index === 0; });
  byId("rows").replaceChildren(...nodes);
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
function show(next, name) {
  report = next;
  activeFilter = "all";
  byId("error").hidden = true;
  byId("service").textContent = next.service;
  byId("origin").textContent = name;
  const evaluated = next.rows.length - next.unknown;
  const total = next.rows.length;
  byId("check-total").textContent = total;
  byId("review-total").textContent = next.currentIssues;
  byId("pass-total").textContent = evaluated - next.currentIssues;
  byId("unknown-total").textContent = next.unknown;
  const ring = byId("state-ring");
  ring.style.setProperty("--review-end", (100 * next.currentIssues / total) + "%");
  ring.style.setProperty("--pass-end", (100 * evaluated / total) + "%");
  byId("coverage").textContent = `현재 ${evaluated}/${next.rows.length}개 판정` + (next.unknown ? ` · ${next.unknown}개 보류` : "");
  byId("har-download").hidden = name !== "HAR 기록";
  byId("har-pages").hidden = name !== "HAR 기록";
  byId("evidence-question").textContent = next.unknown ? "전부 통과했어?" : "로그인 실패가 늘었어?";
  byId("issues").textContent = next.currentIssues;
  byId("resolved").textContent = next.resolved;
  byId("added").textContent = next.added;
  byId("previous").textContent = "이전 배포 " + next.previousIssues + "건";
  byId("answer").replaceChildren();
  byId("question").value = "";
  findingNodes = new Map(next.rows.map(row => [row.id, evidenceRow(row)]));
  renderRows();
  renderRoster();
}
function showImported() {
  const selected = imported.pages ? imported.pages[byId("har-detail").selectedIndex] : imported;
  show(selected.report, imported.label);
}
function selectImport(record) {
  if (imported?.pages && !record.pages) {
    byId("har-detail").replaceChildren();
    byId("har-scope").textContent = "";
  }
  imported = record;
  let option = byId("sample").querySelector('[value="imported"]');
  if (!option) {
    option = new Option("", "imported");
    byId("sample").add(option);
  }
  option.textContent = record.label === "HAR 기록" ? "불러온 HAR 비교" : "불러온 기록";
  byId("sample").value = "imported";
  showImported();
}
function selectHar({ pages, previousOnly, currentOnly, selectedIndex }) {
  const options = document.createDocumentFragment();
  let priorityIndex = 0;
  let regressedPages = 0;
  for (const [index, page] of pages.entries()) {
    const next = analyze(page.input);
    page.report = next;
    if (next.added) regressedPages++;
    const best = pages[priorityIndex].report;
    if (next.added > best.added || (next.added === best.added && next.currentIssues > best.currentIssues)) priorityIndex = index;
    options.append(new Option(`${index + 1}. ${page.label} · 신규 ${next.added}건 · 조치 필요 ${next.currentIssues}건`, String(index)));
  }
  const scope = `공통 ${pages.length}개 · 이전에만 ${previousOnly}개 · 현재에만 ${currentOnly}개 · 신규 문제가 있는 페이지 ${regressedPages}개`;
  byId("har-scope").textContent = scope;
  byId("har-detail").replaceChildren(options);
  byId("har-detail").selectedIndex = selectedIndex ?? priorityIndex;
  selectImport({ label: "HAR 기록", pages, scope });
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
  if (sample === "imported") showImported();
  else show(analyze(TraceExamples[sample]), "시연 데이터");
});
byId("har-detail").addEventListener("change", () => {
  ++uploadVersion;
  showImported();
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
    selectImport({ label: "내 기록", report: analyze(input) });
  } catch (error) {
    if (version !== uploadVersion) return;
    byId("error").textContent = error.message;
    byId("error").hidden = false;
  }
});

const harDialog = byId("har-dialog");
const harForm = byId("har-form");
const harSubmit = byId("submit-har");
function resetHarFeedback() {
  ++uploadVersion;
  byId("har-error").hidden = true;
  harSubmit.disabled = false;
  harSubmit.textContent = "두 기록 비교";
}
byId("open-har").addEventListener("click", () => {
  resetHarFeedback();
  harDialog.showModal();
});
byId("cancel-har").addEventListener("click", () => harDialog.close());
harDialog.addEventListener("close", () => {
  harForm.reset();
  resetHarFeedback();
});
harForm.addEventListener("input", resetHarFeedback);
async function readHar(file, label) {
  if (!file || file.size > 20 * 1024 * 1024) throw Error(label + " 기록은 20 MiB 이하의 HAR 파일로 선택하세요.");
  const text = await file.text();
  try { return JSON.parse(text.replace(/^\uFEFF/, "")); }
  catch { throw Error(label + " 파일의 HAR JSON 문법을 확인하세요."); }
}
harForm.addEventListener("submit", async event => {
  event.preventDefault();
  const version = ++uploadVersion;
  const options = { page: byId("har-page").value, cookieName: byId("har-cookie").value };
  byId("har-error").hidden = true;
  harSubmit.disabled = true;
  harSubmit.textContent = "기록 읽는 중…";
  try {
    const [before, after] = await Promise.all([
      readHar(byId("har-before").files[0], "이전"), readHar(byId("har-after").files[0], "현재")
    ]);
    if (version !== uploadVersion || !harDialog.open) return;
    selectHar(TraceHar.comparePages(before, after, options));
    harDialog.close();
  } catch (error) {
    if (version !== uploadVersion || !harDialog.open) return;
    byId("har-error").textContent = error.message;
    byId("har-error").hidden = false;
  } finally {
    if (version === uploadVersion) {
      harSubmit.disabled = false;
      harSubmit.textContent = "두 기록 비교";
    }
  }
});
byId("filters").addEventListener("click", event => {
  const key = event.target.closest("button")?.dataset.filter;
  if (!key || key === activeFilter) return;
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
byId("har-download").addEventListener("click", () => {
  const selected = imported.pages[byId("har-detail").selectedIndex];
  save(JSON.stringify(selected.input, null, 2) + "\n", "application/json", "trace-har-review.json");
});
function appendReport(lines, report) {
  lines.push(report.service, "",
    `이전 조치 필요 ${report.previousIssues}건 / 현재 ${report.currentIssues}건 / 개선 ${report.resolved}건 / 신규 ${report.added}건 / 현재 판단 보류 ${report.unknown}건`, "");
  for (const row of report.rows) {
    const [label, advice] = actionLabel(row);
    lines.push(`[${row.id}] ${row.title} · ${statuses[row.status]}`, "이전  " + row.before.text, "현재  " + row.after.text);
    const change = rateChange(row);
    if (change) lines.push(change);
    lines.push(label + "  " + advice, "참고  " + row.source, "");
  }
}
byId("export").addEventListener("click", () => {
  const lines = ["TraceRoom 배포 보안 리뷰"];
  if (byId("sample").value === "imported" && imported.pages) {
    lines.push(imported.scope, "");
    imported.pages.forEach((page, index) => {
      lines.push(`페이지 ${index + 1}`);
      appendReport(lines, page.report);
    });
  } else {
    appendReport(lines, report);
  }
  save("\uFEFF" + lines.join("\r\n"), "text/plain;charset=utf-8", "trace-room-report.txt");
});
show(analyze(TraceExamples.release), "시연 데이터");
