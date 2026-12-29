// Compatibility test against unmodified, installed upstream implementations.
// Never launches a child or calls a model. Only test-owned goal state is mutated.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { setImmediate as nextEvent } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { MonitorHold, source } from "../../packages/goal-processes/src/monitor.ts";
import { Bridge } from "../../packages/goal-subagents/src/bridge.ts";

const goalRoot = path.resolve("node_modules/pi-goal-x");
const subRoot = path.resolve("node_modules/pi-subagents");
// Pi supplies peer aliases to extensions. Reproduce that loading environment,
// not the user's settings, sessions, tokens, or provider registry.
const alias = {};
for (const name of ["pi-coding-agent", "pi-agent-core", "pi-tui"]) {
  for (const scope of ["@earendil-works", "@mariozechner"]) {
    alias[`${scope}/${name}`] = fileURLToPath(import.meta.resolve(`@earendil-works/${name}`));
  }
}
const hostDir = path.dirname(alias["@earendil-works/pi-coding-agent"]);
for (const scope of ["@earendil-works", "@mariozechner"]) {
  for (const suffix of ["", "/compat"])
    alias[`${scope}/pi-ai${suffix}`] = path.join(
      hostDir,
      "core/extensions/pi-ai-extension-view.js",
    );
  for (const suffix of ["/models", "/oauth", "/providers/all"])
    alias[`${scope}/pi-ai${suffix}`] = fileURLToPath(
      import.meta.resolve(`@earendil-works/pi-ai${suffix}`),
    );
}
for (const name of ["typebox", "typebox/compile", "typebox/value"])
  alias[name] = fileURLToPath(import.meta.resolve(name));
const loader = createJiti(import.meta.url, { alias, fsCache: false });
const { GoalScheduler } = await loader.import(path.join(goalRoot, "extensions/goal-scheduler.ts"));
const { createGoal } = await loader.import(path.join(goalRoot, "extensions/goal-record.ts"));
const { newGoalScheduler } = await loader.import(
  path.join(goalRoot, "extensions/goal-scheduler-state.ts"),
);
const { invalidateGoalSettingsCache } = await loader.import(
  path.join(goalRoot, "extensions/settings/files.ts"),
);
const rpcPath = ["src/extension/rpc.js", "src/extension/rpc.ts"]
  .map((name) => path.join(subRoot, name))
  .find(existsSync);
assert.ok(rpcPath);
const { registerSubagentRpcBridge } = await loader.import(rpcPath);

