import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type ExtensionAPI, getAgentDir, VERSION } from "@earendil-works/pi-coding-agent";
import { affinity, affinityConfig } from "../../../shared/affinity.ts";
import { inventory } from "../../../shared/catalog.ts";
import { claim } from "../../../shared/status.ts";
import { matches, readParent, route, validId } from "./routing.ts";

export default function cliproxyAffinity(pi: ExtensionAPI) {
  let release: (() => void) | undefined;
  let off: (() => void) | undefined;
  pi.on("session_start", (_, ctx) => {
    const id = ctx.sessionManager.getSessionId();
    let describe = () => "inactive: invalid or unreadable user settings";
    release = claim(pi.events, affinity, id, () => describe());
    if (!release) return;
    const found = inventory(pi);
    let settings: unknown;
    try {
      const text = readFileSync(join(getAgentDir(), "settings.json"), "utf8");
      settings = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
      return;
    }
    const { endpoints, reason } = affinityConfig(settings, found, VERSION);
    if (!endpoints || !validId(id)) {
      describe = () => `inactive: ${reason ?? "unsupported session ID"}`;
      return;
    }
    const file = ctx.sessionManager.getHeader()?.parentSession;
    const parent = readParent(file);
    const defaults = (
      pi.getSettings() as { subagents?: { defaultSubagentOnlyExtensions?: unknown } }
    ).subagents?.defaultSubagentOnlyExtensions;
    const children = !found.has("pi-subagents")
      ? ""
      : Array.isArray(defaults) && defaults.includes(fileURLToPath(import.meta.url))
        ? "; child default set (overrides apply)"
        : "; foreground child default not set";
    const lineage = !file
      ? ""
      : parent && parent !== id
        ? "; parent linked"
        : "; parent unavailable";
    describe = () => {
      const mode = matches(ctx.model, endpoints) ? "active" : "idle: current model not matched";
      return `${mode}: local Responses headers only${lineage}${children}; no account or cache guarantee`;
    };
    off = pi.on("before_provider_headers", ({ headers }, current) => {
      if (current.sessionManager.getSessionId() === id && matches(current.model, endpoints))
        route(headers, id, parent);
    });
  });
  pi.on("session_shutdown", () => {
    off?.();
    release?.();
    off = release = undefined;
  });
}
