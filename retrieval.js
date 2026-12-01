/* Nearest-example intent retrieval with character n-gram TF-IDF and cosine similarity. */
const TraceSearch = (() => {
  const examples = {
    "AUTH-01": ["로그인 실패가 늘었어", "인증 실패율을 알려줘", "로그인 오류가 증가했나", "로그인 시도와 실패 횟수", "로그인 통계", "인증 로그 이상", "로그인 실패가 줄었어", "login failure rate"],
    "COOKIE-01": ["HttpOnly 설정을 확인해 줘", "스크립트가 세션 쿠키를 읽을 수 있어", "자바스크립트 쿠키 접근 제한", "httponly cookie"],
    "COOKIE-02": ["Secure 쿠키가 설정됐어", "HTTPS에서만 전송되는 쿠키", "쿠키의 보안 전송 속성", "secure cookie"],
    "HDR-01": ["MIME 타입 추측 차단", "콘텐츠 형식 추측을 막았어", "nosniff 응답 값", "X-Content-Type-Options"],
    "HDR-02": ["리퍼러 정책은 어때", "리퍼러 전송 범위", "이전 페이지 주소 전달", "referrer-policy"],
    cookie: ["세션 쿠키 상태", "쿠키 점검 결과", "쿠키 설정을 보여줘", "세션 속성 전체"],
    header: ["응답 헤더 상태", "헤더 점검 결과", "웹 응답 설정", "헤더 설정 전체"],
    fixed: ["배포 후 개선된 항목", "어떤 문제가 해결됐어", "수정한 부분을 보여줘", "무엇이 좋아졌어"],
    priority: ["무엇부터 고칠까", "조치 우선순위", "남은 문제는 뭐야", "어디부터 확인할까", "지금 확인할 문제"],
    coverage: ["전부 통과했어", "모두 통과한 거야", "점검을 다 통과했나요", "조치 필요가 0건이면 다 통과한 거야", "몇 개가 기준을 충족했어", "판정 가능한 항목은 몇 개야"],
    missing: ["어떤 기록이 부족해", "판단 보류 이유", "빠진 증거를 보여줘", "미수집 항목", "수집되지 않은 기록"]
  };
  const groups = {
    fixed: ["개선된 항목", row => row.status === "resolved"],
    priority: ["먼저 확인할 항목", row => row.after.state === "review"],
    missing: ["추가 기록이 필요한 항목", row => row.status === "unknown" || row.before.state === "unknown"],
    header: ["응답 헤더 점검 결과", row => row.agent === "header"],
    cookie: ["세션 쿠키 점검 결과", row => row.agent === "cookie"]
  };
  const stopWords = new Set(["알려줘", "보여줘", "어떤", "있어", "확인해", "어때", "줘"]);
  function tokens(text) {
    const words = text.normalize("NFKC").toLowerCase().match(/[a-z0-9가-힣]+/gu) || [];
    const counts = new Map();
    for (const word of words) {
      if (stopWords.has(word)) continue;
      const padded = "^" + word + "$";
      for (const size of [2, 3]) {
        for (let i = 0; i <= padded.length - size; i++) {
          const gram = padded.slice(i, i + size);
          counts.set(gram, (counts.get(gram) || 0) + 1);
        }
      }
    }
    return counts;
  }
  function normalizeWeights(counts, index) {
    let squared = 0;
    for (const [term, count] of counts) {
      const idf = index.terms.get(term)?.idf ?? index.unseenIdf;
      const weight = (1 + Math.log(count)) * idf;
      counts.set(term, weight);
      squared += weight * weight;
    }
    const length = Math.sqrt(squared) || 1;
    for (const [term, weight] of counts) counts.set(term, weight / length);
    return counts;
  }
  function buildIndex() {
    const corpus = Object.entries(examples).flatMap(([intent, phrases]) =>
      phrases.map(phrase => ({ intent, counts: tokens(phrase) })));
    const frequencies = new Map();
    for (const { counts } of corpus) {
      for (const term of counts.keys()) frequencies.set(term, (frequencies.get(term) || 0) + 1);
    }
    const index = { terms: new Map(), intents: corpus.map(doc => doc.intent), unseenIdf: 1 + Math.log(1 + corpus.length) };
    for (const [term, frequency] of frequencies) {
      index.terms.set(term, { idf: 1 + Math.log((1 + corpus.length) / (1 + frequency)), matches: [] });
    }
    corpus.forEach(({ counts }, doc) => {
      for (const [term, weight] of normalizeWeights(counts, index)) {
        index.terms.get(term).matches.push({ doc, weight });
      }
    });
    return index;
  }
  let searchIndex;
  function requestedIds(question) {
    const text = question.slice(0, 240).normalize("NFKC").toUpperCase();
    const ids = text.match(/(?<![A-Z0-9_-])(?:AUTH|COOKIE|HDR)-[0-9]+(?![A-Z0-9_-])/g) || [];
    return [...new Set(ids)];
  }
  function similarIntent(question) {
    const counts = tokens(question.trim().slice(0, 240));
    if (!counts.size) return null;
    searchIndex ??= buildIndex();
    const scores = new Float64Array(searchIndex.intents.length);
    for (const [term, weight] of normalizeWeights(counts, searchIndex)) {
      const termInfo = searchIndex.terms.get(term);
      if (!termInfo) continue;
      for (const match of termInfo.matches) scores[match.doc] += weight * match.weight;
    }
    // Iterating in corpus order preserves the original tie-breaking rule.
    let best = 0;
    for (let i = 1; i < scores.length; i++) {
      if (scores[i] > scores[best]) best = i;
    }
    return scores[best] >= 0.28 ? searchIndex.intents[best] : null;
  }
  function route(question) {
    const ids = requestedIds(question);
    if (!ids.length) return similarIntent(question);
    return ids.length === 1 && Object.hasOwn(examples, ids[0]) ? ids[0] : null;
  }
  function answer(question, report) {
    const ids = requestedIds(question);
    if (ids.length) {
      const evidence = new Map(report.rows.map(row => [row.id, row]));
      const rows = ids.filter(id => evidence.has(id)).map(id => evidence.get(id));
      const missing = ids.filter(id => !evidence.has(id));
      return {
        title: rows.length ? "지정한 점검 항목" : "지정한 점검 ID를 찾지 못했습니다.",
        rows, note: missing.length ? `현재 기록에 없는 ID · ${missing.join(", ")}` : ""
      };
    }
    const intent = similarIntent(question);
    if (intent === "coverage") {
      const rows = report.rows.filter(row => row.after.state !== "pass");
      const total = report.rows.length;
      return {
        title: `현재 점검 ${total}개 중 ${total - rows.length}개 충족`,
        note: `판정 가능 ${total - report.unknown}개 · 조치 필요 ${report.currentIssues}개 · 판단 보류 ${report.unknown}개`,
        rows
      };
    }
    if (!intent) return { title: "관련 근거를 찾지 못했습니다.", rows: [], note: "로그인 실패율, 쿠키 속성, 응답 헤더, 조치 순서 중 하나를 질문해 보세요." };
    const [title, select] = groups[intent] || ["질문과 연결된 점검 결과", row => row.id === intent];
    const rows = report.rows.filter(select);
    if (intent === "priority" && !rows.length && report.unknown) {
      return { title, rows, note: `확인된 조치 대상은 0개이며, 현재 기록이 부족한 ${report.unknown}개 항목은 판단 보류입니다.` };
    }
    return { title, rows, note: rows.length ? "" : "이번 두 기록에서 이 조건에 해당하는 항목은 0건입니다." };
  }
  return { route, answer };
})();
if (typeof module !== "undefined") module.exports = TraceSearch;
