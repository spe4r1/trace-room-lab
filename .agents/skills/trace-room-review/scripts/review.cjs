// Repository skill entry point. The browser and this command use the same rules.
const fs = require("node:fs");
const { analyze } = require("../../../../engine.js");
const examples = require("../../../../examples.js");

function readSnapshot(filename) {
  const fd = fs.openSync(filename, "r");
  try {
    const sizeLimit = 64 * 1024;
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw Error("입력으로 일반 JSON 파일을 지정하세요.");
    if (stat.size > sizeLimit) throw Error("64 KiB 이하의 JSON 파일을 선택하세요.");
    const contents = fs.readFileSync(fd, "utf8").replace(/^\uFEFF/, "");
    try {
      return JSON.parse(contents);
    } catch {
      throw Error("JSON 문법을 확인하세요.");
    }
  } finally {
    fs.closeSync(fd);
  }
}

function run(args) {
  const [mode, value] = args;
  if (args.length !== 2 || !value || !["--file", "--demo"].includes(mode)) {
    throw Error("사용법: review.cjs --file <JSON 파일> 또는 --demo <release|fixed|partial>");
  }
  if (mode === "--demo" && !Object.hasOwn(examples, value)) {
    throw Error("시연 기록은 release, fixed, partial 중 하나를 선택하세요.");
  }
  const demo = mode === "--demo";
  const input = demo ? examples[value] : readSnapshot(value);
  return { input: demo ? { kind: "demo", name: value } : { kind: "file" }, ...analyze(input) };
}

try {
  console.log(JSON.stringify(run(process.argv.slice(2)), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