function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), "pi-bridge-contract-"));
  const names = [
    "PI_GOAL_GLOBAL_SETTINGS_FILE",
    "PI_GOAL_SETTINGS_FILE",
    "PI_GOAL_STRICT_EXECUTION_CONTRACT",
    "PI_GOAL_IDLE_CONTINUATION_BACKOFF",
    "PI_GOAL_MAX_AUTONOMOUS_RUNS",
  ];
  const previous = names.map((name) => process.env[name]);
  process.env.PI_GOAL_GLOBAL_SETTINGS_FILE = path.join(root, "no-global.json");
  process.env.PI_GOAL_SETTINGS_FILE = path.join(root, "no-project.json");
  process.env.PI_GOAL_STRICT_EXECUTION_CONTRACT = "false";
  process.env.PI_GOAL_IDLE_CONTINUATION_BACKOFF = "false";
  delete process.env.PI_GOAL_MAX_AUTONOMOUS_RUNS;
  invalidateGoalSettingsCache();
  const listeners = new Map();
  const bus = {
    on(name, fn) {
      const set = listeners.get(name) ?? new Set();
      set.add(fn);
      listeners.set(name, set);
      return () => set.delete(fn);
    },
    emit(name, data) {
      for (const fn of [...(listeners.get(name) ?? [])]) fn(data);
    },
  };
  const notifications = [];
  const ctx = {
    cwd: root,
    sessionManager: { getSessionId: () => "parent", getSessionFile: () => undefined },
    ui: { notify: (msg) => notifications.push(msg) },
  };
  const goal = createGoal({ objective: "Fixture only", autoContinue: true, sisyphus: false });
  goal.scheduler = newGoalScheduler("parent");
  const sent = [];
  const core = {
    pi: { events: bus },
    state: { goal },
    loadedCommands: undefined,
    reconcileFocusedGoalFromDisk() {},
    updateUI() {},
    clearActiveAccounting() {},
    interruption: { isHeld: () => false },
    goalService: {
      flushForAudit: () => undefined,
      isTurnBuffered: () => false,
      apply(_ctx, { mutate }) {
        core.state.goal = mutate(core.state.goal);
        return { ok: true, goal: core.state.goal };
      },
    },
    runtime: {
      clearContinuationState() {},
      clearContinuationTimer() {},
      queueContinuation() {
        const details = scheduler.claim(ctx);
        if (details)
          sent.push({
            role: "custom",
            customType: "pi-goal-event",
            details: { ...details, version: 3, kind: "checkpoint", goalId: core.state.goal.id },
          });
      },
    },
  };
  const scheduler = new GoalScheduler(core);
  scheduler.attach(ctx);
  const state = {
    currentSessionId: "parent",
    statusProjectionSessionId: "parent",
    foregroundControls: new Map(),
    asyncJobs: new Map(),
  };
  const rpc = registerSubagentRpcBridge({
    events: bus,
    getContext: () => ctx,
    state,
    execute: () => {
      throw new Error("Unexpected executor-backed RPC");
    },
  });
  const bridge = new Bridge(bus);
  const add = (id, sessionId = "parent") =>
    state.asyncJobs.set(id, {
      asyncId: id,
      sessionId,
      mode: "workflow",
      status: "running",
      startedAt: Date.now(),
    });
  t.after(() => {
    scheduler.shutdown();
    bridge.stop();
    rpc.dispose();
    for (let i = 0; i < names.length; i++) {
      if (previous[i] === undefined) delete process.env[names[i]];
      else process.env[names[i]] = previous[i];
    }
    invalidateGoalSettingsCache();
    rmSync(root, { recursive: true, force: true });
  });
  return { ctx, state, core, bus, sent, scheduler, bridge, add };
}

test("default Goal-X refuses a fresh event-only declaration and supplies no token to wake", (t) => {
  const h = fixture(t);
  h.scheduler.begin(h.ctx);
  const result = h.scheduler.declare(h.ctx, {
    kind: "wait",
    reason: "Next selected match",
    deadline: new Date(Date.now() + 60_000).toISOString(),
  });
  assert.equal(result.terminate, false);
  assert.match(result.content[0].text, /New waits require strictExecutionContract=true/);
  assert.equal(result.details.waitToken, undefined);
  assert.equal(h.core.state.goal.scheduler.wait, undefined);
  h.scheduler.settled(h.ctx);
  assert.equal(h.sent.length, 1);
});

test("zero-tool policies: every pre-pause idle threshold suppresses the next dispatch", (t) => {
  // Both policies see exactly the same prefix in the blocked and productive
  // futures. The scheduler sink records a dispatch immediately, without sleeps.
  for (const threshold of [0, 1, 2, 3]) {
    const h = fixture(t);
    h.bus.on("processes:request:list", ({ reply }) => reply([monitor("events")]));
    h.scheduler.begin(h.ctx);
    h.scheduler.noteTool();
    for (let i = 0; i < threshold; i++) {
      h.scheduler.settled(h.ctx);
      assert.equal(h.sent.length, i + 1);
      h.scheduler.begin(h.ctx);
      h.scheduler.message(h.ctx, h.sent[i]);
    }
    const prior = h.sent.length;
    h.bus.emit("processes:request:list", {
      reply: (rows) => {
        const armed = rows.some(
          (row) =>
            row.status === "running" &&
            row.wake.watches.some((w) => w.on === "turn" && (w.repeat || !w.fired)),
        );
        if (armed) h.bus.emit("pi-goal:busy", { source: "fixture-candidate", count: 1 });
      },
    });
    h.scheduler.settled(h.ctx);
    assert.equal(h.sent.length, prior, "no next turn even if it could do independent work");
    assert.equal(h.core.state.goal.status, "active");
    h.bus.emit("pi-goal:busy", { source: "fixture-candidate", count: 0 });
    assert.equal(
      h.sent.length,
      prior + 1,
      "only releasing the inferred hold makes that turn available",
    );
  }
});

