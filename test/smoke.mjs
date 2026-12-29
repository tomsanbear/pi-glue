import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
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

// Unlike fs.watch filename hints, a connected stream proves that the process
// is listening. Acknowledge each stimulus after the real stdout write.
async function monitorStream(t, root) {
  const server = createServer();
  let socket;
  const connected = once(server, "connection");
  t.after(() => {
    socket?.destroy();
    server.close();
  });
  server.listen(join(root, "events.sock"));
  await once(server, "listening");
  return async (marker) => {
    if (!socket) {
      const timeout = AbortSignal.timeout(5000);
      [socket] = await Promise.race([
        connected,
        once(timeout, "abort").then(() => {
          throw new Error("Monitor never connected");
        }),
      ]);
    }
    const ack = once(socket, "data", { signal: AbortSignal.timeout(5000) });
    socket.write(`${marker}\n`);
    assert.equal((await ack)[0].toString(), `${marker}\n`);
  };
}

async function sandbox(t, folders, upstream, args = [], childFixture = false, prefixProbe) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "glue-smoke-")));
  const home = join(root, "agent");
  mkdirSync(home);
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
    ...(prefixProbe ? { GLUE_PREFIX_PROBE: prefixProbe } : {}),
    ...(childFixture ? { PI_SUBAGENT_CHILD: "1", PI_SUBAGENT_DEPTH: "1" } : {}),
  };
  const pkgs = folders.map((folder) => json(`packages/${folder}/package.json`));
  const archives = pkgs.map((p) =>
    resolve("artifacts", `${p.name.replace("@", "").replace("/", "-")}-${p.version}.tgz`),
  );
  writeFileSync(join(root, "package.json"), '{"name":"glue-smoke","private":true}');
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
  for (const [i, pkg] of pkgs.entries()) {
    const manifest = json(join(dirs[i], "package.json"));
    assert.equal(manifest.repository.url, "git+https://github.com/tomsanbear/pi-glue.git");
    assert.equal(manifest.repository.directory, `packages/${folders[i]}`);
    const changelog = readFileSync(join(dirs[i], "CHANGELOG.md"), "utf8");
    assert.equal(changelog.match(/^## (\S+)/m)?.[1], pkg.version);
  }
  // Append the real upstream test fixtures only after proving the archives didn't install any.
  writeFileSync(
    join(home, "settings.json"),
    JSON.stringify({
      packages: [...dirs, ...upstream.map(installed)],
      retry: { enabled: false },
      compaction: { enabled: false },
    }),
  );
  return startPi(root, env, folders, args, childFixture, (stop) => {
    shutdown = stop;
  });
}

async function startPi(root, env, folders, args, childFixture, onShutdown) {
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
  const shutdown = async () => {
    child.stdin.end();
    const timer = setTimeout(() => child.kill("SIGTERM"), 3000);
    try {
      await close;
    } finally {
      clearTimeout(timer);
    }
    if (errors) console.error(errors.slice(-1600));
    const [code, signal] = await close;
    assert.equal(signal, null);
    assert.equal(code, 0, errors.slice(-1600));
  };
  onShutdown(shutdown);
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
        assert.ok(
          !done,
          `RPC closed or timed out: ${errors.slice(-1000)} ${history.slice(-12).join("\n")}`,
        );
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
  async function command(name, dialog) {
    const id = send("prompt", { message: `/${name}` });
    const notes = [];
    await until((e) => {
      if (e.type === "extension_ui_request" && e.method === "notify") notes.push(e.message);
      if (e.type === "extension_ui_request" && ["select", "input", "confirm"].includes(e.method)) {
        assert.ok(dialog, `Unexpected dialog: ${e.method} ${e.title}`);
        child.stdin.write(
          `${JSON.stringify({ type: "extension_ui_response", id: e.id, ...dialog(e) })}\n`,
        );
      }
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
  return {
    command,
    root,
    until,
    async restart(expected) {
      await shutdown();
      return startPi(root, env, expected, args, childFixture, onShutdown);
    },
  };
}

test("child-marked session: loading process and Glue cannot expand an explicit tool allowlist", async (t) => {
  const s = await sandbox(t, [discovery, sub, proc], [processes], ["--tools", "read,bash"], true);
  assert.equal(await s.command("smoke-tools"), "bash,read");
  assert.match(await s.command("glue"), /goal-processes: inactive: child session/);
  assert.match(await s.command("glue install"), /requires an interactive parent/);
  assert.equal(await s.command("smoke-tools"), "bash,read");
});

const version = (id) => json(`packages/${id}/package.json`).version;
const label = (id) => `@pi-glue/${id}@${version(id)}`;
const destination = (s, id) => join(s.root, "agent", `pi-glue-${id}-${version(id)}`);
const settings = (s) => join(s.root, "agent", "settings.json");
const artifacts = realpathSync("artifacts");
const snapshot = (s) => ({
  settings: readFileSync(settings(s), "utf8"),
  files: readdirSync(join(s.root, "agent")).sort(),
});
function dialog(ids, confirm, root = artifacts) {
  return (e) => {
    if (e.method === "select") {
      const choice = ids.length === 2 ? "Both listed bridges" : label(ids[0]);
      assert.ok(e.options.includes(choice));
      return { value: choice };
    }
    if (e.method === "input") return { value: root };
    return confirm(e.message);
  };
}

test("guided installation: selection, cancellation, approval, repeat, and activation on restart", async (t) => {
  const s = await sandbox(t, [discovery], [goals, agents, processes]);
  const before = snapshot(s);
  const previous = json(settings(s));
  const report = await s.command("glue");
  for (const id of [sub, proc]) assert.ok(report.includes(`@pi-glue/${id} not loaded`));
  await s.command("glue install", (e) => {
    assert.equal(e.method, "select");
    return { cancelled: true };
  });
  assert.deepEqual(snapshot(s), before);
  const decline = await s.command(
    "glue install",
    dialog([proc], (preview) => {
      assert.deepEqual(snapshot(s), before);
      for (const expected of [
        label(proc),
        join(artifacts, proc),
        destination(s, proc),
        settings(s),
        "all projects",
        "No network",
      ])
        assert.ok(preview.includes(expected), preview);
      assert.ok(!preview.includes(label(sub)));
      return { confirmed: false };
    }),
  );
  assert.match(decline, /Cancelled/);
  assert.deepEqual(snapshot(s), before);
  const ok = await s.command(
    "glue install",
    dialog([proc], () => ({ confirmed: true })),
  );
  assert.match(ok, /Installed goal-processes/);
  const dir = destination(s, proc);
  assert.deepEqual(json(settings(s)), { ...previous, packages: [...previous.packages, dir] });
  assert.deepEqual(readdirSync(dir).sort(), [
    "CHANGELOG.md",
    "LICENSE",
    "README.md",
    "dist",
    "package.json",
  ]);
  assert.deepEqual(
    readFileSync(join(dir, "CHANGELOG.md")),
    readFileSync(join(artifacts, proc, "CHANGELOG.md")),
  );
  assert.deepEqual(
    readFileSync(join(dir, "dist/index.js")),
    readFileSync(join(artifacts, proc, "dist/index.js")),
  );
  assert.equal(existsSync(destination(s, sub)), false);
  const after = snapshot(s);
  await s.command("glue install", (e) => {
    assert.deepEqual(e.options, [label(sub)]);
    return { cancelled: true };
  });
  assert.deepEqual(snapshot(s), after);
  assert.match(await s.command("smoke-state"), /fixture 0 false/);
  const next = await s.restart([discovery, proc]);
  assert.match(await next.command("glue"), /goal-processes: active: no monitor hold/);
  assert.match(await next.command("smoke-state"), /fixture 0 true/);
});

test("guided installation: changed inputs or a second-copy failure never commit a partial selection", async (t) => {
  const s = await sandbox(t, [discovery], [goals, agents, processes]);
  const root = join(s.root, "local release");
  mkdirSync(root);
  for (const id of [sub, proc]) cpSync(join(artifacts, id), join(root, id), { recursive: true });
  const before = snapshot(s);
  const result = await s.command(
    "glue install",
    dialog(
      [sub, proc],
      (preview) => {
        for (const id of [sub, proc])
          assert.ok(preview.includes(label(id)) && preview.includes(destination(s, id)));
        writeFileSync(join(root, proc, "dist/index.js"), "modified after preview");
        return { confirmed: true };
      },
      root,
    ),
  );
  assert.match(result, /differs from this discovery build/);
  assert.deepEqual(snapshot(s), before);
  const raced = await s.command(
    "glue install",
    dialog([sub], () => {
      writeFileSync(settings(s), JSON.stringify({ ...json(settings(s)), otherChange: 42 }));
      return { confirmed: true };
    }),
  );
  assert.match(raced, /Settings changed/);
  assert.equal(json(settings(s)).otherChange, 42);
  assert.equal(existsSync(destination(s, sub)), false);
  const saved = json(settings(s));
  const conflict = await s.command(
    "glue install",
    dialog([sub, proc], () => {
      mkdirSync(destination(s, proc));
      writeFileSync(join(destination(s, proc), "owned"), "leave intact");
      return { confirmed: true };
    }),
  );
  assert.match(conflict, /could not finish/);
  assert.deepEqual(json(settings(s)), saved);
  assert.equal(existsSync(destination(s, sub)), false);
  assert.equal(readFileSync(join(destination(s, proc), "owned"), "utf8"), "leave intact");
  rmSync(destination(s, proc), { recursive: true });
  const ok = await s.command(
    "glue install",
    dialog([sub, proc], () => ({ confirmed: true })),
  );
  assert.match(ok, /Installed goal-subagents, goal-processes/);
  assert.deepEqual(json(settings(s)), {
    ...saved,
    packages: [...saved.packages, destination(s, sub), destination(s, proc)],
  });
  assert.match(await s.command("glue install"), /No additional eligible/);
  const next = await s.restart([discovery, sub, proc]);
  assert.match(await next.command("glue-subagents"), /active: RPC v1/);
  assert.match(await next.command("glue"), /goal-processes: active/);
});

test("guided affinity installs a verified child default only with approval and loaded Subagents", async (t) => {
  const id = "cliproxy-affinity";
  for (const upstream of [[], [agents]]) {
    const s = await sandbox(t, [discovery], upstream);
    assert.match(await s.command("glue"), /cliproxy-affinity: not loaded/);
    assert.match(await s.command("glue install"), /No additional eligible/);
    const other = join(s.root, "other.js");
    const before = {
      ...json(settings(s)),
      cliproxyAffinity: { endpoints: ["http://127.0.0.1:8317/v1"] },
      subagents: { defaultSubagentOnlyExtensions: [other], defaultThinking: "medium" },
    };
    writeFileSync(settings(s), JSON.stringify(before));
    const prior = snapshot(s);
    const entry = join(destination(s, id), "dist/index.js");
    for (const confirmed of [false, true]) {
      const result = await s.command(
        "glue install",
        dialog([id], (preview) => {
          assert.ok(preview.includes("cliproxyAffinity.endpoints"));
          assert.equal(preview.includes(entry), upstream.length > 0);
          assert.deepEqual(snapshot(s), prior);
          return { confirmed };
        }),
      );
      if (!confirmed) {
        assert.match(result, /Cancelled/);
        assert.deepEqual(snapshot(s), prior);
      } else assert.match(result, /Installed cliproxy-affinity/);
    }
    assert.deepEqual(json(settings(s)), {
      ...before,
      packages: [...before.packages, destination(s, id)],
      subagents: {
        ...before.subagents,
        defaultSubagentOnlyExtensions: upstream.length ? [other, entry] : [other],
      },
    });
    const fresh = await s.restart([discovery, id]);
    const report = await fresh.command("glue");
    assert.match(report, /cliproxy-affinity: idle: current model not matched/);
    assert.equal(report.includes("child default set"), upstream.length > 0);
    assert.ok(!report.includes("127.0.0.1"));
    assert.match(await fresh.command("glue install"), /No additional eligible/);
  }
});

test("packed glue_wait reports a finished job and continues the run without a hold", async (t) => {
  const s = await sandbox(t, [proc], [goals, processes], [], false, "already-exited");
  await s.command("smoke-exit");
  const result = (
    await s.until((e) => e.type === "tool_execution_end" && e.toolName === "glue_wait")
  ).result;
  assert.equal(result.details.state, "idle");
  assert.equal(result.details.ended.exitCode, 0);
  assert.equal(result.details.ended.success, true);
  assert.match(result.content[0].text, /already ended/);
  await s.until((e) => e.type === "agent_settled");
  assert.equal(await s.command("smoke-state"), "fixture 3 true fixture");
  assert.match(await s.command("glue-cancel"), /active: no monitor hold/);
});

for (const withGlue of [false, true]) {
  test(`one model-visible message per process event (Glue: ${withGlue})`, async (t) => {
    const s = await sandbox(
      t,
      withGlue ? [proc] : [],
      withGlue ? [goals, processes] : [processes],
      [],
      false,
      "notifications",
    );
    if (withGlue) assert.match(await s.command("glue-cancel"), /active: no monitor hold/);
    const inspect = async () => JSON.parse(await s.command("smoke-notifications inspect"));
    await s.command("smoke-notifications context");
    assert.deepEqual(await inspect(), { summaries: [], calls: 0, launches: [] });
    await s.command("smoke-notifications wake");
    await s.until((e) => e.type === "agent_settled");
    assert.deepEqual(await inspect(), {
      summaries: ["fixture-success", "fixture-log_match", "fixture-log_match", "fixture-crash"],
      calls: 1,
      launches: ["pi-processes:notification"],
    });
  });
}

test("offline discovery archive alone: both integrations missing", async (t) => {
  const s = await sandbox(t, [discovery], []);
  const report = await s.command("glue");
  assert.match(report, /goal-subagents: inactive: missing loaded package/);
  assert.match(report, /goal-processes: inactive: missing loaded package/);
  assert.match(await s.command("glue install"), /No additional eligible/);
  assert.match(await s.command("smoke-state"), /fixture 0 false/);
});
test("standalone fleet archive: real Subagents RPC without discovery or Processes", async (t) => {
  const s = await sandbox(t, [sub], [goals, agents]);
  assert.match(await s.command("glue-subagents"), /active: RPC v1, 0 fleet entries/);
  assert.match(await s.command("smoke-state"), /fixture 0 false/);
});
test("candidate evaluation: Subagents 0.91 wait tool does not replace glue_wait", async (t) => {
  const s = await sandbox(t, [discovery, sub, proc], [goals, agents, processes]);
  const tools = (await s.command("smoke-tools")).split(",");
  // 0.91 removed bg_wait and the waitTool rename. A leftover waitTool key fails
  // Subagents config load; Glue's own tool stays registered beside subagent_wait.
  assert.ok(tools.includes("subagent_wait") && tools.includes("glue_wait"));
  assert.equal(tools.includes("bg_wait"), false);
  assert.match(await s.command("glue-subagents"), /active: RPC v1/);
  assert.match(await s.command("smoke-state"), /fixture 0 true/);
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
test("wait intent: identical public activity through three idle checkpoints precedes opposite needs", async (t) => {
  const traces = [];
  for (const scenario of ["blocked", "productive", "explicit"]) {
    const s = await sandbox(t, [discovery, proc], [goals, processes], [], false, scenario);
    await monitorStream(t, s.root);
    await s.command("goal-direct Monitor the synthetic build and finish any independent work.");
    const trace = [];
    for (let i = 0; i < 4; i++) {
      const event = await s.until(
        (e) =>
          e.type === "extension_ui_request" &&
          e.method === "notify" &&
          e.message.startsWith("prefix "),
      );
      const sample = JSON.parse(event.message.slice(7));
      assert.equal(sample.launch, "pi-goal-event");
      assert.equal(sample.outcome, "completed");
      assert.equal(sample.requested, false);
      assert.equal(sample.pending, false);
      assert.deepEqual(sample.goal, { focused: true, status: "running", tasks: 0, backoff: false });
      assert.deepEqual(sample.tools, i === 0 ? ["process"] : []);
      assert.deepEqual(sample.matches, []);
      assert.equal(sample.monitors.length, 1);
      assert.equal(sample.monitors[0].status, "running");
      assert.ok(sample.monitors[0].wake.watches.some((w) => w.on === "turn" && !w.fired));
      trace.push(sample);
    }
    traces.push(trace);
    const path = join(s.root, "independent.txt");
    if (scenario === "blocked") {
      await s.until(
        (e) =>
          e.type === "extension_ui_request" &&
          e.method === "notify" &&
          /no tool call in 4 automatic turns/i.test(e.message),
      );
      assert.equal(existsSync(path), false);
    } else {
      if (scenario === "productive") {
        await s.until((e) => e.type === "tool_execution_end" && e.toolName === "write");
        assert.equal(readFileSync(path, "utf8"), "verified");
      } else assert.equal(existsSync(path), false);
      await s.until((e) => e.type === "tool_execution_end" && e.toolName === "glue_wait");
      await s.until((e) => e.type === "agent_settled");
      assert.match(await s.command("glue"), /waiting for any of 1 targets/);
      await s.command("goal-pause");
      assert.match(await s.command("glue-cancel"), /Monitor hold released/);
    }
  }
  assert.deepEqual(traces[0], traces[1]);
  assert.deepEqual(traces[0], traces[2]);
});

test("peer turns can inspect, repeat, replace and cancel a live monitor wait", async (t) => {
  const s = await sandbox(t, [discovery, proc], [goals, processes], [], false, "peer");
  await monitorStream(t, s.root);
  const result = async () =>
    (await s.until((e) => e.type === "tool_execution_end" && e.toolName === "glue_wait")).result;
  const armed = async (watch) => {
    const call = await result();
    assert.equal(call.details.state, "armed");
    assert.equal(call.details.targets[0].watch, watch);
    await s.until((e) => e.type === "agent_settled");
    assert.match(await s.command("glue"), /waiting for any of 1 targets/);
  };
  await s.command("goal-direct Wait for synthetic monitor events only.");
  await armed(0);
  await s.command("smoke-peer");
  const status = await result();
  assert.equal(status.details.state, "armed");
  assert.match(status.content[0].text, /"watch":0/);
  await armed(0);
  await s.command("smoke-peer");
  await armed(2);
  await s.command("smoke-peer");
  assert.equal((await result()).details.targets[0].watch, 2);
  assert.match((await result()).content[0].text, /Monitor hold released/);
  assert.equal((await result()).details.state, "idle");
  await armed(0);
  assert.equal(
    await s.command("smoke-state"),
    "fixture 9 true pi-goal-event,peer-message,peer-message,peer-message",
  );
  await s.command("goal-pause");
  await s.command("glue-cancel");
});

test("combined archives: actual Pi, Goal-X, Subagents, process and scripted monitor rearming", async (t) => {
  const s = await sandbox(t, [discovery, sub, proc], [goals, agents, processes]);
  assert.match(await s.command("glue-subagents"), /active: RPC v1/);
  const report = await s.command("glue");
  assert.match(report, /goal-processes: active: no monitor hold/);
  assert.match(report, /goal-subagents: active: RPC v1/);
  assert.match(await s.command("smoke-state"), /fixture 0 true/);
  const emit = await monitorStream(t, s.root);
  await s.command("goal-direct Verify the next synthetic events in this sandbox only.");
  for (const [i, marker] of ["ready-one", "ready-two", null].entries()) {
    const call = await s.until(
      (e) => e.type === "tool_execution_end" && e.toolName === "glue_wait",
    );
    assert.equal(call.result.details.targets[0].watch, i);
    await s.until((e) => e.type === "agent_settled");
    assert.match(await s.command("glue"), /waiting for any of 1 targets/);
    if (marker) await emit(marker);
  }
  const expected = "fixture 4 true pi-goal-event,pi-processes:notification,pi-goal-event";
  assert.equal(await s.command("smoke-state"), expected);
  await s.command("goal-pause");
  assert.match(await s.command("glue-cancel"), /Monitor hold released/);
  assert.equal(await s.command("smoke-state"), expected);
});
