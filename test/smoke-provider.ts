import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// Only loaded by the temporary offline RPC harness. Two different watches
// exercise real process delivery without waiting through the repeat cooldown.
export default function smoke(pi: ExtensionAPI) {
  const faux = fauxProvider({ provider: "faux", models: [{ id: "local", reasoning: false }] });
  pi.registerProvider(faux.provider);
  const launches: string[] = [];
  pi.on("before_agent_start", (event) => {
    launches.push(event.messageType === "custom" ? event.message.customType : event.messageType);
  });
  let id = "";
  pi.on("tool_result", (event) => {
    if (event.toolName === "process")
      id = (event.details as { process: { id: string } }).process.id;
  });
  const matches: number[] = [];
  pi.events.on("processes:notification", (raw) => {
    const event = raw as { kind: string; processId: string; logMatch?: { matcherIndex: number } };
    if (event.kind === "log_match" && event.processId === id && event.logMatch)
      matches.push(event.logMatch.matcherIndex);
  });
  const wait = (watch: number) => () => {
    if (!id || matches.length !== watch || matches.some((n, i) => n !== i)) {
      throw new Error(`Unexpected continuation before selected event ${watch}: ${matches}`);
    }
    return fauxAssistantMessage(fauxToolCall("glue_wait", { targets: [{ id, watch }] }));
  };
  faux.setResponses([
    fauxAssistantMessage(
      fauxToolCall("process", {
        action: "start",
        name: "synthetic monitor",
        command: `node --input-type=module -e 'import {connect} from "node:net"; import {createInterface} from "node:readline"; const socket=connect("events.sock"); createInterface({input:socket}).on("line",line=>{const msg=line+"\\n";process.stdout.write(msg,()=>socket.write(msg))});'`,
        notify: {
          logMatches: [
            { pattern: "ready-one", on: "turn" },
            { pattern: "ready-two", on: "context" },
            { pattern: "next", repeat: true, on: "context" },
          ],
        },
      }),
    ),
    wait(0),
    wait(1),
    wait(2),
  ]);
  pi.registerCommand("smoke-tools", {
    description: "Report the effective test tool set",
    handler: async (_, ctx) => {
      ctx.ui.notify(pi.getActiveTools().sort().join(","), "info");
    },
  });
  pi.registerCommand("smoke-state", {
    description: "Report test-only counters",
    handler: async (_, ctx) => {
      ctx.ui.notify(
        `fixture ${faux.state.callCount} ${pi.getActiveTools().includes("glue_wait")} ${launches.join(",")}`,
        "info",
      );
    },
  });
}
