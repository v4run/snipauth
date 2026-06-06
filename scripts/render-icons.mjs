// Render the SVG icon sources (from the Claude Design handoff) into raster
// assets:
//   - src-tauri/icons/_app-icon-1024.png  (master for `tauri icon`)
//   - src-tauri/icons/tray-template.png   (macOS menu-bar template, black+alpha)
//
// Usage:  node scripts/render-icons.mjs
// Then:   npm run tauri icon src-tauri/icons/_app-icon-1024.png
import { Resvg } from "@resvg/resvg-js";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const icons = join(root, "src-tauri", "icons");

function render(svgFile, size, outFile) {
  const svg = readFileSync(join(icons, svgFile));
  const png = new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();
  writeFileSync(join(icons, outFile), png);
  console.log(`rendered ${svgFile} @${size}px -> ${outFile} (${png.length} bytes)`);
}

// App icon master (tauri icon downsamples 1024 -> the full set).
render("app-icon.svg", 1024, "_app-icon-1024.png");
// Menu-bar template: black glyph on transparent; macOS recolors per appearance.
render("tray-template.svg", 44, "tray-template.png");
