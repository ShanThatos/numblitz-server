// What see.ts uses of app_figure.js.
import type { Color, Figure } from "./drawing.ts";

interface Box {
  width: number;
  height: number;
  depth: number;
  shapes: unknown[];
}

export function layoutFigure(figure: Figure): {
  width: number;
  height: number;
  strokes: { path: string; width: number; dash?: number; ink: "line" | "faint" | "shade"; color?: Color }[];
  labels: { box: Box; x: number; y: number; color?: Color }[];
};
export function toPath(shapes: unknown[], height: number): string;
