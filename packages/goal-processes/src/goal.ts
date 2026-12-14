import { randomUUID } from "node:crypto";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
export type Bus = Pick<ExtensionAPI["events"], "emit" | "on">;
export function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

// The public Goal-X host protocol is request/reply, not a change stream.
// Only read it at explicit admission and settlement; never invoke host actions.
function read(bus: Bus, sessionId: string, method: "snapshot" | "settings", signal: AbortSignal) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    signal.throwIfAborted();
    const requestId = randomUUID();
    const abort = () => finish();
    const timer = setTimeout(abort, 2000);
    const off = bus.on(`pi-goal:rpc:v1:reply:${requestId}`, (raw) => {
      const reply = record(raw);
      if (reply?.requestId !== requestId) return;
      finish(reply.v === 1 && reply.ok === true ? record(reply.data) : undefined);
    });
    function finish(value?: Record<string, unknown>) {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      off();
      if (value?.v === 1) resolve(value);
      else reject(new Error("Goal-X did not confirm the current session. No hold applied."));
    }
    signal.addEventListener("abort", abort, { once: true });
    try {
      bus.emit("pi-goal:rpc:v1:request", { v: 1, requestId, sessionId, method });
    } catch {
      finish();
    }
  });
}

export async function runningGoal(bus: Bus, sessionId: string, signal: AbortSignal) {
  const settings = await read(bus, sessionId, "settings", signal);
  if (record(settings.effective)?.strictExecutionContract !== false)
    throw new Error(
      "Glue requires normal continuation. Use Goal-X’s own wait protocol for strict goals.",
    );
  const view = await read(bus, sessionId, "snapshot", signal);
  const goal = record(view.goal);
  if (
    view.sessionId !== sessionId ||
    view.focused !== true ||
    typeof goal?.id !== "string" ||
    !goal.id ||
    record(goal.status)?.code !== "running"
  )
    throw new Error("No running auto-continue goal focused in this session.");
  return goal.id;
}
