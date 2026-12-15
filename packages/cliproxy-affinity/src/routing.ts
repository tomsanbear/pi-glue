import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { BeforeProviderHeadersEvent, ExtensionContext } from "@earendil-works/pi-coding-agent";

export function validId(value: unknown): value is string {
  return (
    typeof value === "string" && /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,126}[A-Za-z0-9])?$/.test(value)
  );
}

// Worker filenames need not contain a UUID. Read just the bounded session header once.
export function readParent(path: string | undefined) {
  if (typeof path !== "string" || !isAbsolute(path) || !path.endsWith(".jsonl")) return;
  try {
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      if (!fstatSync(fd).isFile()) return;
      const buffer = Buffer.alloc(16384);
      const bytes = readSync(fd, buffer, 0, buffer.length, 0);
      const line = buffer.toString("utf8", 0, bytes).split("\n", 1)[0];
      const header: unknown = JSON.parse(line);
      if (
        header &&
        typeof header === "object" &&
        "type" in header &&
        header.type === "session" &&
        "id" in header &&
        validId(header.id)
      )
        return header.id;
    } finally {
      closeSync(fd);
    }
  } catch {
    // A child may outlive its parent file. Keep the child's independent binding.
  }
}

type Target = Pick<NonNullable<ExtensionContext["model"]>, "provider" | "api" | "baseUrl">;
export function matches(model: Target | undefined, endpoints: ReadonlySet<string>) {
  return (
    model?.api === "openai-responses" &&
    (model.provider === "openai-codex" || model.provider === "xai") &&
    endpoints.has(model.baseUrl)
  );
}

export function route(
  headers: BeforeProviderHeadersEvent["headers"],
  session: string,
  parent: string | undefined,
) {
  // A caller's explicit routing or suppression takes precedence, including mixed-case names.
  for (const key of Object.keys(headers)) {
    const name = key.toLowerCase();
    if (name === "x-codex-parent-thread-id" || name === "thread-id" || name === "thread_id") return;
    if ((name === "session-id" || name === "session_id") && headers[key] !== session) return;
  }
  if (!Object.keys(headers).some((key) => key.toLowerCase() === "session-id"))
    headers["session-id"] = session;
  if (parent && parent !== session) headers["x-codex-parent-thread-id"] = parent;
}
