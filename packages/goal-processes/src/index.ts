import { type ExtensionAPI, VERSION } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { inactiveReason, inChild, inventory } from "../../../shared/catalog.ts";
import { claim } from "../../../shared/status.ts";
import { list, MonitorHold } from "./monitor.ts";

export default function goalProcesses(pi: ExtensionAPI) {
  if (inChild()) return;
  let hold: MonitorHold | undefined;
  let release: (() => void) | undefined;
  let disabled: string | undefined;
  // Registration is not activation: Pi applies --tools/--exclude-tools to late
  // tools too. Re-read the effective set; never change the user's loadout.
  function unavailable() {
    if (disabled) return disabled;
    if (!release) return "not initialized";
    const active = pi.getActiveTools();
    if (!active.includes("glue_wait"))
      return "glue_wait is not enabled by Pi’s active tool selection";
    if (!active.includes("process") || !active.includes("update_goal"))
      return "process and update_goal must be enabled";
    return undefined;
  }
  const describe = () => {
    const reason = unavailable();
    return reason ? `inactive: ${reason}` : (hold?.describe() ?? "active: no monitor hold");
  };
  pi.on("session_start", (_, ctx) => {
    const session = ctx.sessionManager.getSessionId();
    release = claim(pi.events, "goal-processes", session, describe);
    if (!release) {
      disabled = "already owned";
      return;
    }
    disabled = inactiveReason("goal-processes", inventory(pi), VERSION, false);
    if (disabled) return;
    if (!["process", "update_goal"].every((name) => pi.getActiveTools().includes(name))) {
      disabled = "process and update_goal must be enabled";
      return;
    }
    if (pi.getAllTools().some((t) => t.name === "glue_wait")) {
      disabled = "glue_wait already registered";
      return;
    }
    try {
      list(pi.events);
    } catch {
      disabled = "pi-processes list protocol unavailable or ambiguous";
      return;
    }
    pi.registerTool({
      name: "glue_wait",
      label: "Wait for monitor event",
      exposure: "model-only",
      executionMode: "sequential",
      description:
        "End this run and hold automatic Goal-X continuations until any selected monitor matches or exits. No polling. One-shot; processes keep running.",
      promptSnippet: "Hold an active goal for the next selected pi-processes event.",
      promptGuidelines: [
        "When an active goal has no actionable work until a monitor event, call glue_wait alone as the final action, using IDs from process and optional zero-based watch indices. Re-arm after handling an event if still needed. Never arm for passive monitoring or a strict Goal-X contract.",
      ],
      parameters: Type.Object({
        targets: Type.Array(
          Type.Object({
            id: Type.String({ minLength: 1 }),
            watch: Type.Optional(Type.Integer({ minimum: 0, maximum: 19 })),
          }),
          { minItems: 1, maxItems: 20 },
        ),
      }),
      async execute(_, params, signal, _update, toolCtx) {
        if (toolCtx.sessionManager.getSessionId() !== session || unavailable())
          throw new Error("Monitor coordination unavailable.");
        hold ??= new MonitorHold(pi.events, session);
        await hold.arm(params.targets, signal);
        return {
          content: [
            {
              type: "text",
              text: "Waiting for the next selected match or exit. /glue-cancel releases this hold without stopping monitors.",
            },
          ],
          details: { targets: params.targets },
          terminate: true,
        };
      },
    });
  });
  pi.registerCommand("glue-cancel", {
    description: "Release the monitor hold only; an active goal may continue",
    handler: async (_, ctx) => {
      ctx.ui.notify(
        hold?.cancel() ? "Monitor hold released. Processes are unchanged." : describe(),
        "info",
      );
    },
  });
  pi.on("message_start", ({ message }) => {
    // A real user turn or Goal-X's own fallback checkpoint supersedes a wait.
    if (
      message.role === "user" ||
      (message.role === "custom" && message.customType === "pi-goal-event")
    )
      hold?.cancel();
  });
  pi.on("tool_execution_end", (event) => {
    if (event.toolName === "process") hold?.checkWatches();
  });
  pi.on("agent_before_settle", () => {
    if (!hold) return;
    if (unavailable()) {
      hold.cancel();
      return;
    }
    return hold.beforeSettle();
  });
  pi.on("agent_settled", (event) => {
    if (event.aborted) hold?.cancel();
  });
  pi.on("session_tree", () => {
    hold?.cancel();
  });
  pi.on("session_shutdown", () => {
    hold?.dispose();
    hold = undefined;
    release?.();
    release = undefined;
  });
}
