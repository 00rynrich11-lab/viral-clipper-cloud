// Render selected still frames of the Final composition without re-bundling each time.
// usage: node scripts/preview.mjs projects/name-tag-drowning/final.json 70,115,280
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const cliRequire = createRequire(require.resolve("@remotion/cli/package.json"));
const { bundle } = cliRequire("@remotion/bundler");
const { selectComposition, renderStill, ensureBrowser } = cliRequire("@remotion/renderer");

const propsPath = process.argv[2];
const framesArg = process.argv[3] ?? "0";
const outDir = process.argv[4] ?? "out/preview";
const inputProps = JSON.parse(fs.readFileSync(propsPath, "utf8"));
const frames = framesArg.split(",").map((s) => Number(s.trim())).filter((n) => Number.isFinite(n));
fs.mkdirSync(outDir, { recursive: true });

await ensureBrowser();
console.log("bundling...");
const serveUrl = await bundle({ entryPoint: path.resolve("src/index.ts") });
const composition = await selectComposition({
  serveUrl,
  id: "Final",
  inputProps,
  timeoutInMilliseconds: 180000,
});
console.log(`composition: ${composition.width}x${composition.height} @${composition.fps}, ${composition.durationInFrames} frames`);
let ok = 0;
for (const frame of frames) {
  const output = path.join(outDir, `f_${String(frame).padStart(4, "0")}.jpg`);
  try {
    await renderStill({
      composition,
      serveUrl,
      inputProps,
      frame,
      output,
      imageFormat: "jpeg",
      jpegQuality: 88,
      chromiumOptions: { gl: "swangle" },
      timeoutInMilliseconds: 180000,
    });
    ok++;
    console.log(`ok frame ${frame} -> ${output}`);
  } catch (e) {
    console.error(`fail frame ${frame}:`, e?.message ?? e);
  }
}
console.log(`done: ${ok}/${frames.length} stills in ${outDir}`);
if (ok === 0) process.exit(1);
