// Evaluation fixture only. No extension entry point, child agent or model.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import {
  registerBackgroundWorkProvider,
  snapshotBackgroundWork,
} from "pi-subagents/background-work";
import { drainOutstandingWork } from "../../node_modules/pi-subagents/src/runs/background/auto-drain.js";

const { ProcessManager } = await createJiti(import.meta.url, { fsCache: false }).import(
  resolve("node_modules/@aliou/pi-processes/src/manager/index.ts"),
);

test(
  "drain waits for explicitly registered finite work only, without moving ownership",
  { timeout: 10000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), "glue-child-"));
    const manager = new ProcessManager({ startExitGraceMs: 0 });
    t.after(() => {
      manager.cleanup();
      rmSync(root, { recursive: true, force: true });
    });
    const start = (name) =>
      manager.start(name, 'read -r result; exit "$result"', root, {
        HOME: root,
        PATH: process.env.PATH,
      });
    const job = await start("finite");
    const service = await start("persistent");
    const other = await start("other-child");
    const bus = new EventEmitter();
    manager.onEvent((event) => {
      if (event.type === "process_ended") bus.emit("processes:ended", event.info);
    });
    const child = {
      state: { currentSessionId: join(root, "child.jsonl"), supervisorOwnerSessionId: "child" },
      asyncDirRoot: root,
      resultsDir: root,
      timeoutMs: 3000,
      events: {
        on(name, fn) {
          bus.on(name, fn);
          return () => bus.off(name, fn);
        },
      },
    };
    // Negative control: an active process by itself does not keep a child alive.
    await drainOutstandingWork(child);
    assert.equal(manager.get(job.id).status, "running");
    const finite = [
      { id: job.id, sessionId: "child" },
      { id: other.id, sessionId: "sibling" },
    ];
    const off = registerBackgroundWorkProvider({
      name: "fixture-only",
      wakeChannels: ["processes:ended"],
      listActiveWork: () => finite.filter((item) => manager.get(item.id)?.status === "running"),
    });
    t.after(off);
    assert.deepEqual(
      snapshotBackgroundWork(["child"]).items.map((item) => item.id),
      [job.id],
    );
    assert.deepEqual(snapshotBackgroundWork(["parent"]).items, []);
    await drainOutstandingWork({ ...child, state: { currentSessionId: "parent" } });
    const drain = drainOutstandingWork(child);
    assert.equal(bus.listenerCount("processes:ended"), 1);
    assert.equal(manager.writeToStdin(job.id, "0\n").ok, true);
    await drain;
    assert.equal(manager.get(job.id).exitCode, 0);
    assert.equal(bus.listenerCount("processes:ended"), 0);
    assert.equal(manager.get(service.id).status, "running");
    assert.equal(manager.get(other.id).status, "running");
    // Excluding services from the snapshot does not detach them from shutdown.
    assert.equal((await manager.kill(service.id)).ok, true);
    const siblingDrain = drainOutstandingWork({ ...child, state: { currentSessionId: "sibling" } });
    assert.equal(bus.listenerCount("processes:ended"), 1);
    assert.equal(manager.writeToStdin(other.id, "7\n").ok, true);
    await siblingDrain;
    assert.equal(manager.get(other.id).exitCode, 7);
    off();
    assert.deepEqual(snapshotBackgroundWork(["child"]).providers, []);
  },
);

test("worker lacks process by default and provider items cannot signal exit status", () => {
  const tools = readFileSync("node_modules/pi-subagents/agents/worker.md", "utf8")
    .match(/^tools: (.+)$/m)[1]
    .split(/,\s*/);
  assert.ok(tools.includes("bash"));
  assert.ok(!tools.includes("process"));
  const dispose = registerBackgroundWorkProvider({
    name: "permissions",
    listActiveWork: () => [{ id: "job", sessionId: "child", exitCode: 1 }],
  });
  try {
    assert.throws(() => snapshotBackgroundWork(["child"]), /unknown fields: exitCode/);
  } finally {
    dispose();
  }
});
