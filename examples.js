// Synthetic 15-minute observations of the same service. No cookie values or raw logs.
const TraceExamples = (() => {
  const baseline = {
    headers: { "x-content-type-options": null, "referrer-policy": "unsafe-url" },
    sessionCookie: { secure: false, httpOnly: false },
    auth15m: { attempts: 50, failures: 2 }
  };
  const current = {
    headers: { "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin" },
    sessionCookie: { secure: true, httpOnly: false },
    auth15m: { attempts: 50, failures: 12 }
  };
  return {
    release: { service: "모아리 동아리 포털", baseline, current },
    fixed: {
      service: "모아리 동아리 포털 · 후속 배포",
      baseline: current,
      current: { ...current, sessionCookie: { secure: true, httpOnly: true }, auth15m: { attempts: 60, failures: 3 } }
    },
    partial: {
      service: "모아리 동아리 포털 · 일부 기록",
      baseline,
      current: { headers: { "x-content-type-options": "nosniff" }, auth15m: { attempts: 0, failures: 0 } }
    }
  };
})();
if (typeof module !== "undefined") module.exports = TraceExamples;
