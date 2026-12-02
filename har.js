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

  function entriesOf(archive, label) {
    const entries = archive?.log?.entries;
    if (!Array.isArray(entries)) throw Error(label + " HAR에 네트워크 기록(log.entries)이 없습니다.");
    return entries;
  }

  function documentKey(entry, knownPages) {
    const response = entry?.response;
    if (entry?.request?.method !== "GET" || response?.status !== 200) return null;
    if (entry._resourceType && (typeof entry._resourceType !== "string" || entry._resourceType.toLowerCase() !== "document")) return null;
    if (!["text/html", "application/xhtml+xml"].includes(mediaType(response))) return null;
    const url = entry.request.url;
    return knownPages.has(url) ? url : pageKey(url);
  }

  function matchDocuments(baseline, current) {
    const oldPages = new Map();
    for (const entry of entriesOf(baseline, "이전")) {
      const key = documentKey(entry, oldPages);
      if (key) oldPages.set(key, entry);
    }
    if (!oldPages.size) throw Error("이전 HAR에서 상태 200인 GET HTML 문서를 찾지 못했습니다.");

    const matches = new Map();
    const currentOnly = new Set();
    for (const entry of entriesOf(current, "현재")) {
      const key = documentKey(entry, oldPages);
      if (!key) continue;
      if (oldPages.has(key)) matches.set(key, entry);
      else currentOnly.add(key);
    }
    if (!matches.size && !currentOnly.size) throw Error("현재 HAR에서 상태 200인 GET HTML 문서를 찾지 못했습니다.");
    if (!matches.size) throw Error(`두 HAR에 같은 URL의 HTML 문서가 없습니다. 이전에만 ${oldPages.size}개 · 현재에만 ${currentOnly.size}개입니다.`);
    return { oldPages, matches, currentOnly: currentOnly.size };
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

  function observations(host, oldEntry, newEntry, name) {
    const previousCookie = selectedCookie(oldEntry, name);
    const currentCookie = selectedCookie(newEntry, name);
    const changedScope = previousCookie && currentCookie && !sameCookieScope(previousCookie, currentCookie);
    return {
      service: host.length <= 80 ? host : "HAR 페이지 비교",
      baseline: snapshot(oldEntry, changedScope ? null : previousCookie),
      current: snapshot(newEntry, currentCookie)
    };
  }
  function requestedKey(page, matches) {
    if (!page.trim()) return null;
    const target = pageKey(page.trim());
    if (!matches.has(target)) throw Error("입력한 페이지 URL이 두 기록에서 일치하지 않습니다. 쿼리 문자열도 확인하세요.");
    return target;
  }

  function compare(baseline, current, { page = "", cookieName = "" } = {}) {
    const { oldPages, matches } = matchDocuments(baseline, current);
    const target = requestedKey(page, matches);
    if (!target && matches.size > 1) throw Error("공통 페이지가 " + matches.size + "개입니다. 비교할 페이지 URL을 입력하세요.");
    const key = target || matches.keys().next().value;
    return observations(new URL(key).host, oldPages.get(key), matches.get(key), cookieName.trim());
  }

  function comparePages(baseline, current, { page = "", cookieName = "" } = {}) {
    const { oldPages, matches, currentOnly } = matchDocuments(baseline, current);
    const target = requestedKey(page, matches);
    const name = cookieName.trim();
    const pages = [];
    let selectedIndex = null;
    for (const [key, entry] of matches) {
      const url = new URL(key);
      if (key === target) selectedIndex = pages.length;
      pages.push({
        label: url.origin + url.pathname,
        input: observations(url.host, oldPages.get(key), entry, name)
      });
    }
    return { pages, selectedIndex, previousOnly: oldPages.size - pages.length, currentOnly };
  }
  return { compare, comparePages };
})();
if (typeof module !== "undefined") module.exports = TraceHar;
