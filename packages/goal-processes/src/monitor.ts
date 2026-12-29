import { type Bus, record, runningGoal } from "./goal.ts";

export type Target = { id: string; watch?: number };
export const source = "pi-glue:goal-processes";

export function list(bus: Bus) {
  let rows: unknown;
  let replies = 0;
  bus.emit("processes:request:list", {
    reply(value: unknown) {
      rows = value;
      replies++;
    },
  });
  if (replies !== 1 || !Array.isArray(rows))
    throw new Error("Expected one pi-processes list provider.");
  return rows.map(record);
}

// The matcher index is process-local. Retain its definition as well, so replacing
// or moving a watch cannot silently retarget an outstanding dependency.
function select(bus: Bus, targets: Target[]) {
  const rows = list(bus);
  // An exit satisfies the any-of request even if the producer discarded its
  // watches. Missing rows and termination timeouts are not evidence of exit.
  for (const { id } of targets) {
    const row = rows.find((item) => item?.id === id);
    if (row?.status !== "exited" && row?.status !== "killed") continue;
    const exitCode =
      typeof row.exitCode === "number" && Number.isInteger(row.exitCode) ? row.exitCode : null;
    return {
      id,
      status: row.status,
      exitCode,
      endReason: typeof row.endReason === "string" ? row.endReason : null,
      success:
        row.status === "exited" &&
        row.endReason === "exit" &&
        row.success === true &&
        exitCode === 0,
    };
  }
  return targets.map(({ id, watch }) => {
    const row = rows.find((item) => item?.id === id);
    const watches = record(row?.wake)?.watches;
    if (row?.status !== "running" || !Array.isArray(watches))
      throw new Error("Select running processes with configured log watches.");
    const selected = watches.flatMap((raw, index) => {
      const w = record(raw);
      if (
        (watch !== undefined && index !== watch) ||
        !w ||
        (w.on !== "turn" && w.on !== "context") ||
        typeof w.pattern !== "string" ||
        !w.pattern ||
        (w.mode !== "literal" && w.mode !== "regex") ||
        (w.stream !== "stdout" && w.stream !== "stderr" && w.stream !== "both") ||
        typeof w.repeat !== "boolean" ||
        typeof w.fired !== "boolean" ||
        (!w.repeat && w.fired)
      )
        return [];
      return [
        { index, pattern: w.pattern, mode: w.mode, stream: w.stream, on: w.on, repeat: w.repeat },
      ];
    });
    if (!selected.length)
      throw new Error("No eligible next match: check watch index, attention or one-shot state.");
    return { id, selected };
  });
}

type Wait = {
  targets: Target[];
  definitions: Extract<ReturnType<typeof select>, unknown[]>;
  controller: AbortController;
  goal?: string;
  release?: NodeJS.Immediate;
};

