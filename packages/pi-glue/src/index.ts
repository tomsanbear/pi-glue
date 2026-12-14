import { type ExtensionAPI, VERSION } from "@earendil-works/pi-coding-agent";
import {
  goal,
  inactiveReason,
  inChild,
  inventory,
  type Link,
  partners,
} from "../../../shared/catalog.ts";
import { status } from "../../../shared/status.ts";

export default function discovery(pi: ExtensionAPI) {
  pi.registerCommand("glue", {
    description: "Show local Goal-X integration requirements, conflicts and live status",
    handler: async (_, ctx) => {
      const found = inventory(pi);
      const lines = [`Pi Glue · Pi ${VERSION}`];
      for (const name of [goal, ...Object.values(partners)]) {
        lines.push(`${name}: ${found.get(name) ?? "not detected"}`);
      }
      for (const id of Object.keys(partners) as Link[]) {
        const live = status(pi.events, id, ctx.sessionManager.getSessionId());
        const reason = inactiveReason(id, found, VERSION, inChild());
        const fallback = reason
          ? `inactive: ${reason}`
          : `eligible by version; @tomsanbear/pi-glue-${id} not loaded`;
        lines.push(`${id}: ${live ?? fallback}`);
      }
      ctx.ui.notify(lines.join("\n"), "info");
    },
  });
}
