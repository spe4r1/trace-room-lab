const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { analyze } = require("../engine");
const examples = require("../examples");

const script = path.resolve(__dirname, "../.agents/skills/trace-room-review/scripts/review.cjs");
function invoke(...args) {
  return spawnSync(process.execPath, [script, ...args], { cwd: os.tmpdir(), encoding: "utf8" });
}

test("the skill labels each demo and returns the browser engine's evidence", () => {
  for (const [name, input] of Object.entries(examples)) {
    const result = invoke("--demo", name);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {input: {kind: "demo", name}, ...analyze(input)});
  }
});

test("local file input preserves missing observations and rejects invalid records without a report", t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "trace-room-skill-"));
  const file = path.join(directory, "배포 기록.json");
  t.after(() => {
    fs.rmSync(file, {force: true});
    fs.rmdirSync(directory);
  });
  const input = { service: "실습", baseline: {}, current: { sessionCookie: { httpOnly: false } } };
  fs.writeFileSync(file, "\uFEFF" + JSON.stringify(input));
  const valid = invoke("--file", file);
  assert.equal(valid.status, 0, valid.stderr);
  assert.deepEqual(JSON.parse(valid.stdout), {input: {kind: "file"}, ...analyze(input)});
  for (const invalid of ['{"service": "private-example",oops}', " ".repeat(65537), '{"service":"실습"}']) {
    fs.writeFileSync(file, invalid);
    const rejected = invoke("--file", file);
    assert.equal(rejected.status, 1);
    assert.equal(rejected.stdout, "");
    assert.ok(rejected.stderr.trim());
    assert.doesNotMatch(rejected.stderr, /private-example/);
  }
});

test("missing arguments and unknown demos never substitute a demonstration for user data", () => {
  for (const args of [[], ["--demo", "__proto__"], ["--file", ""], ["--demo", "fixed", "unexpected"]]) {
    const result = invoke(...args);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
  }
});
