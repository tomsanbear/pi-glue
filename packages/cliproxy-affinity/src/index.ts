import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DefaultPackageManager,
  type ExtensionAPI,
  type ExtensionContext,
  getAgentDir,
  SettingsManager,
  VERSION,
} from "@earendil-works/pi-coding-agent";
import { affinity, affinityConfig } from "../../../shared/affinity.ts";
import { inChild, inventory } from "../../../shared/catalog.ts";
import { claim } from "../../../shared/status.ts";
import { matches, readParent, route, validId } from "./routing.ts";

// Foreground children load the bridge by path without the parent plugin. Resolve the
// installed package anew for each launch: a persisted child default survives upgrades.
function configuredSubagents(ctx: ExtensionContext): string {
  const agentDir = getAgentDir();
  const cwd = ctx.cwd;
  try {
    const settingsManager = SettingsManager.create(cwd, agentDir, {
      projectTrusted: ctx.isProjectTrusted(),
    });
    if (settingsManager.drainErrors().length) return "unknown";
    const packages = new DefaultPackageManager({ agentDir, cwd, settingsManager });
    let version: string | undefined;
    for (const { installedPath, source } of packages.listConfiguredPackages()) {
      if (source.startsWith("npm:") && !/^npm:pi-subagents(?:@|$)/.test(source)) continue;
      if (!installedPath) return "unknown";
      const manifest = JSON.parse(readFileSync(join(installedPath, "package.json"), "utf8"));
      if (manifest.name !== "pi-subagents") {
        if (source.startsWith("npm:")) return "unknown";
        continue;
      }
      if (version !== undefined || typeof manifest.version !== "string") return "ambiguous";
      version = manifest.version;
    }
    return version ?? "unknown";
  } catch {
    return "unknown";
  }
}

function hasChildDefault(settings: unknown) {
  if (!settings || typeof settings !== "object" || !("subagents" in settings)) return false;
  const config = settings.subagents;
  if (!config || typeof config !== "object" || !("defaultSubagentOnlyExtensions" in config))
    return false;
  const paths = config.defaultSubagentOnlyExtensions;
  return Array.isArray(paths) && paths.includes(fileURLToPath(import.meta.url));
}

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
    const childDefault = hasChildDefault(pi.getSettings());
    if (!found.has("pi-subagents") && (childDefault || hasChildDefault(settings) || inChild())) {
      found.set("pi-subagents", configuredSubagents(ctx));
    }
    const { endpoints, reason } = affinityConfig(settings, found, VERSION);
    if (!endpoints || !validId(id)) {
      describe = () => `inactive: ${reason ?? "unsupported session ID"}`;
      return;
    }
    const file = ctx.sessionManager.getHeader()?.parentSession;
    const parent = readParent(file);
    const children = !found.has("pi-subagents")
      ? ""
      : childDefault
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