export class MonitorHold {
  private current?: Wait;
  private pending?: Wait;
  private bus: Bus;
  private session: string;
  private off: (() => void)[];
  constructor(bus: Bus, session: string) {
    this.bus = bus;
    this.session = session;
    this.off = [
      bus.on("processes:notification", (raw) => this.match(raw)),
      bus.on("processes:ended", (raw) => {
        const id = record(raw)?.id;
        for (const wait of [this.current, this.pending]) {
          if (wait?.targets.some((t) => t.id === id)) this.consume(wait);
        }
      }),
      bus.on("processes:changed", () => this.checkWatches()),
    ];
  }
  status() {
    const wait = this.current ?? this.pending;
    return {
      state: !wait ? "idle" : wait.release ? "released" : wait.goal ? "armed" : "validating",
      goal: wait?.goal,
      targets: wait?.targets.map((target) => ({ ...target })) ?? [],
    };
  }
  describe() {
    if (!this.current) return this.pending ? "active: validating wait" : "active: no monitor hold";
    if (this.current.release) return "active: event received";
    return this.current.goal
      ? `active: waiting for any of ${this.current.targets.length} targets`
      : "active: validating wait";
  }
  private publish(count: number) {
    this.bus.emit("pi-goal:busy", { source, count });
  }
  async arm(targets: Target[], signal?: AbortSignal) {
    if (!this.off.length) throw new Error("Session ended.");
    if (this.pending) throw new Error("Monitor registration in progress.");
    signal?.throwIfAborted();
    if (this.current?.release) this.cancel();
    const previous = this.current;
    const definitions = select(this.bus, targets);
    if (!Array.isArray(definitions)) return definitions;
    const wait: Wait = {
      targets,
      definitions,
      controller: new AbortController(),
    };
    // Capture events even while the snapshot request is pending. Do not publish
    // a positive count until both providers confirm the dependency.
    // Keep the old selection live throughout admission. Neither a replay nor a
    // replacement should pulse busy through zero or restart the fallback timer.
    this.pending = wait;
    try {
      const guard = signal
        ? AbortSignal.any([signal, wait.controller.signal])
        : wait.controller.signal;
      const id = await runningGoal(this.bus, this.session, guard).catch((error) => {
        // A rejected candidate leaves its predecessor intact, but losing Goal-X
        // eligibility invalidates both. Never cancel a newer registration.
        if (!guard.aborted && this.pending === wait) this.cancel();
        throw error;
      });
      guard.throwIfAborted();
      if (previous && previous.goal !== id) {
        this.cancel();
        throw new Error("Focused goal changed; review its dependencies before waiting.");
      }
      const confirmed = select(this.bus, targets);
      if (!Array.isArray(confirmed)) return confirmed;
      if (
        this.current !== previous ||
        previous?.release ||
        wait.release ||
        JSON.stringify(confirmed) !== JSON.stringify(wait.definitions)
      )
        throw new Error("Monitor changed during registration; review recent events.");
      wait.goal = id;
      this.current = wait;
      this.pending = undefined;
      previous?.controller.abort();
      if (!previous) this.publish(1);
    } finally {
      if (this.pending === wait) {
        this.pending = undefined;
        if (wait.release) clearImmediate(wait.release);
        wait.controller.abort();
      }
    }
  }
  private match(raw: unknown) {
    const n = record(raw);
    const match = record(n?.logMatch);
    if (
      n?.kind !== "log_match" ||
      !match ||
      (match.stream !== "stdout" && match.stream !== "stderr")
    )
      return;
    for (const wait of [this.current, this.pending]) {
      if (
        wait?.definitions.some(
          (d) =>
            d.id === n.processId &&
            d.selected.some(
              (w) =>
                w.index === match.matcherIndex &&
                w.pattern === match.pattern &&
                w.mode === match.mode &&
                (w.stream === "both" || w.stream === match.stream),
            ),
        )
      )
        this.consume(wait);
    }
  }
  private unchanged(wait: Wait) {
    try {
      return JSON.stringify(select(this.bus, wait.targets)) === JSON.stringify(wait.definitions);
    } catch {
      return false;
    }
  }
  checkWatches() {
    for (const wait of [this.current, this.pending]) {
      if (wait && !this.unchanged(wait)) this.consume(wait);
    }
  }
  private consume(wait: Wait) {
    if (wait.release) return;
    // Let the producer finish its native notification first, independent of bus
    // listener order. Goal-X alone schedules on release if no run is active.
    wait.release = setImmediate(() => {
      if (this.current === wait) this.cancel();
    });
  }
  async beforeSettle() {
    const wait = this.current;
    if (!wait?.goal) return;
    if (wait.release) {
      this.cancel();
      return;
    }
    const id = await runningGoal(this.bus, this.session, wait.controller.signal).catch(
      () => undefined,
    );
    if (this.current !== wait) return;
    if (id !== wait.goal || wait.release || !this.unchanged(wait)) this.cancel();
    else this.publish(1);
  }
  cancel() {
    const wait = this.current;
    const pending = this.pending;
    this.pending = undefined;
    this.current = undefined;
    if (pending?.release) clearImmediate(pending.release);
    pending?.controller.abort();
    if (!wait) return !!pending;
    if (wait.release) clearImmediate(wait.release);
    wait.controller.abort();
    if (wait.goal) this.publish(0);
    return true;
  }
  dispose() {
    for (const off of this.off.splice(0)) off();
    this.cancel();
  }
}
