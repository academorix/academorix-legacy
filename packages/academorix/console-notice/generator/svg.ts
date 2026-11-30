/**
 * A small, exact reader for the brand package's logo files: `<g fill>`, `<polygon points fill>` and
 * `<path d fill transform="translate(x y)">` with the commands M L H V Q C Z (absolute and relative).
 * It turns them into filled rings and samples them on a grid, so the console mark is the brand's own
 * artwork, never retyped. Anything else in a logo file is an error: the generator stops rather than
 * draw something the artwork does not say.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** One filled shape: its colour as the file writes it and its closed rings (filled by the nonzero rule). */
export interface Shape {
  readonly fill: string;
  readonly rings: readonly (readonly Point[])[];
}

/** Line segments per curve when a quadratic or cubic curve is flattened. */
const CURVE_STEPS = 12;

const attributes = (source: string): ReadonlyMap<string, string> => {
  const out = new Map<string, string>();
  for (const match of source.matchAll(/([\w:-]+)="([^"]*)"/g)) {
    const [, name, value] = match;
    if (name !== undefined && value !== undefined) out.set(name, value);
  }
  return out;
};

const translation = (transform: string | undefined): Point => {
  if (transform === undefined) return { x: 0, y: 0 };
  const match = /^\s*translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*\)\s*$/.exec(transform);
  if (!match || match[1] === undefined || match[2] === undefined)
    throw new Error(`unsupported transform "${transform}" (translate only)`);
  return { x: Number(match[1]), y: Number(match[2]) };
};

const numbers = (source: string): number[] =>
  [...source.matchAll(/-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g)].map((m) => Number(m[0]));

/** The rings of a `points` list (a polygon is one closed ring). */
export function polygonRing(points: string, offset: Point = { x: 0, y: 0 }): Point[] {
  const values = numbers(points);
  if (values.length < 6 || values.length % 2 !== 0) throw new Error(`bad polygon "${points}"`);
  const ring: Point[] = [];
  for (let i = 0; i + 1 < values.length; i += 2)
    ring.push({ x: (values[i] ?? 0) + offset.x, y: (values[i + 1] ?? 0) + offset.y });
  return ring;
}

/** The closed rings of a path's `d` (curves flattened into short lines). */
export function pathRings(d: string, offset: Point = { x: 0, y: 0 }): Point[][] {
  const tokens = [...d.matchAll(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g)].map(
    (m) => m[0],
  );
  const rings: Point[][] = [];
  let ring: Point[] = [];
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let i = 0;
  let command = "";
  const take = (): number => {
    const token = tokens[i];
    if (token === undefined || /[A-Za-z]/.test(token))
      throw new Error(`path "${d.slice(0, 40)}…": command ${command} is missing a number`);
    i += 1;
    return Number(token);
  };
  const hasNumber = (): boolean => {
    const token = tokens[i];
    return token !== undefined && !/[A-Za-z]/.test(token);
  };
  const lineTo = (x: number, y: number) => {
    cx = x;
    cy = y;
    ring.push({ x: x + offset.x, y: y + offset.y });
  };
  const close = () => {
    if (ring.length >= 3) rings.push(ring);
    ring = [];
    cx = sx;
    cy = sy;
  };
  while (i < tokens.length) {
    const token = tokens[i];
    if (token !== undefined && /[A-Za-z]/.test(token)) {
      command = token;
      i += 1;
    } else if (command === "") {
      throw new Error(`path "${d.slice(0, 40)}…" starts without a command`);
    }
    const relative = command === command.toLowerCase();
    const bx = relative ? cx : 0;
    const by = relative ? cy : 0;
    switch (command.toUpperCase()) {
      case "M": {
        if (ring.length >= 3) rings.push(ring);
        ring = [];
        const x = bx + take();
        const y = by + take();
        sx = x;
        sy = y;
        lineTo(x, y);
        // Further pairs after a move are lines (SVG 1.1 §8.3.2).
        command = relative ? "l" : "L";
        break;
      }
      case "L":
        lineTo(bx + take(), by + take());
        break;
      case "H":
        lineTo(bx + take(), cy);
        break;
      case "V":
        lineTo(cx, by + take());
        break;
      case "Q": {
        const x0 = cx;
        const y0 = cy;
        const qx = bx + take();
        const qy = by + take();
        const x = bx + take();
        const y = by + take();
        for (let step = 1; step <= CURVE_STEPS; step += 1) {
          const t = step / CURVE_STEPS;
          const u = 1 - t;
          lineTo(u * u * x0 + 2 * u * t * qx + t * t * x, u * u * y0 + 2 * u * t * qy + t * t * y);
        }
        break;
      }
      case "C": {
        const x0 = cx;
        const y0 = cy;
        const ax = bx + take();
        const ay = by + take();
        const bx2 = bx + take();
        const by2 = by + take();
        const x = bx + take();
        const y = by + take();
        for (let step = 1; step <= CURVE_STEPS; step += 1) {
          const t = step / CURVE_STEPS;
          const u = 1 - t;
          lineTo(
            u * u * u * x0 + 3 * u * u * t * ax + 3 * u * t * t * bx2 + t * t * t * x,
            u * u * u * y0 + 3 * u * u * t * ay + 3 * u * t * t * by2 + t * t * t * y,
          );
        }
        break;
      }
      case "Z":
        close();
        // Z takes no numbers; a number after it starts an implicit line from the ring's start.
        if (hasNumber()) command = relative ? "l" : "L";
        break;
      default:
        throw new Error(`unsupported path command "${command}"`);
    }
  }
  if (ring.length >= 3) rings.push(ring);
  return rings;
}

