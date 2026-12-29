import type { Inventory } from "./catalog.ts";

export const affinity = "cliproxy-affinity";

// Never infer consent from a model name, a project's settings or a default port.
function localEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || !URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    ["http:", "https:"].includes(url.protocol) &&
    ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname) &&
    !url.username &&
    !url.password &&
    value === url.origin + url.pathname &&
    !url.pathname.endsWith("/")
  );
}

export function affinityConfig(settings: unknown, found: Inventory, host: string) {
  if (host !== "1.10.0" && host !== "1.12.0")
    return { reason: "unsupported Pi (requires 1.10.0 or 1.12.0)" };
  // 0.91.0 still documents defaultSubagentOnlyExtensions. The tool split is unused here.
  const subagents = found.get("pi-subagents");
  if (found.has("pi-subagents") && subagents !== "0.90.0" && subagents !== "0.91.0")
    return { reason: "unsupported Subagents (requires 0.90.0 or 0.91.0 when loaded)" };
  const config =
    settings && typeof settings === "object" && "cliproxyAffinity" in settings
      ? settings.cliproxyAffinity
      : undefined;
  if (!config || typeof config !== "object" || !("endpoints" in config))
    return { reason: "set cliproxyAffinity.endpoints in user settings" };
  if ("enabled" in config && config.enabled !== true) return { reason: "disabled" };
  const values: unknown = config.endpoints;
  if (!Array.isArray(values) || !values.length || !values.every(localEndpoint))
    return {
      reason: "invalid endpoint list; use exact loopback base URLs without trailing slashes",
    };
  return { endpoints: new Set<string>(values) };
}
