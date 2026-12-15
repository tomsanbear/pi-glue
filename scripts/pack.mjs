import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const dest = resolve("artifacts");
mkdirSync(dest, { recursive: true });
const lines = [];
for (const folder of ["pi-glue", "goal-subagents", "goal-processes", "cliproxy-affinity"]) {
  const root = resolve("packages", folder);
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  assert.deepEqual(manifest.pi.extensions, ["./dist/index.js"]);
  assert.equal(manifest.dependencies, undefined);
  assert.equal(manifest.optionalDependencies, undefined);
  assert.equal(manifest.scripts, undefined);
  for (const peer of Object.keys(manifest.peerDependencies)) {
    assert.ok(["@earendil-works/pi-coding-agent", "typebox"].includes(peer));
    assert.equal(manifest.peerDependenciesMeta[peer].optional, true);
  }
  const stage = join(dest, folder);
  mkdirSync(join(stage, "dist"), { recursive: true });
  copyFileSync("LICENSE", join(stage, "LICENSE"));
  const changelog = folder === "goal-subagents" ? [] : ["CHANGELOG.md"];
  for (const file of ["README.md", "package.json", "dist/index.js", ...changelog])
    copyFileSync(join(root, file), join(stage, file));
  const [archive] = JSON.parse(
    execFileSync(
      "npm",
      ["pack", "--offline", "--ignore-scripts", "--json", "--pack-destination", dest],
      { cwd: stage, encoding: "utf8" },
    ),
  );
  assert.deepEqual(archive.files.map((f) => f.path).sort(), [
    ...changelog,
    "LICENSE",
    "README.md",
    "dist/index.js",
    "package.json",
  ]);
  const hash = createHash("sha256")
    .update(readFileSync(join(dest, archive.filename)))
    .digest("hex");
  lines.push(`${hash}  ${archive.filename}`);
  console.log(archive.filename, archive.size, "bytes", archive.files.map((f) => f.path).join(", "));
}
writeFileSync(join(dest, "SHA256SUMS"), `${lines.join("\n")}\n`);
