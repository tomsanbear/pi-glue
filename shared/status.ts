import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { affinity } from "./affinity.ts";
import type { Link as GoalLink } from "./catalog.ts";

export type Link = GoalLink | typeof affinity;

type Bus = Pick<ExtensionAPI["events"], "on" | "emit">;
const channel = (id: Link) => `pi-glue:v1:${id}:status`;
interface Query {
  sessionId: string;
  reply: (status: string) => void;
}

export function status(bus: Bus, id: Link, sessionId: string) {
  let result: string | undefined;
  bus.emit(channel(id), {
    sessionId,
    reply(value: string) {
      if (typeof value === "string") result = value.replace(/\p{Cc}/gu, " ").slice(0, 200);
    },
  } satisfies Query);
  return result;
}

// Pi's session-local bus delivers callbacks synchronously. One owner per integration,
// even if two independently packed copies are present. No global module singleton.
export function claim(bus: Bus, id: Link, sessionId: string, describe: () => string) {
  if (status(bus, id, sessionId) !== undefined) return undefined;
  return bus.on(channel(id), (raw) => {
    const query = raw as Partial<Query> | null;
    if (query?.sessionId === sessionId && typeof query.reply === "function")
      query.reply(describe());
  });
}
