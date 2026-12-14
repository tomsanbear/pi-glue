import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import {
  type ExtensionAPI,
  type ExtensionCommandContext,
  getAgentDir,
  VERSION,
} from "@earendil-works/pi-coding-agent";
import {
  inactiveReason,
  inChild,
  inventory,
  type Link,
  partners,
} from "../../../shared/catalog.ts";
import { status } from "../../../shared/status.ts";

// Injected by the local build. Only metadata and hashes, never sibling code.
type Release = { name: string; version: string; hashes: Record<string, string> };
declare const GLUE_RELEASES: Record<Link, Release>;
const links = Object.keys(partners) as Link[];
class Refused extends Error {}
function safePath(path: string) {
  if (!isAbsolute(path) || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(path))
    throw new Refused("Use an absolute local directory without control characters.");
  return path;
}
function readSettings(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) throw new Refused("Use a regular settings.json file.");
  const original = stat ? readFileSync(path, "utf8") : undefined;
  const settings = original === undefined ? {} : JSON.parse(original.replace(/^\uFEFF/, ""));
  if (
    !settings ||
    typeof settings !== "object" ||
    Array.isArray(settings) ||
    ("packages" in settings && !Array.isArray(settings.packages))
  )
    throw new Refused("Invalid Pi settings. Repair settings.json first.");
  const entries: unknown[] = settings.packages ?? [];
  const sources = entries.map((item) => {
    const source = typeof item === "string" ? item : (item as { source?: unknown } | null)?.source;
    if (typeof source !== "string" || !source)
      throw new Refused("Invalid package declaration in Pi settings.");
    return source;
  });
  return { original, settings, entries, sources };
}

function configured(home: string, sources: string[], name: string) {
  return sources.some((source) => {
    if (source.startsWith("npm:"))
      return source === `npm:${name}` || source.startsWith(`npm:${name}@`);
    if (/^(git:|https?:|ssh:|git@)/.test(source)) return false;
    const root = source.startsWith("~/") ? join(homedir(), source.slice(2)) : resolve(home, source);
    try {
      return JSON.parse(readFileSync(join(root, "package.json"), "utf8")).name === name;
    } catch {
      return false;
    }
  });
}

function options(pi: ExtensionAPI, ctx: ExtensionCommandContext, home: string, sources: string[]) {
  const found = inventory(pi);
  const session = ctx.sessionManager.getSessionId();
  return links.filter((id) => {
    const { name } = GLUE_RELEASES[id];
    if (
      inactiveReason(id, found, VERSION, inChild()) ||
      found.has(name) ||
      status(pi.events, id, session) !== undefined ||
      configured(home, sources, name)
    )
      return false;
    if (id === "goal-subagents")
      return !pi.getCommands().some((cmd) => /^goal-subagents-bridge(:\d+)?$/.test(cmd.name));
    return (
      ["process", "update_goal"].every((tool) => pi.getActiveTools().includes(tool)) &&
      !pi.getAllTools().some((t) => t.name === "glue_wait")
    );
  });
}

function verify(root: string, id: Link) {
  const dir = safePath(realpathSync(join(root, id)));
  const release = GLUE_RELEASES[id];
  const files = Object.entries(release.hashes).map(([file, expected]) => {
    const path = join(dir, file);
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > 1024 * 1024) throw new Refused(`Unexpected file in ${id}.`);
    const data = readFileSync(path);
    if (createHash("sha256").update(data).digest("hex") !== expected)
      throw new Refused(`${id} differs from this discovery build. Use matching artifacts.`);
    return { file, data };
  });
  return { dir, files };
}

