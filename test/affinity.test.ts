import assert from "node:assert/strict";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { matches, readParent, route, validId } from "../packages/cliproxy-affinity/src/routing.ts";
import { affinityConfig } from "../shared/affinity.ts";

const endpoint = "http://127.0.0.1:8317/v1";
const settings = { cliproxyAffinity: { endpoints: [endpoint, "https://[::1]:8888/gateway/v1"] } };
const host = "1.10.0";

test("only explicitly allowed local Responses models match", () => {
  const { endpoints } = affinityConfig(settings, new Map(), host);
  assert.ok(endpoints);
  const model = { api: "openai-responses", provider: "openai-codex", baseUrl: endpoint };
  assert.ok(matches(model, endpoints));
  assert.ok(
    matches({ ...model, provider: "xai", baseUrl: "https://[::1]:8888/gateway/v1" }, endpoints),
  );
  for (const baseUrl of [
    "https://api.x.ai/v1",
    "https://api.openai.com/v1",
    `${endpoint}a`,
    `${endpoint}/`,
    "http://127.0.0.1:8318/v1",
  ])
    assert.ok(!matches({ ...model, baseUrl }, endpoints));
  assert.ok(!matches({ ...model, provider: "other" }, endpoints));
  assert.ok(!matches({ ...model, api: "openai-completions" }, endpoints));
  assert.ok(!matches(undefined, endpoints));
});

test("opt in at user level; malformed and unsupported combinations fail closed", () => {
  for (const bad of [
    null,
    {},
    { enabled: false, endpoints: [endpoint] },
    { endpoints: [] },
    { endpoints: endpoint },
  ])
    assert.ok(affinityConfig({ cliproxyAffinity: bad }, new Map(), host).reason);
  for (const bad of [
    false,
    "*",
    "https://api.openai.com/v1",
    "http://localhost.example/v1",
    "http://user@localhost/v1",
    `${endpoint}?q`,
    `${endpoint}#frag`,
    `${endpoint}/../v1`,
    "http://127.1/v1",
  ])
    assert.ok(
      affinityConfig({ cliproxyAffinity: { endpoints: [endpoint, bad] } }, new Map(), host).reason,
    );
  assert.ok(affinityConfig(settings, new Map(), "1.12.0").endpoints);
  for (const version of ["1.10.0-beta", "1.9.9", "1.11.0", "1.12.1", "1.12.0-beta"])
    assert.match(affinityConfig(settings, new Map(), version).reason ?? "", /unsupported Pi/);
  for (const version of ["unknown", "ambiguous", "0.89.0", "0.91.1", "0.92.0"])
    assert.match(
      affinityConfig(settings, new Map([["pi-subagents", version]]), host).reason ?? "",
      /unsupported Subagents/,
    );
  for (const version of ["0.90.0", "0.91.0"])
    assert.ok(affinityConfig(settings, new Map([["pi-subagents", version]]), host).endpoints);
});

test("parent is a bounded JSONL header, never a filename or a second message", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "affinity-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "nested.jsonl");
  const link = join(dir, "link.jsonl");
  const header = JSON.stringify({ type: "session", id: "parent-123" });
  assert.equal(readParent(file), undefined);
  assert.equal(readParent(undefined), undefined);
  writeFileSync(file, `${header}\nnot JSON`);
  assert.equal(readParent(file), "parent-123");
  symlinkSync(file, link);
  assert.equal(readParent(link), undefined);
  for (const line of [
    "{",
    " ".repeat(17000) + header,
    '{"type":"message","id":"other"}',
    '{"type":"session","id":"bad\\nheader"}',
  ]) {
    writeFileSync(file, `${line}\n${header}`);
    assert.equal(readParent(file), undefined);
  }
  for (const id of [null, "", "a\r\nb", "a".repeat(129)]) assert.ok(!validId(id));
});

test("leave existing routing decisions and explicit header deletions alone", () => {
  for (const [name, value] of [
    ["Session-Id", "other"],
    ["session_id", null],
    ["X-Codex-Parent-Thread-Id", "other"],
    ["Thread-Id", "thread"],
  ] as const) {
    const headers = { [name]: value };
    route(headers, "child", "parent");
    assert.deepEqual(headers, { [name]: value });
  }
  const headers = { existing: "keep" };
  route(headers, "child", "child");
  assert.deepEqual(headers, { existing: "keep", "session-id": "child" });
  route(headers, "child", "parent");
  assert.deepEqual(headers, {
    existing: "keep",
    "session-id": "child",
    "x-codex-parent-thread-id": "parent",
  });
});
