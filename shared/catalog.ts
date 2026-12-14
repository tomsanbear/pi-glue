import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export type Link = "goal-subagents" | "goal-processes";
export const goal = "pi-goal-x";
export const legacy = "pi-goal-subagents-bridge";
export const partners = {
  "goal-subagents": "pi-subagents",
  "goal-processes": "@aliou/pi-processes",
} as const;
export type Inventory = Map<string, string>;

// A configured package isn't necessarily loaded. Only inspect Pi's actual package roots.
export function inventory(pi: Pick<ExtensionAPI, "getAllTools" | "getCommands">): Inventory {
  const found: Inventory = new Map();
  const dirs = new Set<string>();
  for (const { sourceInfo } of [...pi.getAllTools(), ...pi.getCommands()]) {
    if (sourceInfo.origin !== "package" || !sourceInfo.baseDir || dirs.has(sourceInfo.baseDir))
      continue;
    dirs.add(sourceInfo.baseDir);
    try {
      const { name, version } = JSON.parse(
        readFileSync(join(sourceInfo.baseDir, "package.json"), "utf8"),
      );
      if (typeof name === "string") {
        found.set(
          name,
          found.has(name)
            ? "ambiguous"
            : typeof version === "string" && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version)
              ? version
              : "unknown",
        );
      }
    } catch {
      // No reliable manifest: never infer a plugin version from its tool name.
    }
  }
  return found;
}

export function inChild() {
  return process.env.PI_SUBAGENT_CHILD === "1" || Number(process.env.PI_SUBAGENT_DEPTH) > 0;
}

// For unversioned busy events, admit only releases whose hook was inspected.
// RPC and list support are separately checked at the point of use.
export function inactiveReason(
  id: Link,
  found: Inventory,
  host: string,
  child: boolean,
): string | undefined {
  if (child) return "child session; only the parent coordinates goals";
  if (id === "goal-subagents" && found.has(legacy)) return `existing owner: ${legacy}`;
  const upstream = partners[id];
  const missing = [goal, upstream].filter((name) => !found.has(name));
  if (missing.length) return `missing loaded package: ${missing.join(", ")}`;
  if (!/^1\.10\.(0|[1-9]\d*)$/.test(host)) return "unsupported Pi (requires stable 1.10.x)";
  if (!/^0\.36\.[0-4]$/.test(found.get(goal) ?? ""))
    return "unsupported Goal-X (busy hook checked in 0.36.0–0.36.4)";
  const version = found.get(upstream) ?? "";
  if (id === "goal-subagents" && !/^0\.(?:8[3-9]\.(?:0|[1-9]\d*)|90\.0)$/.test(version))
    return "unsupported Subagents (requires 0.83.0–0.90.0 and RPC v1)";
  if (id === "goal-processes" && version !== "0.14.0")
    return "unsupported pi-processes (requires 0.14.0)";
  return undefined;
}