/** The nearest enclosing `<g>` fill. */
const inherited = (fills: readonly (string | undefined)[]): string | undefined => {
  for (let k = fills.length - 1; k >= 0; k -= 1) if (fills[k] !== undefined) return fills[k];
  return undefined;
};

/** Every filled shape of a logo file, in paint order (later shapes paint over earlier ones). */
export function readShapes(svg: string): Shape[] {
  const shapes: Shape[] = [];
  const fills: (string | undefined)[] = [];
  for (const match of svg.matchAll(/<(\/?)(g|path|polygon)\b([^>]*?)(\/?)>/g)) {
    const [, closing, tag, rest = "", selfClosing] = match;
    if (tag === "g") {
      if (closing) fills.pop();
      else if (!selfClosing) fills.push(attributes(rest).get("fill"));
      continue;
    }
    if (closing) continue;
    const attrs = attributes(rest);
    const fill = attrs.get("fill") ?? inherited(fills);
    if (fill === undefined || fill === "none") throw new Error(`a <${tag}> without a fill`);
    const offset = translation(attrs.get("transform"));
    if (tag === "polygon") {
      shapes.push({ fill, rings: [polygonRing(attrs.get("points") ?? "", offset)] });
    } else {
      const d = attrs.get("d");
      if (d === undefined) throw new Error("a <path> without d");
      shapes.push({ fill, rings: pathRings(d, offset) });
    }
  }
  if (shapes.length === 0) throw new Error("no filled shapes in the logo file");
  return shapes;
}

/** The fill a file gives its shapes when it has exactly one (the graphite symbol, say). */
export function onlyFill(svg: string): string {
  const fills = new Set(readShapes(svg).map((s) => s.fill));
  const [fill] = fills;
  if (fills.size !== 1 || fill === undefined)
    throw new Error(`expected one fill, found ${fills.size}`);
  return fill;
}

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const boxOf = (rings: readonly (readonly Point[])[]): Box => {
  const box: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const ring of rings)
    for (const p of ring) {
      box.minX = Math.min(box.minX, p.x);
      box.minY = Math.min(box.minY, p.y);
      box.maxX = Math.max(box.maxX, p.x);
      box.maxY = Math.max(box.maxY, p.y);
    }
  return box;
};

/** The nonzero winding number of a point against a shape's rings (SVG's default fill rule). */
export function winding(rings: readonly (readonly Point[])[], x: number, y: number): number {
  let wn = 0;
  for (const ring of rings) {
    for (let k = 0; k < ring.length; k += 1) {
      const a = ring[k];
      const b = ring[(k + 1) % ring.length];
      if (a === undefined || b === undefined) continue;
      const side = (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y);
      if (a.y <= y) {
        if (b.y > y && side > 0) wn += 1;
      } else if (b.y <= y && side < 0) {
        wn -= 1;
      }
    }
  }
  return wn;
}

