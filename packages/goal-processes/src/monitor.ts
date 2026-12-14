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
  definitions: ReturnType<typeof select>;
  controller: AbortController;
  goal?: string;
  release?: NodeJS.Immediate;
};

export class MonitorHold {
  private current?: Wait;
  private bus: Bus;
  private session: string;
  private off: (() => void)[];
  constructor(bus: Bus, session: string) {
    this.bus = bus;
    this.session = session;
    this.off = [
      bus.on("processes:notification", (raw) => this.match(raw)),
      bus.on("processes:ended", (raw) => {
        if (this.current?.targets.some((t) => t.id === record(raw)?.id)) this.consume();
      }),
      bus.on("processes:changed", () => this.checkWatches()),
    ];
  }
  describe() {
    if (!this.current) return "active: no monitor hold";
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
    if (this.current?.release) this.cancel();
    if (this.current)
      throw new Error("A wait is already armed. Cancel it before changing targets.");
    const wait: Wait = {
      targets,
      definitions: select(this.bus, targets),
      controller: new AbortController(),
    };
    // Capture events even while the snapshot request is pending. Do not publish
    // a positive count until both providers confirm the dependency.
    this.current = wait;
    try {
      const guard = signal
        ? AbortSignal.any([signal, wait.controller.signal])
        : wait.controller.signal;
      const id = await runningGoal(this.bus, this.session, guard);
      guard.throwIfAborted();
      if (this.current !== wait || wait.release || !this.unchanged(wait))
        throw new Error("Monitor changed during registration; review recent events.");
      wait.goal = id;
      this.publish(1);
    } catch (error) {
      if (this.current === wait) this.cancel();
      throw error;
    }
  }
  private match(raw: unknown) {
    const wait = this.current;
    if (!wait) return;
    const n = record(raw);
    const match = record(n?.logMatch);
    if (
      n?.kind !== "log_match" ||
      !match ||
      (match.stream !== "stdout" && match.stream !== "stderr")
    )
      return;
    if (
      wait.definitions.some(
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
      this.consume();
  }
  private unchanged(wait: Wait) {
    try {
      return JSON.stringify(select(this.bus, wait.targets)) === JSON.stringify(wait.definitions);
    } catch {
      return false;
    }
  }
  checkWatches() {
    if (this.current && !this.unchanged(this.current)) this.consume();
  }
  private consume() {
    const wait = this.current;
    if (!wait || wait.release) return;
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
    if (!wait) return false;
    this.current = undefined;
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
