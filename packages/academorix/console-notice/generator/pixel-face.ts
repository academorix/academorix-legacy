/**
 * The design lab's block face for the name (design repo labs/console-banner/pixel.py, 16 Nov 2026; the
 * CTO's final spec for ACA-2865 names this "pixels" mark): five rows per letter, one character cell per
 * pixel. At console size the brand's own condensed italic letters are a few cells high and stop
 * reading as letters, so the name is drawn in this face beside the sampled symbol and slash.
 */
import type { Raster } from "./svg.ts";

/** "#" is a filled cell. */
const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  A: [".##.", "#..#", "####", "#..#", "#..#"],
  C: [".###", "#...", "#...", "#...", ".###"],
  D: ["###.", "#..#", "#..#", "#..#", "###."],
  E: ["####", "#...", "###.", "#...", "####"],
  M: ["#...#", "##.##", "#.#.#", "#...#", "#...#"],
  O: [".##.", "#..#", "#..#", "#..#", ".##."],
  R: ["###.", "#..#", "###.", "#.#.", "#..#"],
  I: ["###", ".#.", ".#.", ".#.", "###"],
  X: ["#..#", "#..#", ".##.", "#..#", "#..#"],
};

export const FACE_ROWS = 5;

/**
 * Cells each row moves right, top to bottom: the name leans like the brand's italic and its slash
 * (the slash rises about one part in seven; five cells of twice the width's height make about two).
 */
const LEAN: readonly number[] = [2, 1, 1, 0, 0];

/**
 * The word as pixels: each face row is two pixel rows (a character cell is twice as high as it is
 * wide), so it lines up with the half-block lines of the sampled artwork.
 */
export function faceRaster(word: string, colour: string): Raster {
  const rows: string[] = [];
  for (let r = 0; r < FACE_ROWS; r += 1) {
    const cells = [...word].map((letter) => {
      const glyph = GLYPHS[letter];
      const row = glyph?.[r];
      if (row === undefined) throw new Error(`the face has no "${letter}"`);
      return row;
    });
    rows.push(" ".repeat(LEAN[r] ?? 0) + cells.join("."));
  }
  const width = Math.max(...rows.map((row) => row.length));
  const pixels: (string | null)[][] = [];
  for (const row of rows) {
    const line = [...row.padEnd(width, ".")].map((cell) => (cell === "#" ? colour : null));
    pixels.push(line, [...line]);
  }
  return { width, height: FACE_ROWS * 2, pixels };
}
