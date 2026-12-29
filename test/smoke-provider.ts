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
  const start = fauxAssistantMessage(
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
  );
  faux.setResponses([start, wait(0), wait(1), wait(2)]);

  // Only the scripted provider knows the next response. The observation hook
  // reads the public boundary, tool actions and live wake metadata, not that script.
  const scenario = process.env.GLUE_PREFIX_PROBE;
  if (scenario === "already-exited") {
    // Wait for producer evidence, not a delay or a guessed process ID.
    const ended = new Promise<string>((resolve) => {
      const off = pi.events.on("processes:ended", (raw) => {
        off();
        resolve((raw as { id: string }).id);
      });
    });
    faux.setResponses([
      fauxAssistantMessage(
        fauxToolCall("process", {
          action: "start",
          name: "quick exit",
          command: "true",
          notify: { onSuccess: "context" },
        }),
      ),
      async () =>
        fauxAssistantMessage(fauxToolCall("glue_wait", { targets: [{ id: await ended }] })),
      fauxAssistantMessage("Handled terminal result."),
    ]);
    pi.registerCommand("smoke-exit", {
      description: "Run the early exit fixture",
      handler: async () => {
        setImmediate(() =>
          pi.sendMessage(
            { customType: "fixture", content: "Test terminal target", display: false },
            { triggerTurn: true },
          ),
        );
      },
    });
  } else if (scenario === "notifications") {
    // Replay public events through the actual producer and Pi, not a mock sender.
    let summaries: string[] = [];
    faux.setResponses([
      ({ messages }) => {
        summaries = messages.flatMap((m) =>
          m.role !== "user"
            ? []
            : (typeof m.content === "string"
                ? [m.content]
                : m.content.flatMap((p) => (p.type === "text" ? [p.text] : []))
              ).flatMap((text) =>
                Array.from(
                  text.matchAll(/<summary>(fixture-\w+)<\/summary>/g),
                  (match) => match[1] ?? "",
                ),
              ),
        );
        return fauxAssistantMessage("Observed notifications.");
      },
    ]);
    pi.registerCommand("smoke-notifications", {
      description: "Replay process events or inspect the model input",
      handler: async (args, ctx) => {
        if (args === "inspect") {
          ctx.ui.notify(
            JSON.stringify({ summaries, calls: faux.state.callCount, launches }),
            "info",
          );
          return;
        }
        for (const kind of args === "wake" ? ["crash"] : ["success", "log_match", "log_match"]) {
          pi.events.emit("processes:notification", {
            kind,
            processId: "fixture",
            processName: "fixture",
            command: "true",
            timestamp: Date.now(),
            attention: args === "wake" ? "turn" : "context",
            summary: `fixture-${kind}`,
            ...(kind === "log_match"
              ? {
                  logMatch: {
                    pattern: "ready",
                    mode: "literal",
                    stream: "stdout",
                    line: "ready",
                    matcherIndex: 0,
                  },
                }
              : {}),
          });
        }
      },
    });
  } else if (scenario === "peer") {
    const manage = (action: string) => fauxAssistantMessage(fauxToolCall("glue_wait", { action }));
    faux.setResponses([
      start,
      wait(0),
      manage("status"),
      wait(0),
      () =>
        fauxAssistantMessage(
          fauxToolCall("glue_wait", { action: "arm", targets: [{ id, watch: 2 }] }),
        ),
      manage("status"),
      manage("cancel"),
      manage("status"),
      wait(0),
    ]);
    pi.registerCommand("smoke-peer", {
      description: "Wake the fixture without a user message or selected event",
      handler: async () => {
        setImmediate(() =>
          pi.sendMessage(
            { customType: "peer-message", content: "Update", display: false },
            { triggerTurn: true },
          ),
        );
      },
    });
  } else if (scenario) {
    const idle = () => fauxAssistantMessage("Monitoring the next event.");
    const work = fauxAssistantMessage(
      fauxToolCall("write", { path: "independent.txt", content: "verified" }),
    );
    faux.setResponses([
      start,
      idle(),
      idle(),
      idle(),
      idle(),
      ...(scenario === "productive"
        ? [work, wait(0)]
        : scenario === "explicit"
          ? [wait(0)]
          : [idle()]),
    ]);
    let tools: string[] = [];
    pi.on("tool_execution_end", (event) => {
      tools.push(event.toolName);
    });
    pi.on("agent_before_settle", async (event, ctx) => {
      const sessionId = ctx.sessionManager.getSessionId();
      const requestId = crypto.randomUUID();
      const goal = await new Promise((resolve, reject) => {
        const off = pi.events.on(`pi-goal:rpc:v1:reply:${requestId}`, (raw) => {
          clearTimeout(timer);
          off();
          const response = raw as {
            ok: boolean;
            data: {
              sessionId: string;
              focused: boolean;
              goal: { status: { code: string }; taskTree: unknown[] };
              settings: { idleContinuationBackoff: boolean };
            };
          };
          if (!response.ok || response.data.sessionId !== sessionId)
            return reject(new Error("Invalid dashboard response"));
          const { focused, goal, settings } = response.data;
          resolve({
            focused,
            status: goal.status.code,
            tasks: goal.taskTree.length,
            backoff: settings.idleContinuationBackoff,
          });
        });
        const timer = setTimeout(() => {
          off();
          reject(new Error("No dashboard response"));
        }, 2000);
        pi.events.emit("pi-goal:rpc:v1:request", {
          v: 1,
          requestId,
          sessionId,
          method: "snapshot",
        });
      });
      let monitors: unknown;
      pi.events.emit("processes:request:list", {
        reply: (rows: { status: string; wake: unknown }[]) => {
          monitors = rows.map(({ status, wake }) => ({ status, wake }));
        },
      });
      ctx.ui.notify(
        `prefix ${JSON.stringify({ launch: launches.at(-1), tools, outcome: event.outcome, requested: event.continue, canContinue: event.context.canContinue, pending: ctx.hasPendingMessages(), goal, matches, monitors })}`,
        "info",
      );
      tools = [];
    });
  }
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
