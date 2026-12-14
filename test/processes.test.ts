import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { list, MonitorHold } from "../packages/goal-processes/src/monitor.ts";

function provider() {
  const events = new EventEmitter();
  return {
    on: (name: string, listener: (value: unknown) => void) => {
      events.on(name, listener);
      return () => {
        events.off(name, listener);
      };
    },
    emit: events.emit.bind(events),
    events,
  };
}

test("no or ambiguous process registry cannot supply session ownership", () => {
  const bus = provider();
  assert.throws(() => list(bus), /one pi-processes/);
  for (let i = 0; i < 2; i++) bus.events.on("processes:request:list", ({ reply }) => reply([]));
  assert.throws(() => list(bus), /one pi-processes/);
});

test("malformed matcher metadata cannot strand a goal; disposal removes all observers", async () => {
  const bus = provider();
  const hold = new MonitorHold(bus, "fixture");
  const match = {
    mode: "regex",
    stream: "stdout",
    on: "turn",
    repeat: true,
    fired: false,
    pattern: "ready",
  };
  for (const invalid of [
    { stream: "n/a" },
    { mode: "n/a" },
    { pattern: "" },
    { repeat: 0 },
    { on: "ignore" },
  ]) {
    bus.events.once("processes:request:list", ({ reply }) =>
      reply([{ id: "A", status: "running", wake: { watches: [{ ...match, ...invalid }] } }]),
    );
    await assert.rejects(hold.arm([{ id: "A" }]), /eligible/);
  }
  hold.dispose();
  assert.deepEqual(bus.events.eventNames(), []);
});

test("shutdown cancels outstanding Goal-X RPC even if the provider never answers", async () => {
  const bus = provider();
  const hold = new MonitorHold(bus, "fixture");
  bus.events.once("processes:request:list", ({ reply }) =>
    reply([
      {
        id: "A",
        status: "running",
        wake: {
          watches: [
            {
              mode: "literal",
              pattern: "ok",
              on: "context",
              stream: "both",
              repeat: false,
              fired: false,
            },
          ],
        },
      },
    ]),
  );
  const pending = hold.arm([{ id: "A" }]);
  assert.ok(bus.events.eventNames().some((n) => String(n).startsWith("pi-goal:rpc:v1:reply:")));
  hold.dispose();
  await assert.rejects(pending, /did not confirm/);
  assert.deepEqual(bus.events.eventNames(), []);
});
