import { type ExtensionAPI, VERSION } from "@earendil-works/pi-coding-agent";
import { affinity } from "../../../shared/affinity.ts";
import {
  goal,
  inactiveReason,
  inChild,
  inventory,
  type Link,
  partners,
} from "../../../shared/catalog.ts";
import { status } from "../../../shared/status.ts";
import { guide } from "./install.ts";

export default function discovery(pi: ExtensionAPI) {
  pi.registerCommand("glue", {
    description: "Check Pi integrations or use /glue install for approved local installation",
    handler: async (args, ctx) => {
      if (args.trim() === "install") return guide(pi, ctx);
      const found = inventory(pi);
      const lines = [`Pi Glue · Pi ${VERSION}`, "Use /glue install to review local packages."];
      for (const name of [goal, ...Object.values(partners)]) {
        lines.push(`${name}: ${found.get(name) ?? "not detected"}`);
      }
      for (const id of Object.keys(partners) as Link[]) {
        const live = status(pi.events, id, ctx.sessionManager.getSessionId());
        const reason = inactiveReason(id, found, VERSION, inChild());
        const fallback = reason
          ? `inactive: ${reason}`
          : `eligible by version; @pi-glue/${id} not loaded`;
        lines.push(`${id}: ${live ?? fallback}`);
      }
      const routing = status(pi.events, affinity, ctx.sessionManager.getSessionId());
      lines.push(
        `${affinity}: ${routing ?? "not loaded; set cliproxyAffinity.endpoints in user settings before /glue install (Pi 1.10.0 or 1.12.0, optional Subagents 0.90.0 or 0.91.0)"}`,
      );
      ctx.ui.notify(lines.join("\n"), "info");
    },
  });
}