test("monitor control: three persistent watches alone cause four idle checkpoints then pause", (t) => {
  const h = fixture(t);
  h.bus.on("processes:request:list", ({ reply }) =>
    reply(["events", "space", "health"].map(monitor)),
  );
  h.scheduler.begin(h.ctx);
  h.scheduler.noteTool();
  h.scheduler.settled(h.ctx);
  for (let i = 0; i < 4; i++) {
    assert.equal(h.sent.length, i + 1);
    h.scheduler.begin(h.ctx);
    h.scheduler.message(h.ctx, h.sent[i]);
    h.scheduler.settled(h.ctx);
  }
  assert.equal(h.sent.length, 4);
  assert.equal(h.core.state.goal.status, "paused");
  assert.match(h.core.state.goal.pauseReason, /no tool call in 4/);
});

function monitor(id) {
  return {
    id,
    status: "running",
    wake: {
      watches: [
        {
          pattern: "ready",
          on: "turn",
          stream: "both",
          mode: "literal",
          repeat: true,
          fired: false,
        },
      ],
    },
  };
}

// Bind a deterministic monitor bus and read-only dashboard to the real scheduler.
function monitors(t) {
  const h = fixture(t);
  const rows = ["events", "space", "health"].map(monitor);
  const counts = [];
  const options = { strict: false, otherSession: false };
  h.bus.on("pi-goal:busy", (event) => {
    if (event.source === source) counts.push(event.count);
  });
  h.bus.on("processes:request:list", ({ reply }) => reply(rows));
  h.bus.on("pi-goal:rpc:v1:request", ({ requestId, method, sessionId }) => {
    const g = h.core.state.goal;
    const data =
      method === "settings"
        ? { v: 1, effective: { strictExecutionContract: options.strict } }
        : {
            v: 1,
            sessionId: options.otherSession ? "other" : sessionId,
            focused: true,
            goal: { id: g.id, status: { code: g.status === "active" ? "running" : g.status } },
          };
    h.bus.emit(`pi-goal:rpc:v1:reply:${requestId}`, { v: 1, requestId, ok: true, data });
  });
  const hold = new MonitorHold(h.bus, "parent");
  t.after(() => hold.dispose());
  const fire = (processId, matcherIndex = 0) =>
    h.bus.emit("processes:notification", {
      kind: "log_match",
      processId,
      attention: "turn",
      logMatch: { pattern: "ready", mode: "literal", stream: "stdout", matcherIndex },
    });
  const arm = async () => {
    h.scheduler.noteTool();
    await hold.arm([{ id: "events", watch: 0 }, { id: "space" }]);
    await hold.beforeSettle();
    h.scheduler.settled(h.ctx);
  };
  h.scheduler.begin(h.ctx);
  return { ...h, rows, counts, hold, fire, arm, options };
}

test("monitor waits survive unrelated activity and rearm across six real scheduler settlements", async (t) => {
  const h = monitors(t);
  await h.arm();
  h.fire("health");
  h.fire("events", 1);
  await nextEvent();
  assert.equal(h.sent.length, 0);
  for (let i = 0; i < 6; i++) {
    h.fire(i % 2 ? "events" : "space");
    // A native notification owns the turn, not a second Glue dispatch.
    h.scheduler.begin(h.ctx);
    h.scheduler.message(h.ctx, { role: "custom", customType: "pi-processes:notification" });
    await nextEvent();
    assert.equal(h.counts.at(-1), 0);
    await h.arm();
    assert.equal(h.sent.length, 0);
    assert.equal(h.core.state.goal.status, "active");
  }
  assert.equal(
    h.rows.every((r) => r.status === "running"),
    true,
  );
  assert.equal(h.counts.filter((n) => n === 0).length, 6);
});

