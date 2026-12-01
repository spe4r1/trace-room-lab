/* Convert two saved HTTP Archives into the input consumed by TraceEngine. */
const TraceHar = (() => {
  const knownHeaders = {
    "x-content-type-options": ["nosniff"],
    "referrer-policy": ["no-referrer", "no-referrer-when-downgrade", "same-origin", "origin",
      "strict-origin", "origin-when-cross-origin", "strict-origin-when-cross-origin", "unsafe-url"]
  };

  function pageKey(raw) {
    if (typeof raw !== "string") return null;
    try {
      const url = new URL(raw);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
      url.hash = "";
      return url.href;
    } catch {
      return null;
    }
  }

  function namedHeaders(headers, name) {
    if (!Array.isArray(headers)) return [];
    return headers.filter(h => typeof h?.name === "string" && h.name.trim().toLowerCase() === name);
  }

  function mediaType(response) {
    let value = response.content?.mimeType;
    if (typeof value !== "string" || !value.trim()) {
      const types = namedHeaders(response.headers, "content-type");
      if (types.length !== 1 || typeof types[0].value !== "string") return "";
      value = types[0].value;
    }
    return value.split(";", 1)[0].trim().toLowerCase();
  }

  function pages(archive, label) {
    const entries = archive?.log?.entries;
    if (!Array.isArray(entries)) throw Error(label + " HAR에 네트워크 기록(log.entries)이 없습니다.");
    const found = new Map();
    for (const entry of entries) {
      const response = entry?.response;
      if (entry?.request?.method !== "GET" || response?.status !== 200) continue;
      if (entry._resourceType && (typeof entry._resourceType !== "string" || entry._resourceType.toLowerCase() !== "document")) continue;
      if (!["text/html", "application/xhtml+xml"].includes(mediaType(response))) continue;
      const url = pageKey(entry.request.url);
      // Repeated visits to a page use the last matching document in file order.
      if (url) found.set(url, entry);
    }
    if (!found.size) throw Error(label + " HAR에서 상태 200인 GET HTML 문서를 찾지 못했습니다.");
    return found;
  }

  function headerEvidence(headers) {
    const result = {};
    if (!Array.isArray(headers) || !headers.length ||
        !headers.every(h => typeof h?.name === "string" && h.name.trim())) return result;
    for (const [name, allowed] of Object.entries(knownHeaders)) {
      const matches = namedHeaders(headers, name);
      if (!matches.length) {
        result[name] = null;
        continue;
      }
      const value = matches[0].value;
      if (matches.length !== 1 || typeof value !== "string" || !value.trim() || value.includes(",")) continue;
      const normalized = value.trim().toLowerCase();
      result[name] = allowed.includes(normalized) ? normalized : "표준 목록 외의 값";
    }
    return result;
  }

  function selectedCookie(entry, name) {
    const cookies = entry.response.cookies;
    if (!name || !Array.isArray(cookies)) return null;
    const matches = cookies.filter(cookie => cookie?.name === name);
    if (matches.length !== 1) return null;
    const cookie = matches[0];
    if (typeof cookie.expires === "string" && typeof entry.startedDateTime === "string" &&
        Date.parse(cookie.expires) <= Date.parse(entry.startedDateTime)) return null;
    if ([cookie.domain, cookie.path].some(value => value != null && typeof value !== "string")) return null;
    return cookie;
  }

  function sameCookieScope(first, second) {
    const domain = cookie => (cookie.domain || "").toLowerCase().replace(/^\./, "");
    return domain(first) === domain(second) && (first.path || "") === (second.path || "");
  }

  function snapshot(entry, cookie) {
    const result = { headers: headerEvidence(entry.response.headers) };
    if (cookie) {
      const flags = {};
      for (const flag of ["httpOnly", "secure"]) {
        if (typeof cookie[flag] === "boolean") flags[flag] = cookie[flag];
      }
      if (Object.keys(flags).length) result.sessionCookie = flags;
    }
    return result;
  }

  function compare(baseline, current, { page = "", cookieName = "" } = {}) {
    const before = pages(baseline, "이전");
    const after = pages(current, "현재");
    const common = [...before.keys()].filter(key => after.has(key));
    if (!common.length) throw Error("두 HAR에 같은 URL의 HTML 문서가 없습니다. 같은 페이지의 기록을 선택하세요.");
    let key = common[0];
    if (page.trim()) {
      key = pageKey(page.trim());
      if (!before.has(key) || !after.has(key)) throw Error("입력한 페이지 URL이 두 기록에서 일치하지 않습니다. 쿼리 문자열도 확인하세요.");
    } else if (common.length > 1) {
      throw Error("공통 페이지가 " + common.length + "개입니다. 비교할 페이지 URL을 입력하세요.");
    }
    const host = new URL(key).host;
    const oldEntry = before.get(key);
    const newEntry = after.get(key);
    const name = cookieName.trim();
    const previousCookie = selectedCookie(oldEntry, name);
    const currentCookie = selectedCookie(newEntry, name);
    const changedScope = previousCookie && currentCookie && !sameCookieScope(previousCookie, currentCookie);
    return {
      service: host.length <= 80 ? host : "HAR 페이지 비교",
      baseline: snapshot(oldEntry, changedScope ? null : previousCookie),
      current: snapshot(newEntry, currentCookie)
    };
  }
  return { compare };
})();
if (typeof module !== "undefined") module.exports = TraceHar;
