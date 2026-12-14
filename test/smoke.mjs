import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  watch,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";

const discovery = "pi-glue",
  sub = "goal-subagents",
  proc = "goal-processes";
const goals = "pi-goal-x",
  agents = "pi-subagents",
  processes = "@aliou/pi-processes";
const installed = (name) => resolve("node_modules", name);
const json = (path) => JSON.parse(readFileSync(path, "utf8"));

async function monitorReady(root) {
  const marker = join(root, "listening");
  const events = watch(root);
  try {
    const signal = AbortSignal.timeout(5000);
    while (!existsSync(marker)) await once(events, "change", { signal });
  } finally {
    events.close();
  }
}

async function sandbox(t, folders, upstream, args = [], childFixture = false) {
  const root = mkdtempSync(join(tmpdir(), "glue-smoke-"));
  const home = join(root, "agent");
  mkdirSync(home);
  mkdirSync(join(root, "markers"));
  let shutdown = async () => {};
  t.after(async () => {
    try {
      await shutdown();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  const env = {
    HOME: root,
    PATH: process.env.PATH,
    LANG: "en_US.UTF-8",
    TERM: "xterm-256color",
    PI_CODING_AGENT_DIR: home,
    PI_OFFLINE: "1",
    PI_TELEMETRY: "0",
    ...(childFixture ? { PI_SUBAGENT_CHILD: "1", PI_SUBAGENT_DEPTH: "1" } : {}),
  };
  const pkgs = folders.map((folder) => json(`packages/${folder}/package.json`));
  const archives = pkgs.map((p) =>
    resolve("artifacts", `${p.name.replace("@", "").replace("/", "-")}-${p.version}.tgz`),
  );
  writeFileSync(join(root, "package.json"), '{"private":true}');
  execFileSync(
    "npm",
    ["install", "--offline", "--no-audit", "--no-fund", "--ignore-scripts", ...archives],
    { cwd: root, env, stdio: "pipe" },
  );
  const lock = json(join(root, "package-lock.json"));
  assert.deepEqual(
    Object.keys(lock.packages).sort(),
    ["", ...pkgs.map((p) => `node_modules/${p.name}`)].sort(),
  );
  const dirs = pkgs.map((p) => join(root, "node_modules", p.name));
  // Append the real upstream test fixtures only after proving the archives didn't install any.
  writeFileSync(
    join(home, "settings.json"),
    JSON.stringify({
      packages: [...dirs, ...upstream.map(installed)],
      retry: { enabled: false },
      compaction: { enabled: false },
    }),
  );
  const child = spawn(
    process.execPath,
    [
      installed("@earendil-works/pi-coding-agent/dist/bundle/cli.js"),
      "--offline",
      "--mode",
      "rpc",
      "--no-session",
      "--no-mcp",
      "--no-context-files",
      "--no-skills",
      "--no-themes",
      "--no-prompt-templates",
      "--extension",
      resolve("test/smoke-provider.ts"),
      "--provider",
      "faux",
      "--model",
      "local",
      ...args,
    ],
    { cwd: root, env, stdio: "pipe" },
  );
  let errors = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (data) => {
    errors += data;
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const history = [];
  const close = once(child, "close");
  shutdown = async () => {
    child.stdin.end();
    const timer = setTimeout(() => child.kill("SIGTERM"), 3000);
    try {
      await close;
    } finally {
      clearTimeout(timer);
    }
    if (!t.passed) t.diagnostic(`${errors.slice(-1600)}\n${history.slice(-20).join("\n")}`);
    const [code, signal] = await close;
    assert.equal(signal, null);
    assert.equal(code, 0, errors.slice(-1600));
  };
  let number = 0;
  function send(type, body = {}) {
    const id = String(++number);
    child.stdin.write(`${JSON.stringify({ id, type, ...body })}\n`);
    return id;
  }
  async function until(predicate) {
    const timer = setTimeout(() => child.kill("SIGTERM"), 12000);
    try {
      while (true) {
        const { done, value } = await lines.next();
        assert.ok(!done, `RPC closed or timed out: ${errors.slice(-1000)}`);
        const event = JSON.parse(value);
        history.push(
          `${event.type} ${event.command ?? event.method ?? ""} ${event.toolName ?? ""} ${typeof event.message === "string" ? event.message.slice(0, 520) : (event.message?.customType ?? "")}`,
        );
        if (
          event.type === "extension_error" ||
          event.success === false ||
          (event.type === "tool_execution_end" && event.isError)
        )
          throw new Error(JSON.stringify(event).slice(0, 900));
        if (predicate(event)) return event;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  async function command(name) {
    const id = send("prompt", { message: `/${name}` });
    const notes = [];
    await until((e) => {
      if (e.type === "extension_ui_request" && e.method === "notify") notes.push(e.message);
      return e.type === "response" && e.id === id;
    });
    return notes.join("\n");
  }
  const request = send("get_commands");
  const answer = await until((e) => e.type === "response" && e.id === request);
  const commands = answer.data.commands.map((c) => c.name);
  for (const [folder, cmd] of [
    [discovery, "glue"],
    [sub, "glue-subagents"],
    [proc, "glue-cancel"],
  ])
    assert.equal(
      commands.includes(cmd),
      folders.includes(folder) && (!childFixture || folder === discovery),
      cmd,
    );
  return { command, root, until };
}

test("child-marked session: loading process and Glue cannot expand an explicit tool allowlist", async (t) => {
  const s = await sandbox(t, [discovery, sub, proc], [processes], ["--tools", "read,bash"], true);
  assert.equal(await s.command("smoke-tools"), "bash,read");
  assert.match(await s.command("glue"), /goal-processes: inactive: child session/);
  assert.equal(await s.command("smoke-tools"), "bash,read");
});

test("offline discovery archive alone: both integrations missing", async (t) => {
  const s = await sandbox(t, [discovery], []);
  const report = await s.command("glue");
  assert.match(report, /goal-subagents: inactive: missing loaded package/);
  assert.match(report, /goal-processes: inactive: missing loaded package/);
  assert.match(await s.command("smoke-state"), /fixture 0 false/);
});
test("standalone fleet archive: real Subagents RPC without discovery or Processes", async (t) => {
  const s = await sandbox(t, [sub], [goals, agents]);
  assert.match(await s.command("glue-subagents"), /active: RPC v1, 0 fleet entries/);
  assert.match(await s.command("smoke-state"), /fixture 0 false/);
});
test("standalone monitor archive: active without discovery or Subagents", async (t) => {
  const s = await sandbox(t, [proc], [goals, processes]);
  assert.match(await s.command("glue-cancel"), /active: no monitor hold/);
  assert.match(await s.command("smoke-state"), /fixture 0 true/);
});
test("restricted allowlist: diagnostics distinguish an excluded glue_wait without activating it", async (t) => {
  const s = await sandbox(
    t,
    [proc, discovery],
    [goals, processes],
    ["--tools", "process,update_goal"],
  );
  assert.equal(await s.command("smoke-tools"), "process,update_goal");
  assert.match(await s.command("glue"), /goal-processes: inactive: glue_wait is not enabled/);
  assert.match(await s.command("glue-cancel"), /inactive: glue_wait is not enabled/);
  assert.equal(await s.command("smoke-tools"), "process,update_goal");
  assert.match(await s.command("smoke-state"), /fixture 0 false/);
});

test("missing prerequisites: loaded adapters stay inactive", async (t) => {
  const s = await sandbox(t, [proc, sub, discovery], []);
  assert.match(await s.command("glue-subagents"), /inactive: missing loaded package/);
  assert.match(await s.command("glue-cancel"), /inactive: missing loaded package/);
  assert.match(await s.command("smoke-state"), /fixture 0 false/);
});
test("combined archives: actual Pi, Goal-X, Subagents, process and scripted monitor rearming", async (t) => {
  const s = await sandbox(t, [discovery, sub, proc], [goals, agents, processes]);
  assert.match(await s.command("glue-subagents"), /active: RPC v1/);
  const report = await s.command("glue");
  assert.match(report, /goal-processes: active: no monitor hold/);
  assert.match(report, /goal-subagents: active: RPC v1/);
  assert.match(await s.command("smoke-state"), /fixture 0 true/);
  await s.command("goal-direct Verify the next synthetic events in this sandbox only.");
  for (const [i, file] of ["ready-one", "ready-two", null].entries()) {
    const call = await s.until(
      (e) => e.type === "tool_execution_end" && e.toolName === "glue_wait",
    );
    assert.equal(call.result.details.targets[0].watch, i);
    await s.until((e) => e.type === "agent_settled");
    assert.match(await s.command("glue"), /waiting for any of 1 targets/);
    await monitorReady(s.root);
    if (file) writeFileSync(join(s.root, "markers", file), "");
  }
  const expected = "fixture 4 true pi-goal-event,pi-processes:notification,pi-goal-event";
  assert.equal(await s.command("smoke-state"), expected);
  await s.command("goal-pause");
  assert.match(await s.command("glue-cancel"), /Monitor hold released/);
  assert.equal(await s.command("smoke-state"), expected);
});
