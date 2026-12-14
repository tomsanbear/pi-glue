import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { resolve } from "node:path";
import test from "node:test";
import factory from "../../packages/goal-subagents/src/index.ts";
import { status } from "../../shared/status.ts";

function fixture(t, legacy) {
  const hooks = new Map();
  const calls = [];
  const emitter = new EventEmitter();
  const events = {
    on(name, fn) {
      emitter.on(name, fn);
      return () => emitter.off(name, fn);
    },
    emit(name, payload) {
      calls.push(name);
      emitter.emit(name, payload);
    },
  };
  const ctx = { sessionManager: { getSessionId: () => "fixture" } };
  const tool = (pkg) => ({
    sourceInfo: { origin: "package", baseDir: resolve("node_modules", pkg) },
  });
  factory({
    events,
    on: (name, fn) => hooks.set(name, fn),
    registerCommand() {},
    getAllTools: () => [tool("pi-goal-x"), tool("pi-subagents")],
    getCommands: () =>
      legacy
        ? [
            {
              name: "goal-subagents-bridge",
              source: "extension",
              sourceInfo: { origin: "top-level" },
            },
          ]
        : [],
  });
  const run = (event, data = {}) => hooks.get(event)?.(data, ctx);
  t.after(() => run("session_shutdown"));
  run("session_start");
  return { calls, run, report: () => status(events, "goal-subagents", "fixture") };
}

test("stand down for legacy bridge even if loaded from a single file", async (t) => {
  const f = fixture(t, true);
  await f.run("tool_execution_end", { toolName: "subagent" });
  await f.run("agent_before_settle");
  assert.match(f.report(), /existing owner/);
  assert.ok(!f.calls.some((name) => name.startsWith("subagents:") || name === "pi-goal:busy"));
  f.run("session_shutdown");
  assert.equal(f.report(), undefined);
});

test("without legacy ownership the same package provenance permits RPC discovery", (t) => {
  const f = fixture(t, false);
  assert.match(f.report(), /checking Subagents RPC/);
});