test("a peer wake can repeat or replace a wait without opening a scheduling gap", async (t) => {
  const h = monitors(t);
  await h.arm();
  h.scheduler.begin(h.ctx);
  h.scheduler.message(h.ctx, { role: "custom", customType: "peer-message" });
  await h.hold.arm([{ id: "space" }, { id: "events", watch: 0 }]);
  assert.deepEqual(h.counts, [1, 1]);
  await assert.rejects(h.hold.arm([{ id: "missing" }]), /running processes/);
  assert.equal(h.hold.status().targets.length, 2);
  await h.hold.arm([{ id: "health" }]);
  assert.deepEqual(h.hold.status().targets, [{ id: "health" }]);
  h.fire("space");
  await nextEvent();
  assert.deepEqual(h.counts, [1, 1]);
  h.fire("health");
  await nextEvent();
  assert.deepEqual(h.counts, [1, 1, 0]);
  assert.equal(h.hold.status().state, "idle");
});

test("replacement respects racing events, cancellation and goal changes", async (t) => {
  const h = monitors(t);
  await h.arm();
  const replace = () => h.hold.arm([{ id: "health" }]);
  const pending = replace();
  h.fire("health");
  await assert.rejects(pending, /changed/);
  assert.equal(h.hold.status().targets.length, 2);
  const oldEvent = replace();
  h.fire("space");
  await assert.rejects(oldEvent, /changed/);
  await nextEvent();
  assert.equal(h.hold.status().state, "idle");
  await h.arm();
  const cancelled = replace();
  assert.equal(h.hold.cancel(), true);
  await assert.rejects(cancelled);
  assert.equal(h.hold.cancel(), false);
  await h.arm();
  h.core.state.goal.id = "different";
  await assert.rejects(replace(), /goal changed/i);
  assert.equal(h.hold.status().state, "idle");
});

test("strict mode and lost session ownership invalidate an existing hold on re-arm", async (t) => {
  for (const option of ["strict", "otherSession"]) {
    const h = monitors(t);
    await h.arm();
    h.options[option] = true;
    await assert.rejects(h.hold.arm([{ id: "health" }]), /strict|focused/);
    assert.equal(h.hold.status().state, "idle");
    assert.deepEqual(h.counts, [1, 1, 0]);
  }
});

test("a confirmed terminal member satisfies any-of without publishing a hold or claiming job success", async (t) => {
  const h = monitors(t);
  for (const [status, exitCode, success] of [
    ["exited", 0, true],
    ["exited", 7, false],
    ["killed", null, false],
  ]) {
    Object.assign(h.rows[1], {
      status,
      exitCode,
      success,
      endReason: status === "killed" ? "signal" : "exit",
      wake: undefined,
    });
    const ended = await h.hold.arm([{ id: "events" }, { id: "space", watch: 0 }]);
    assert.equal(ended.id, "space");
    assert.equal(ended.success, success);
    assert.equal(ended.exitCode, exitCode);
    assert.equal(h.hold.status().state, "idle");
  }
  h.rows[1].status = "terminate_timeout";
  await assert.rejects(h.hold.arm([{ id: "space" }]), /running processes/);
  assert.deepEqual(h.counts, []);
  assert.equal(h.sent.length, 0);
  assert.equal(h.rows[0].status, "running");
});

test("exit before or during a replacement reports the result without clearing the old hold", async (t) => {
  const h = monitors(t);
  await h.arm();
  const replace = () => h.hold.arm([{ id: "health" }]);
  const pending = replace();
  Object.assign(h.rows[2], { status: "exited", exitCode: 3, success: false, endReason: "exit" });
  h.bus.emit("processes:ended", h.rows[2]);
  assert.equal((await pending).exitCode, 3);
  assert.equal((await replace()).success, false);
  await nextEvent();
  assert.deepEqual(h.hold.status().targets, [{ id: "events", watch: 0 }, { id: "space" }]);
  assert.deepEqual(h.counts, [1, 1]);
  assert.equal(h.sent.length, 0);
});

