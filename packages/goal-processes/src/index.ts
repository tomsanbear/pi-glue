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
        "Arm or replace a one-shot Goal-X wait (ends this run), inspect status or cancel the hold (continue this run). Processes keep running.",
      promptSnippet: "Hold an active goal for the next selected pi-processes event.",
      promptGuidelines: [
        'When an active goal needs a monitor event and no other work remains, call glue_wait with targets alone as the final action. Use process IDs and optional zero-based watch indices. A selected match or exit consumes the wait; unrelated notifications can leave it armed. Repeat the same targets safely or supply the full replacement set without cancelling first. Use glue_wait with action "status" to inspect or "cancel" to release without stopping processes. Never arm for passive monitoring or a strict Goal-X contract.',
      ],
      parameters: Type.Object({
        action: Type.Optional(
          Type.String({
            enum: ["arm", "status", "cancel"],
            description: "Defaults to arm. Only arm takes targets.",
          }),
        ),
        targets: Type.Optional(
          Type.Array(
            Type.Object({
              id: Type.String({ minLength: 1 }),
              watch: Type.Optional(Type.Integer({ minimum: 0, maximum: 19 })),
            }),
            { minItems: 1, maxItems: 20 },
          ),
        ),
      }),
      async execute(_, params, signal, _update, toolCtx) {
        if (toolCtx.sessionManager.getSessionId() !== session || unavailable())
          throw new Error("Monitor coordination unavailable.");
        hold ??= new MonitorHold(pi.events, session);
        const action = params.action ?? "arm";
        if (action === "status" || action === "cancel") {
          if (params.targets) throw new Error(`Omit targets for ${action}.`);
          const cancelled = action === "cancel" && hold.cancel();
          const details = hold.status();
          return {
            content: [
              {
                type: "text",
                text: `${cancelled ? "Monitor hold released. Processes are unchanged. " : ""}${JSON.stringify(details)}`,
              },
            ],
            details,
          };
        }
        if (action !== "arm" || !params.targets) throw new Error("Arming requires targets.");
        const ended = await hold.arm(params.targets, signal);
        if (ended) {
          const details = { ...hold.status(), ended };
          return {
            content: [
              {
                type: "text",
                text: `Process already ended. No new hold; inspect the result before continuing. ${JSON.stringify(details)}`,
              },
            ],
            details,
          };
        }
        return {
          content: [
            {
              type: "text",
              text: "Waiting for the next selected match or exit. /glue-cancel releases this hold without stopping monitors.",
            },
          ],
          details: hold.status(),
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
