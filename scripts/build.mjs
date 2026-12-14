import { build } from "esbuild";

// Bundle only this workspace and the shared checks it actually imports. Pi owns its peers.
for (const name of ["pi-glue", "goal-subagents", "goal-processes"]) {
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
  });
  for (const input of Object.keys(metafile.inputs)) {
    if (!input.startsWith("shared/") && !input.startsWith(`${root}/src/`)) {
      throw new Error(`Unexpected bundle input: ${input}`);
    }
  }
}
