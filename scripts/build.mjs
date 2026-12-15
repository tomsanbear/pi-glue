import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

// Pin reviewed local release bytes without embedding the bridges' executable code.
const catalog = {};

// Bundle only this workspace and the shared checks it actually imports. Pi owns its peers.
for (const name of ["goal-subagents", "goal-processes", "cliproxy-affinity", "pi-glue"]) {
  const root = `packages/${name}`;
  const { metafile } = await build({
    entryPoints: [`${root}/src/index.ts`],
    outfile: `${root}/dist/index.js`,
    format: "esm",
    platform: "node",
    target: "node22.19",
    bundle: true,
    external: ["@earendil-works/pi-coding-agent", "typebox"],
    metafile: true,
    define: name === "pi-glue" ? { GLUE_RELEASES: JSON.stringify(catalog) } : {},
  });
  for (const input of Object.keys(metafile.inputs)) {
    if (name === "pi-glue" && input === "<define:GLUE_RELEASES>") continue;
    if (!input.startsWith("shared/") && !input.startsWith(`${root}/src/`)) {
      throw new Error(`Unexpected bundle input: ${input}`);
    }
  }
  if (name !== "pi-glue") {
    const manifest = JSON.parse(readFileSync(`${root}/package.json`, "utf8"));
    const hashes = {};
    for (const file of ["package.json", "dist/index.js", "README.md", "LICENSE"]) {
      hashes[file] = createHash("sha256")
        .update(readFileSync(file === "LICENSE" ? file : `${root}/${file}`))
        .digest("hex");
    }
    catalog[name] = { name: manifest.name, version: manifest.version, hashes };
  }
}