/** A raster of the artwork: one fill (or null for empty) per pixel, rows top to bottom. */
export interface Raster {
  readonly width: number;
  readonly height: number;
  readonly pixels: readonly (readonly (string | null)[])[];
}

export interface RasterOptions {
  /** Pixel rows across the artwork's drawn height (made even). */
  readonly rows: number;
  /** Samples per pixel side (the coverage estimate). */
  readonly samples: number;
  /** The share of a pixel that must be covered to draw it. */
  readonly threshold: number;
}

/**
 * Samples the shapes on a grid `rows` high over their drawn extent (the file's padding is not drawn),
 * in square pixels, so the width keeps the artwork's proportions. Two pixel rows make one line of
 * half-block characters.
 */
export function rasterize(shapes: readonly Shape[], options: RasterOptions): Raster {
  const { samples, threshold } = options;
  const height = options.rows % 2 === 0 ? options.rows : options.rows + 1;
  const all = boxOf(shapes.flatMap((s) => s.rings));
  const scale = height / (all.maxY - all.minY);
  const width = Math.ceil((all.maxX - all.minX) * scale);
  const boxes = shapes.map((s) => boxOf(s.rings));
  const pixels: (string | null)[][] = [];
  for (let row = 0; row < height; row += 1) {
    const line: (string | null)[] = [];
    for (let col = 0; col < width; col += 1) {
      const counts = new Map<string, number>();
      let covered = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const x = all.minX + (col + (sx + 0.5) / samples) / scale;
          const y = all.minY + (row + (sy + 0.5) / samples) / scale;
          // The topmost shape under the sample paints it.
          for (let s = shapes.length - 1; s >= 0; s -= 1) {
            const shape = shapes[s];
            const box = boxes[s];
            if (shape === undefined || box === undefined) continue;
            if (x < box.minX || x > box.maxX || y < box.minY || y > box.maxY) continue;
            if (winding(shape.rings, x, y) !== 0) {
              counts.set(shape.fill, (counts.get(shape.fill) ?? 0) + 1);
              covered += 1;
              break;
            }
          }
        }
      }
      let best: string | null = null;
      let bestCount = 0;
      for (const [fill, count] of counts)
        if (count > bestCount) {
          best = fill;
          bestCount = count;
        }
      line.push(covered / (samples * samples) >= threshold ? best : null);
    }
    pixels.push(line);
  }
  return { width, height, pixels };
}

/** Rasters side by side, top-aligned, with `gap` blank pixel columns between them. */
export function besideEachOther(rasters: readonly Raster[], gap: number): Raster {
  const height = Math.max(...rasters.map((r) => r.height));
  const pixels: (string | null)[][] = [];
  for (let row = 0; row < height; row += 1) {
    const line: (string | null)[] = [];
    rasters.forEach((raster, index) => {
      if (index > 0) for (let k = 0; k < gap; k += 1) line.push(null);
      for (let col = 0; col < raster.width; col += 1) line.push(raster.pixels[row]?.[col] ?? null);
    });
    pixels.push(line);
  }
  return { width: pixels[0]?.length ?? 0, height, pixels };
}

/** One run of characters that share a colour (`null`: blank cells only). */
export type Run = readonly [text: string, colour: string | null];

/**
 * Two pixel rows per line of text: █ both, ▀ the upper, ▄ the lower. A cell whose two pixels differ
 * in colour takes the upper one. Runs of one colour are merged; blank cells join any run.
 */
export function halfBlocks(raster: Raster): Run[][] {
  const lines: Run[][] = [];
  for (let row = 0; row < raster.height; row += 2) {
    const upper = raster.pixels[row] ?? [];
    const lower = raster.pixels[row + 1] ?? [];
    const runs: [string, string | null][] = [];
    for (let col = 0; col < raster.width; col += 1) {
      const t = upper[col] ?? null;
      const b = lower[col] ?? null;
      const char = t && b ? "█" : t ? "▀" : b ? "▄" : " ";
      const colour = t ?? b;
      const last = runs.at(-1);
      if (last && (colour === null || last[1] === null || last[1] === colour)) {
        last[0] += char;
        if (last[1] === null) last[1] = colour;
      } else {
        runs.push([char, colour]);
      }
    }
    lines.push(runs);
  }
  return lines;
}