test("an aborted replacement or a candidate exit cannot erase the previous wait", async (t) => {
  const h = monitors(t);
  await h.arm();
  const controller = new AbortController();
  const pending = h.hold.arm([{ id: "health" }], controller.signal);
  controller.abort();
  await assert.rejects(pending);
  const retry = h.hold.arm([{ id: "health" }]);
  h.bus.emit("processes:ended", { id: "health" });
  await assert.rejects(retry, /changed/);
  await nextEvent();
  assert.deepEqual(h.hold.status().targets, [{ id: "events", watch: 0 }, { id: "space" }]);
  assert.deepEqual(h.counts, [1, 1]);
  h.fire("events");
  await nextEvent();
  assert.deepEqual(h.counts, [1, 1, 0]);
});

test("duplicate exit releases only the monitor; fleet draining allows one continuation", async (t) => {
  const h = monitors(t);
  h.add("child");
  h.bridge.start("parent");
  await h.bridge.flush();
  await h.arm();
  h.bus.emit("processes:ended", { id: "space" });
  h.bus.emit("processes:ended", { id: "space" });
  await nextEvent();
  assert.deepEqual(h.counts, [1, 1, 0]);
  assert.equal(h.sent.length, 0);
  h.state.asyncJobs.clear();
  await h.bridge.flush();
  assert.equal(h.sent.length, 1);
});

test("a context-only monitor lets the scheduler dispatch once, leaving passive watchers alone", async (t) => {
  const h = monitors(t);
  h.rows[0].wake.watches[0].on = "context";
  await h.arm();
  h.fire("events");
  h.fire("events");
  await nextEvent();
  assert.equal(h.sent.length, 1);
  h.fire("events");
  await nextEvent();
  assert.equal(h.sent.length, 1);
});

test("replaying a monitor hold cannot reset Goal-X’s 60-minute fallback", async (t) => {
  const h = monitors(t);
  const start = Date.now();
  const clock = t.mock.method(Date, "now", () => start);
  await h.arm();
  clock.mock.mockImplementation(() => start + 59 * 60_000);
  await h.hold.arm([{ id: "events", watch: 0 }, { id: "space" }]);
  await h.hold.arm([{ id: "health" }]);
  await h.hold.beforeSettle();
  h.scheduler.schedule(h.ctx);
  assert.equal(h.sent.length, 0);
  clock.mock.mockImplementation(() => start + 60 * 60_000);
  h.scheduler.schedule(h.ctx);
  assert.equal(h.sent.length, 1);
});

test("a manual pause is never reversed by a match or teardown", async (t) => {
  const h = monitors(t);
  await h.arm();
  h.core.state.goal.status = "paused";
  h.core.state.goal.autoContinue = false;
  h.fire("events");
  await nextEvent();
  h.hold.dispose();
  assert.equal(h.counts.at(-1), 0);
  assert.equal(h.sent.length, 0);
  assert.equal(h.core.state.goal.status, "paused");
});

test("fresh focus cannot inherit a wait at settlement; stale callbacks do not cancel a replacement", async (t) => {
  const h = monitors(t);
  await h.hold.arm([{ id: "events" }]);
  h.core.state.goal.id = "replacement";
  await h.hold.beforeSettle();
  assert.equal(h.counts.at(-1), 0);
  await h.hold.arm([{ id: "events" }]);
  h.fire("events");
  await h.hold.arm([{ id: "space" }]);
  await nextEvent();
  assert.equal(h.counts.at(-1), 1);
  h.hold.dispose();
  h.hold.dispose();
  h.fire("space");
  await nextEvent();
  assert.deepEqual(h.counts, [1, 0, 1, 0, 1, 0]);
});