// One append to the documented user packages array. Serialize with other Pi
// settings writers and refuse contention rather than breaking a lock. Never
// overwrite a changed preview or replace a symlink. No project writes.
function commit(
  home: string,
  original: string | undefined,
  selected: Link[],
  root: string,
  targets: string[],
) {
  const settingsFile = join(home, "settings.json");
  const lock = `${settingsFile}.lock`;
  const temp = `${settingsFile}.glue-${randomUUID()}`;
  const created: string[] = [],
    written: string[] = [];
  let committed = false;
  function create(path: string, data: Buffer | string) {
    const fd = openSync(path, "wx", 0o600);
    written.push(path);
    try {
      writeFileSync(fd, data);
    } finally {
      closeSync(fd);
    }
  }
  mkdirSync(lock, { mode: 0o700 });
  try {
    const current = readSettings(settingsFile);
    if (current.original !== original)
      throw new Refused("Settings changed. Review a fresh preview.");
    for (const [index, id] of selected.entries()) {
      const { files } = verify(root, id);
      const dir = targets[index];
      mkdirSync(dir, { mode: 0o700 });
      created.push(dir);
      mkdirSync(join(dir, "dist"), { mode: 0o700 });
      created.push(join(dir, "dist"));
      for (const { file, data } of files) {
        create(join(dir, file), data);
      }
    }
    const next = { ...current.settings, packages: [...current.entries, ...targets] };
    create(temp, `${JSON.stringify(next, null, 2)}\n`);
    if (readSettings(settingsFile).original !== original)
      throw new Refused("Settings changed. Review a fresh preview.");
    renameSync(temp, settingsFile);
    committed = true;
  } finally {
    // Only remove paths created by this attempt, never a pre-existing package.
    try {
      if (!committed) {
        for (const file of written.reverse()) unlinkSync(file);
        for (const dir of created.reverse()) rmdirSync(dir);
      }
    } finally {
      rmdirSync(lock);
    }
  }
}

export async function guide(pi: ExtensionAPI, ctx: ExtensionCommandContext) {
  const { ui } = ctx;
  if (!ctx.hasUI || inChild())
    return ui.notify("Installation requires an interactive parent session.", "warning");
  try {
    const home = safePath(realpathSync(getAgentDir()));
    const path = join(home, "settings.json");
    const { original, sources } = readSettings(path);
    const eligible = options(pi, ctx, home, sources);
    if (!eligible.length)
      return ui.notify(
        "No additional eligible bridges. Check /glue or restart Pi for newly configured packages.",
        "info",
      );
    const labels = eligible.map((id) => `${GLUE_RELEASES[id].name}@${GLUE_RELEASES[id].version}`);
    const both = "Both listed bridges";
    const choice = await ui.select(
      "Which local bridge should Pi load?",
      eligible.length === 2 ? [...labels, both] : labels,
    );
    const selected =
      choice === both && eligible.length === 2
        ? eligible
        : eligible.filter((_, i) => labels[i] === choice);
    if (!selected.length) return;
    const input = await ui.input(
      "Absolute path to the local release directory",
      "/path/to/pi-glue/artifacts",
    );
    if (!input) return;
    const root = safePath(realpathSync(safePath(input)));
    const targets = selected.map((id) => join(home, `pi-glue-${id}-${GLUE_RELEASES[id].version}`));
    const changes = selected.map((id, i) => {
      const { dir } = verify(root, id);
      if (existsSync(targets[i]))
        throw new Refused(`Destination already exists for ${id}; no files overwritten.`);
      return `${GLUE_RELEASES[id].name}@${GLUE_RELEASES[id].version}\nCopy verified package from ${dir}\n+ ${targets[i]}`;
    });
    const preview = [
      ...changes,
      `Copy package.json, dist/index.js, README.md and LICENSE for each selection.`,
      `Append the + paths to packages in ${path} (all projects; rewrite JSON with private file permissions).`,
      "New copies run with your permissions after restart. No network, tool selection changes or automatic reload.",
    ].join("\n");
    if ((await ui.confirm("Install selected Pi Glue packages?", preview)) !== true)
      return ui.notify("Cancelled. No changes.", "info");
    const stillEligible = options(pi, ctx, home, sources);
    if (!selected.every((id) => stillEligible.includes(id)))
      throw new Refused("Eligibility changed. Review a fresh preview.");
    commit(home, original, selected, root, targets);
    ui.notify(
      `Installed ${selected.join(", ")}. Start a new Pi session, then check /glue.`,
      "info",
    );
  } catch (error) {
    ui.notify(
      error instanceof Refused
        ? error.message
        : "Installation could not finish. Check the release directory, user settings, free space and permissions before retrying.",
      "error",
    );
  }
}
