// Turns a drawing into the picture that the student will see, so that the model can look at it too.
// The layout is the app's own: scripts/bundle-figure.js in numblitz-app writes app_figure.js.

<<<<<<< HEAD
=======
import { Buffer } from "node:buffer";
>>>>>>> origin/main
import { initWasm, Resvg } from "npm:@resvg/resvg-wasm@2.6.2";
// @ts-types="./app_figure.d.ts"
import { layoutFigure, toPath } from "./app_figure.js";
import type { Color, Figure } from "./drawing.ts";
import type { Photo } from "./model.ts";

const WASM = "https://cdn.jsdelivr.net/npm/@resvg/resvg-wasm@2.6.2/index_bg.wasm";
const WASM_HASH = "22bf6e9f9a100d972da0411a69c5ba504367fc1fa87b3b64e3f35e53926d2d70";
/** Pixels for the height of a letter. A whole drawing is about 700 wide. */
const SCALE = 32;
const MARGIN = 0.5;

/** Those of the app on a white card: components/math/FigureView.tsx and lib/theme. */
const INK = { fg: "#121014", faint: "#5E4B47", shade: "#E49D8E" };
const COLORS: Record<Color, string> = {
  red: "#C62828",
  blue: "#1D4ED8",
  green: "#15803D",
  gold: "#A16207",
  gray: "#8A7B78",
};

export const toSvg = (figure: Figure): string => {
  const { width, height, strokes, labels } = layoutFigure(figure);
  const tint = (color: Color | undefined, ink: string) => color ? COLORS[color] : ink;
  const drawn = strokes.map(({ path, width, dash, ink, color }) =>
    width
      ? `<path d="${path}" fill="none" stroke="${tint(color, ink === "faint" ? INK.faint : INK.fg)}" stroke-width="${width}" ` +
        `stroke-linejoin="round" stroke-opacity="${ink === "faint" ? 0.6 : 1}"${dash ? ` stroke-dasharray="${dash} ${dash * 0.8}"` : ""}/>`
      : `<path d="${path}" fill="${tint(color, ink === "shade" ? INK.shade : INK.fg)}" fill-rule="evenodd" ` +
        `fill-opacity="${ink === "shade" && color ? 0.35 : 1}"/>`
  );
  const written = labels.map(({ box, x, y, color }) => {
    const path = toPath(box.shapes, box.height);
    return `<g transform="translate(${x} ${y - box.height}) scale(0.001)">` +
      `<path d="${path}" stroke="#fff" stroke-width="260" stroke-linejoin="round" stroke-opacity="0.85"/>` +
      `<path d="${path}" fill="${tint(color, INK.fg)}"/></g>`;
  });
  const [w, h] = [width + 2 * MARGIN, height + 2 * MARGIN];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w * SCALE}" height="${h * SCALE}" ` +
    `viewBox="${-MARGIN} ${-MARGIN} ${w} ${h}">${[...drawn, ...written].join("")}</svg>`;
};

<<<<<<< HEAD
=======
// Supabase runs an older Deno, whose byte arrays have no toHex and toBase64.
>>>>>>> origin/main
let ready: Promise<void> | null = null;
const prepare = () =>
  ready ??= (async () => {
    const response = await fetch(WASM, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`no renderer: ${response.status}`);
    const code = await response.arrayBuffer();
<<<<<<< HEAD
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", code)).toHex();
=======
    const hash = Buffer.from(await crypto.subtle.digest("SHA-256", code)).toString("hex");
>>>>>>> origin/main
    if (hash !== WASM_HASH) throw new Error("the renderer isn't the one we tested");
    await initWasm(code);
  })().catch((error) => {
    // The next drawing tries again.
    ready = null;
    throw error;
  });

/** Gives the picture of a drawing. */
export type See = (figure: Figure) => Promise<Photo>;

export const see: See = async (figure) => {
  await prepare();
  const image = new Resvg(toSvg(figure), { background: "#fff", font: { loadSystemFonts: false } }).render();
<<<<<<< HEAD
  return { type: "image/png", data: image.asPng().toBase64() };
=======
  return { type: "image/png", data: Buffer.from(image.asPng()).toString("base64") };
>>>>>>> origin/main
};