test("changed watches fail open; disabled, previously fired and unknown monitors are not admitted", async (t) => {
  const h = monitors(t);
  await h.arm();
  h.rows[0].wake.watches[0].pattern = "changed";
  h.bus.emit("processes:changed", {});
  await nextEvent();
  assert.equal(h.sent.length, 1);
  Object.assign(h.rows[0].wake.watches[0], { repeat: false, fired: true });
  await assert.rejects(h.hold.arm([{ id: "events" }]), /eligible/);
  await assert.rejects(h.hold.arm([{ id: "absent" }]), /running processes/);
  h.options.strict = true;
  await assert.rejects(h.hold.arm([{ id: "health" }]), /strict/);
  h.options.strict = false;
  h.options.otherSession = true;
  await assert.rejects(h.hold.arm([{ id: "health" }]), /focused/);
  assert.equal(h.counts.at(-1), 0);
});

test("abort and events during admission never leave a hold behind", async (t) => {
  const h = monitors(t);
  const arming = h.hold.arm([{ id: "events" }]);
  h.fire("events");
  await assert.rejects(arming, /changed/);
  const controller = new AbortController();
  const next = h.hold.arm([{ id: "events" }], controller.signal);
  controller.abort();
  await assert.rejects(next);
  const last = h.hold.arm([{ id: "events" }]);
  h.hold.dispose();
  await assert.rejects(last);
  assert.deepEqual(h.counts, []);
});

test("negative control: real goal-x requeues and pauses despite real subagents active work", (t) => {
  const h = fixture(t);
  h.add("job");
  h.scheduler.begin(h.ctx);
  h.scheduler.settled(h.ctx);
  assert.equal(h.sent.length, 1);
  for (let i = 0; i < 4; i++) {
    h.scheduler.begin(h.ctx);
    h.scheduler.message(h.ctx, h.sent.at(-1));
    h.scheduler.settled(h.ctx);
  }
  assert.equal(h.sent.length, 4);
  assert.equal(h.core.state.goal.status, "paused");
  assert.match(h.core.state.goal.pauseReason, /no tool call in 4/);
});

test("real upstream RPC + scheduler: hold, partial completion, one final release", async (t) => {
  const h = fixture(t);
  h.add("one");
  h.add("two");
  h.add("unrelated", "other-session");
  h.bridge.start("parent");
  await h.bridge.flush();
  assert.equal(h.bridge.snapshot().active, 2);
  h.scheduler.begin(h.ctx);
  await h.bridge.barrier();
  h.scheduler.settled(h.ctx);
  assert.equal(h.sent.length, 0);
  assert.equal(h.core.state.goal.status, "active");
  h.state.asyncJobs.delete("one");
  h.bus.emit("subagent:jobs-changed", { version: 1 });
  await h.bridge.flush();
  assert.equal(h.sent.length, 0);
  h.state.asyncJobs.delete("two");
  h.bus.emit("subagent:jobs-changed", { version: 1 });
  await h.bridge.flush();
  assert.equal(h.sent.length, 1);
  await h.bridge.flush();
  assert.equal(h.sent.length, 1);
});

test("native completion turn consumes release without a second dispatch", async (t) => {
  const h = fixture(t);
  h.add("job");
  h.bridge.start("parent");
  await h.bridge.flush();
  h.scheduler.begin(h.ctx);
  h.scheduler.settled(h.ctx);
  assert.equal(h.sent.length, 0);
  h.scheduler.begin(h.ctx);
  h.scheduler.message(h.ctx, { role: "custom", customType: "subagent-notify" });
  h.state.asyncJobs.clear();
  await h.bridge.barrier();
  assert.equal(h.sent.length, 0);
  h.scheduler.settled(h.ctx);
  assert.equal(h.sent.length, 1);
});

test("completion never resumes a paused goal", async (t) => {
  const h = fixture(t);
  h.add("job");
  h.bridge.start("parent");
  await h.bridge.flush();
  h.scheduler.begin(h.ctx);
  h.scheduler.settled(h.ctx);
  h.core.state.goal.status = "paused";
  h.core.state.goal.autoContinue = false;
  h.state.asyncJobs.clear();
  await h.bridge.flush();
  assert.equal(h.sent.length, 0);
  assert.equal(h.core.state.goal.status, "paused");
});
