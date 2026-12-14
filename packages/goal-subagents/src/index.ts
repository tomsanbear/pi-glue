import { type ExtensionAPI, type ExtensionContext, VERSION } from "@earendil-works/pi-coding-agent";
import { inactiveReason, inChild, inventory } from "../../../shared/catalog.ts";
import { claim } from "../../../shared/status.ts";
import { Bridge } from "./bridge.ts";

export default function goalSubagents(pi: ExtensionAPI) {
  if (inChild()) return;
  let context: ExtensionContext | undefined;
  let release: (() => void) | undefined;
  let disabled: string | undefined;
  const bridge = new Bridge(pi.events, {
    warn: (message) => context?.ui.notify(message, "warning"),
  });
  function describe() {
    if (disabled) return `inactive: ${disabled}`;
    const state = bridge.snapshot();
    return state.connected
      ? `active: RPC v1, ${state.active} fleet entries`
      : `inactive: ${state.error ?? "checking Subagents RPC"}`;
  }
  pi.on("session_start", (_, ctx) => {
    const session = ctx.sessionManager.getSessionId();
    release = claim(pi.events, "goal-subagents", session, describe);
    if (!release) {
      disabled = "already owned";
      return;
    }
    disabled = inactiveReason("goal-subagents", inventory(pi), VERSION, false);
    // A standalone legacy entry file might have no package metadata. A possible
    // command collision is grounds to abstain, never grounds to activate.
    if (
      pi
        .getCommands()
        .some((c) => c.source === "extension" && /^goal-subagents-bridge(:\d+)?$/.test(c.name))
    ) {
      disabled = "existing owner: goal-subagents-bridge command";
    }
    if (disabled) return;
    context = ctx;
    bridge.start(session);
  });
  pi.on("session_tree", () => {
    if (context) return bridge.flush();
  });
  pi.on("tool_execution_end", (event) => {
    if (context && event.toolName.startsWith("subagent")) return bridge.flush();
  });
  pi.on("agent_before_settle", () => {
    if (context) return bridge.barrier();
  });
  pi.on("session_shutdown", () => {
    bridge.stop();
    release?.();
    release = undefined;
    context = undefined;
  });
  pi.registerCommand("glue-subagents", {
    description: "Refresh and inspect the Goal-X fleet hold without starting a turn",
    handler: async (_, ctx) => {
      if (context) await bridge.flush();
      ctx.ui.notify(describe(), "info");
    },
  });
}
