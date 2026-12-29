import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { goal, inactiveReason, legacy, partners } from "../shared/catalog.ts";
import { claim, status } from "../shared/status.ts";

const sub = "goal-subagents";
const proc = "goal-processes";
const valid = () =>
  new Map<string, string>([
    [goal, "0.39.2"],
    [partners[sub], "0.91.0"],
    [partners[proc], "0.14.1"],
  ]);

test("separate eligibility from an installed or capable owner", () => {
  const found = valid();
  for (const id of [sub, proc] as const) {
    assert.equal(inactiveReason(id, found, "1.10.0", false), undefined);
    assert.match(inactiveReason(id, found, "1.10.0", true) ?? "", /child/);
    assert.match(inactiveReason(id, found, "1.9.1", false) ?? "", /Pi/);
    assert.match(inactiveReason(id, new Map(), "1.10.0", false) ?? "", /missing/);
  }
  found.set(legacy, "0.1.0");
  assert.match(inactiveReason(sub, found, "1.10.0", false) ?? "", /existing owner/);
  assert.equal(inactiveReason(proc, found, "1.10.0", false), undefined);
  for (const [name, version] of [
    [goal, "0.36.2"],
    [partners[sub], "0.90.0"],
    [partners[proc], "0.14.0"],
  ] as const) {
    const earlier = valid();
    earlier.set(name, version);
    assert.equal(inactiveReason(sub, earlier, "1.10.0", false), undefined);
    assert.equal(inactiveReason(proc, earlier, "1.10.0", false), undefined);
  }
});

test("Pi 1.12 admission stays scoped to inspected versions", () => {
  const found = valid().set(goal, "0.39.4").set(partners[proc], "0.15.0");
  for (const id of [sub, proc] as const) {
    assert.equal(inactiveReason(id, found, "1.12.0", false), undefined);
    for (const host of ["1.11.0", "1.12.0-beta", "1.12.1"])
      assert.match(inactiveReason(id, found, host, false) ?? "", /Pi/);
    assert.match(inactiveReason(id, valid().set(goal, "0.39.5"), "1.12.0", false) ?? "", /Goal-X/);
  }
  assert.match(
    inactiveReason(proc, valid().set(partners[proc], "0.15.1"), "1.12.0", false) ?? "",
    /pi-processes/,
  );
});

test("do not assume support for uninspected busy hooks, older event sets or prereleases", () => {
  for (const v of ["0.35.6", "0.36.5", "0.39.3", "0.40.0", "0.36.2-beta", "unknown", "ambiguous"]) {
    assert.match(inactiveReason(sub, valid().set(goal, v), "1.10.0", false) ?? "", /Goal-X/);
  }
  for (const v of ["0.82.0", "0.91.1", "0.92.0"]) {
    assert.match(
      inactiveReason(sub, valid().set(partners[sub], v), "1.10.0", false) ?? "",
      /Subagents/,
    );
  }
  for (const v of ["0.13.0", "0.14.2"]) {
    assert.match(
      inactiveReason(proc, valid().set(partners[proc], v), "1.10.0", false) ?? "",
      /pi-processes/,
    );
  }
});

test("one diagnostic owner per responsibility and session, releasable on shutdown", () => {
  const events = new EventEmitter();
  const bus = {
    on: (key: string, handler: (x: unknown) => void) => {
      events.on(key, handler);
      return () => {
        events.off(key, handler);
      };
    },
    emit: events.emit.bind(events),
  };
  const off = claim(bus, sub, "A", () => "first");
  assert.ok(off);
  assert.equal(
    claim(bus, sub, "A", () => "duplicate"),
    undefined,
  );
  assert.equal(status(bus, sub, "B"), undefined);
  assert.equal(status(bus, proc, "A"), undefined);
  assert.equal(status(bus, sub, "A"), "first");
  off();
  assert.equal(status(bus, sub, "A"), undefined);
});
