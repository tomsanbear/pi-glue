import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const local = "http://127.0.0.1:8317/v1";
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const save = (file, value) => writeFileSync(file, JSON.stringify(value));

// Run in a separate test process. Intercept Pi's actual Responses requests, including the
// summary paths that don't use the normal prompt cache. No sockets or delegated tasks.
test("packed affinity: native Pi sessions, child loading, summaries and isolation", async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "glue-routing-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, "agent");
  mkdirSync(home);
  process.env.HOME = root;
  process.env.PI_CODING_AGENT_DIR = home;
  process.env.PI_OFFLINE = "1";
  process.env.PI_TELEMETRY = "0";
  const { name, version } = read("packages/cliproxy-affinity/package.json");
  const archive = `artifacts/${name.replace("@", "").replace("/", "-")}-${version}.tgz`;
  execFileSync("tar", ["-xzf", archive, "-C", root]);
  const pkg = join(root, "package");
  const entry = join(pkg, "dist/index.js");
  const duplicate = join(root, "copy");
  cpSync(pkg, duplicate, { recursive: true });
  const pi = await import("@earendil-works/pi-coding-agent");
  const settings = {
    packages: [pkg],
    cliproxyAffinity: { endpoints: [local] },
    retry: { enabled: false },
    compaction: { enabled: false, keepRecentTokens: 0 },
    cacheWarming: "off",
  };
  const path = join(home, "settings.json");
  const requests = [];
  const errors = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const headers = new Headers(init.headers);
    requests.push({
      url: String(url),
      session: headers.get("session-id"),
      parent: headers.get("x-codex-parent-thread-id"),
      key: JSON.parse(init.body).prompt_cache_key,
    });
    const item = {
      type: "message",
      id: `msg_${randomUUID()}`,
      role: "assistant",
      content: [{ type: "output_text", text: "fixture" }],
    };
    const events = [
      { type: "response.output_item.done", output_index: 0, item },
      {
        type: "response.completed",
        response: {
          status: "completed",
          output: [item],
          usage: { input_tokens: 100, output_tokens: 2, total_tokens: 102 },
        },
      },
    ];
    return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""), {
      headers: { "content-type": "text/event-stream" },
    });
  });
  const parent = pi.SessionManager.create(root, home, { id: "test.parent" });
  const file = parent.getSessionFile();
  const parentId = parent.getSessionId();
  function child(parentSession = file) {
    return pi.SessionManager.inMemory(root, { parentSession });
  }
  async function check(
    sm,
    {
      config = settings,
      baseUrl = local,
      provider = "openai-codex",
      mode,
      active = true,
      linked = false,
      duplicateCopy = false,
      summaries = false,
    } = {},
  ) {
    save(path, config);
    save(join(home, "models.json"), {
      providers: {
        [provider]: {
          baseUrl,
          apiKey: "fixture",
          api: "openai-responses",
          models: [{ id: "fixture", contextWindow: 100000 }],
        },
      },
    });
    const runtime = await pi.ModelRuntime.create();
    const model = runtime.getModel(provider, "fixture");
    const manager = pi.SettingsManager.create(root, home);
    const extra = [];
    if (mode) {
      // Exercise the pinned Subagents discovery and extension plan as test fixtures only.
      const { discoverAgents } = await import("../node_modules/pi-subagents/src/agents/agents.js");
      const { resolvePiLaunchToolPlan } = await import(
        "../node_modules/pi-subagents/src/runs/shared/child-tool-plan.js"
      );
      const worker = discoverAgents(root, "both", provider).agents.find(
        (agent) => agent.name === "worker",
      );
      assert.deepEqual(worker.subagentOnlyExtensions, [entry]);
      const plan = resolvePiLaunchToolPlan({
        agentName: worker.name,
        subagentOnlyExtensions: worker.subagentOnlyExtensions,
        ...(mode === "restricted"
          ? { capabilityCeiling: { denyExtensions: true, sources: ["test"] } }
          : {}),
      });
      assert.equal(plan.extensionArgs.includes(entry), mode !== "restricted");
      extra.push(...plan.extensionArgs.filter((value) => value === entry));
    }
    if (duplicateCopy) extra.push(join(duplicate, "dist/index.js"));
    const loader = new pi.DefaultResourceLoader({
      cwd: root,
      agentDir: home,
      settingsManager: manager,
      noExtensions: mode === "foreground" || mode === "restricted",
      additionalExtensionPaths: extra,
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
    });
    await loader.reload();
    const loaded = loader.getExtensions();
    assert.deepEqual(loaded.errors, []);
    if (mode === "foreground")
      assert.deepEqual(
        loaded.extensions.map((e) => e.resolvedPath),
        [entry],
      );
    const { session } = await pi.createAgentSession({
      cwd: root,
      agentDir: home,
      modelRuntime: runtime,
      model,
      settingsManager: manager,
      sessionManager: sm,
      resourceLoader: loader,
      tools: [],
    });
    const id = sm.getSessionId();
    const verify = async (action, summary, count = 1) => {
      const start = requests.length;
      await action();
      assert.deepEqual(errors, []);
      const expected = {
        url: `${baseUrl}/responses`,
        session: active || !summary ? id : null,
        parent: linked ? parentId : null,
        key: summary ? undefined : id,
      };
      assert.deepEqual(requests.slice(start), Array(count).fill(expected));
    };
    try {
      await session.bindExtensions({ onError: (error) => errors.push(error) });
      if (duplicateCopy) {
        assert.equal(loaded.extensions.length, 2);
        assert.equal(
          loaded.extensions.filter((e) => e.handlers.get("before_provider_headers")?.length).length,
          1,
        );
      }
      if (linked) assert.notEqual(id, parentId);
      await verify(() => session.prompt("synthetic first turn"), false);
      assert.equal(session.getLastAssistantText(), "fixture");
      if (summaries) {
        const first = sm.getLeafId();
        await verify(() => session.prompt("synthetic second turn"), false);
        await verify(() => session.navigateTree(first, { summarize: true }), true);
        await verify(() => session.prompt("synthetic new branch"), false);
        // With no retained tail Pi summarizes both the history and the split turn prefix.
        await verify(() => session.compact(), true, 2);
      }
    } finally {
      session.dispose();
    }
  }
  await check(parent, { summaries: true });
  const resumed = pi.SessionManager.open(file);
  assert.equal(resumed.getSessionId(), parentId);
  await check(resumed, {});
  await check(pi.SessionManager.forkFrom(file, root, home), { linked: true });
  // The parent package is invisible to a foreground loader but still owns its child default.
  const plugin = join(root, "agent-plugin");
  mkdirSync(plugin);
  const manifest = join(plugin, "package.json");
  const installPlugin = (version) =>
    save(manifest, {
      name: "pi-subagents",
      version,
      pi: { extensions: ["index.js"] },
    });
  installPlugin("0.90.0");
  writeFileSync(
    join(plugin, "index.js"),
    'export default pi => pi.registerCommand("fixture", { handler() {} });',
  );
  const withPlugin = {
    ...settings,
    packages: [pkg, plugin],
    subagents: { defaultSubagentOnlyExtensions: [entry] },
  };
  await check(child(), { config: withPlugin, mode: "foreground", linked: true, summaries: true });
  await check(child(), {
    config: withPlugin,
    mode: "background",
    provider: "xai",
    linked: true,
    summaries: true,
  });
  await check(child(), { linked: true, duplicateCopy: true });
  await check(child(join(root, "gone.jsonl")), { summaries: true });
  await check(child(), { config: withPlugin, mode: "restricted", active: false, summaries: true });
  await check(child(), { config: { ...settings, packages: [] }, active: false, summaries: true });
  await check(child(), {
    config: { ...settings, cliproxyAffinity: { endpoints: [local], enabled: false } },
    active: false,
    summaries: true,
  });
  await check(child(), {
    provider: "xai",
    baseUrl: "https://api.x.ai/v1",
    active: false,
    summaries: true,
  });
  await check(child(), { baseUrl: `${local}/other`, active: false, summaries: true });
  await check(child(), { provider: "unrelated", active: false, summaries: true });
  installPlugin("0.91.0");
  await check(child(), { config: withPlugin, mode: "foreground", linked: true, summaries: true });
  installPlugin("0.92.0");
  await check(pi.SessionManager.inMemory(root), {
    config: withPlugin,
    active: false,
    summaries: true,
  });
  await check(child(), { config: withPlugin, mode: "foreground", active: false, summaries: true });
  await check(child(), {
    config: { ...withPlugin, packages: [pkg] },
    mode: "foreground",
    active: false,
    summaries: true,
  });
});
