// Read-only CDP quota diagnostic probe.
// Never mutates host state and never outputs credentials, tokens, emails, or window titles.
const { discover, Cdp } = require("../shared/host.cjs");
const { HostQuotaAdapter, loadQuotaSpec } = require("../Antigravity-Cat-Widget/src/adapters/host-quota.cjs");

async function main() {
  const host = await discover();
  if (!host) {
    console.error("No local Antigravity CDP target found (waiting-host).");
    process.exitCode = 1;
    return;
  }

  const cdp = new Cdp(host.target.webSocketDebuggerUrl);
  let rawSchema = null;
  try {
    const rawJson = await cdp.evaluate(`(async () => {
      const seen = new Set();
      for (const el of document.querySelectorAll("body *")) {
        const fk = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
        if (!fk) continue;
        let fiber = el[fk];
        for (; fiber && !seen.has(fiber); fiber = fiber.return) {
          seen.add(fiber);
          const svc = fiber.memoizedProps?.value?.core?.cloudCodeService;
          if (typeof svc?.retrieveUserQuotaSummary !== "function") continue;
          const res = await svc.retrieveUserQuotaSummary(undefined, false);
          const groups = Array.isArray(res?.response?.groups) ? res.response.groups : [];
          return JSON.stringify(groups.map((g) => ({
            displayName: g?.displayName ?? null,
            buckets: (g?.buckets || []).map((b) => {
              const sec = b?.resetTime?.seconds !== undefined && b?.resetTime?.seconds !== null
                ? Number(b.resetTime.seconds)
                : null;
              return {
                bucketId: b?.bucketId ?? null,
                displayName: b?.displayName ?? null,
                window: b?.window ?? null,
                disabled: b?.disabled === true,
                remaining: b?.remaining?.case === "remainingFraction" ? b.remaining.value : null,
                resetAtIso: Number.isFinite(sec) && sec > 0 ? new Date(sec * 1000).toISOString() : null
              };
            })
          })));
        }
      }
      return null;
    })()`);
    rawSchema = rawJson ? JSON.parse(rawJson) : null;
  } finally {
    cdp.close();
  }

  const adapter = new HostQuotaAdapter({ spec: loadQuotaSpec() });
  adapter.active = true;
  await adapter.tick();
  adapter.stop();

  console.log(JSON.stringify({
    port: host.port,
    targetType: host.target.type,
    rawGroups: rawSchema,
    parsedSnapshot: adapter.snapshot
  }, null, 2));
}

main().catch((err) => {
  console.error("Quota probe failed:", err.message);
  process.exitCode = 1;
});
