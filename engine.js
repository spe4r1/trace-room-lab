/* Browser and Node share the same offline review engine. */
const TraceEngine = (() => {
  const agents = { header: "응답 헤더", cookie: "세션 쿠키", auth: "인증 로그" };
  const statuses = {
    added: "신규", ongoing: "지속", unverified: "이전 기록 부족",
    resolved: "개선", unknown: "판단 보류", clear: "충족"
  };
  const sources = {
    header: "https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html",
    cookie: "https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html",
    auth: "https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html"
  };
  const unknown = (text = "수집 기록 없음") => ({ state: "unknown", text });
  const observed = (ok, text) => ({ state: ok ? "pass" : "review", text });
  const percent = fraction => Number((fraction * 100).toFixed(1));
  const policies = ["no-referrer", "same-origin", "strict-origin", "strict-origin-when-cross-origin"];

  function headerCheck(key, accepts) {
    return snapshot => {
      const value = snapshot.headers?.[key];
      if (value === undefined) return unknown();
      if (value === null) return observed(false, "헤더 미설정");
      return observed(accepts(value.trim().toLowerCase()), value || "빈 헤더 값");
    };
  }
  function cookieFlag(key, label) {
    return snapshot => {
      const value = snapshot.sessionCookie?.[key];
      return value == null ? unknown() : observed(value, label + (value ? " 설정됨" : " 미설정"));
    };
  }
  function authRate(snapshot) {
    const window = snapshot.auth15m;
    if (!window) return unknown();
    if (!window.attempts) return unknown("15분간 로그인 시도 0건");
    const rate = window.failures / window.attempts;
    return {
      ...observed(!(window.failures >= 5 && rate >= 0.2),
        `15분간 ${window.attempts}회 중 ${window.failures}회 실패 (${percent(rate)}%)`),
      rate
    };
  }
  const checks = {
    auth: [
      { id: "AUTH-01", title: "로그인 실패율", inspect: authRate,
        purpose: "15분간 실패가 5건 이상이고 실패율이 20% 이상이면 집계 구간을 검토합니다.",
        action: "같은 시간대의 로그인 오류와 배포 기록을 대조하세요. 사용자 입력 오류와 인증 서비스 장애도 실패율을 높일 수 있습니다." }
    ],
    cookie: [
      { id: "COOKIE-01", title: "세션 쿠키의 HttpOnly", inspect: cookieFlag("httpOnly", "HttpOnly"),
        purpose: "브라우저 스크립트가 세션 쿠키를 읽을 수 있는지 확인합니다.",
        action: "서버의 세션 쿠키 설정에 HttpOnly를 적용하고, 다음 배포 응답에서 속성을 다시 확인하세요." },
      { id: "COOKIE-02", title: "세션 쿠키의 Secure", inspect: cookieFlag("secure", "Secure"),
        purpose: "세션 쿠키 전송을 HTTPS 연결로 제한하는 속성을 확인합니다.",
        action: "HTTPS 환경에서 발급하는 세션 쿠키에 Secure 속성을 적용하세요." }
    ],
    header: [
      { id: "HDR-01", title: "MIME 형식 추측 방지", inspect: headerCheck("x-content-type-options", v => v === "nosniff"),
        purpose: "응답에 X-Content-Type-Options 헤더와 nosniff 값이 있는지 확인합니다.",
        action: "실제 콘텐츠에 맞는 Content-Type을 보내고 X-Content-Type-Options 헤더를 nosniff로 설정하세요." },
      { id: "HDR-02", title: "리퍼러 전송 정책", inspect: headerCheck("referrer-policy", v => policies.includes(v)),
        purpose: "응답이 프로젝트에서 채택한 네 가지 단일 리퍼러 정책 중 하나를 명시하는지 확인합니다.",
        action: "서비스의 외부 링크 정책을 확인한 뒤 strict-origin-when-cross-origin 등 프로젝트에서 허용하는 값을 명시하세요." }
    ]
  };
  function objectKeys(value, allow, path) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw Error(path + "에 객체가 필요합니다.");
    if (Object.keys(value).some(k => !allow.includes(k))) throw Error(path + "에 지원하지 않는 필드가 있습니다. 예시 파일의 필드를 사용하세요.");
  }
  function validateSnapshot(snapshot, path) {
    objectKeys(snapshot, ["headers", "sessionCookie", "auth15m"], path);
    if ("headers" in snapshot) {
      objectKeys(snapshot.headers, ["x-content-type-options", "referrer-policy"], path + ".headers");
      for (const value of Object.values(snapshot.headers)) {
        if (value !== null && (typeof value !== "string" || value.length > 160 || /[\x00-\x1F\x7F]/.test(value))) {
          throw Error("헤더 값은 160자 이하의 한 줄 문자열 또는 null이어야 합니다.");
        }
      }
    }
    if ("sessionCookie" in snapshot) {
      objectKeys(snapshot.sessionCookie, ["secure", "httpOnly"], path + ".sessionCookie");
      if (!Object.values(snapshot.sessionCookie).every(v => v === null || typeof v === "boolean")) {
        throw Error("쿠키 속성에는 true, false 또는 null을 사용하세요.");
      }
    }
    if ("auth15m" in snapshot) {
      objectKeys(snapshot.auth15m, ["attempts", "failures"], path + ".auth15m");
      const { attempts, failures } = snapshot.auth15m;
      if (![attempts, failures].every(v => Number.isSafeInteger(v) && v >= 0) || failures > attempts) {
        throw Error("15분 집계에는 총 시도 수와 실패 수가 필요하며, 실패 수는 총 시도 수를 넘을 수 없습니다.");
      }
    }
  }
  function validate(input) {
    objectKeys(input, ["service", "baseline", "current"], "입력");
    if (typeof input.service !== "string" || !input.service.trim() || input.service.length > 80 ||
        /[\x00-\x1F\x7F]/.test(input.service)) throw Error("서비스 이름은 1~80자의 한 줄 텍스트로 입력하세요.");
    validateSnapshot(input.baseline, "baseline");
    validateSnapshot(input.current, "current");
  }
  function transition(before, after) {
    if (after === "unknown") return "unknown";
    if (after === "pass") return before === "review" ? "resolved" : "clear";
    if (before === "unknown") return "unverified";
    return before === "review" ? "ongoing" : "added";
  }
  const priority = ["added", "ongoing", "unverified", "unknown", "resolved", "clear"];
  function review(agent, baseline, current) {
    return checks[agent].map(rule => {
      const before = rule.inspect(baseline);
      const after = rule.inspect(current);
      const status = transition(before.state, after.state);
      const change = before.rate !== undefined && after.rate !== undefined
        ? Math.round((after.rate - before.rate) * 1000) / 10 : null;
      return { id: rule.id, title: rule.title, agent, purpose: rule.purpose, action: rule.action,
        before, after, status, change, source: sources[agent] };
    });
  }
  function analyze(input) {
    validate(input);
    const rows = Object.keys(checks).flatMap(agent => review(agent, input.baseline, input.current))
      .sort((a, b) => priority.indexOf(a.status) - priority.indexOf(b.status));
    return {
      service: input.service.trim(), rows,
      currentIssues: rows.filter(row => row.after.state === "review").length,
      previousIssues: rows.filter(row => row.before.state === "review").length,
      resolved: rows.filter(row => row.status === "resolved").length,
      added: rows.filter(row => row.status === "added").length,
      unknown: rows.filter(row => row.status === "unknown").length
    };
  }
  function rateChange(row) {
    if (row.change === null) return "";
    if (row.change === 0) return "두 구간의 실패율이 같습니다.";
    return `실패율이 ${Math.abs(row.change)}%p ${row.change > 0 ? "상승" : "하락"}했습니다.`;
  }
  return { agents, statuses, analyze, rateChange };
})();
if (typeof module !== "undefined") module.exports = TraceEngine;
