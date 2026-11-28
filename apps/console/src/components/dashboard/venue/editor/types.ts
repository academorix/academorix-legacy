import type { Segment } from "@academorix/venue";

/*
 * Shared shapes of the venue editor (Venue in 3D, step 2). Places only: nothing here holds a person.
 */

export type EditorTool = "select" | "building" | "gate" | "path";
export type EditorMode = "plan" | "3d" | "side";

/** What is chosen on the plan: a space, a building, a gate or a path. */
export type Selection = { type: "space" | "building" | "gate" | "path"; id: string } | null;

/**
 * The tracing underlay: a picture or a CAD drawing under the plan. Kept in this browser only (memory, and a copy
 * in the browser's own database so a reload finds it again); never uploaded, never part of the venue. Only "Draw it from
 * the picture" (E6) sends a copy, redrawn without its metadata, for that one draft; the server keeps nothing.
 */
export interface Underlay {
  kind: "image" | "dxf";
  name: string;
  /** An object URL of the picture (images). */
  src: string | null;
  /** The picture's file, kept so the browser's copy can be written and restored (images). */
  blob?: Blob | null;
  /** Pixel size of the picture (images). */
  pixels: [number, number] | null;
  /** The drawing's lines in its own units from its top-left corner (DXF). */
  segments: Segment[] | null;
  /** Size of the drawing in its units (DXF). */
  units: [number, number] | null;
  /** Where its top-left corner sits on the plan, metres. */
  at: [number, number];
  /** Metres per pixel (images) or per drawing unit (DXF). */
  scale: number;
  opacity: number;
  visible: boolean;
  /** The scale is known (a DXF that names its unit, or two marked points and a typed length). */
  calibrated: boolean;
}

/** The two points marked on the underlay to set its scale, as plan points in metres. */
export type CalibrationPoints = { a: [number, number] | null; b: [number, number] | null };
