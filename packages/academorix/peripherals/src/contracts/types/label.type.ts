/**
 * Purpose: `Label`, a label print job (kit labels, badges, pickup and lost-property tags): its id, how many copies,
 *          and either a ZPL document or a raster image.
 * Boundary: a type only. A ZPL document comes from a label template (data) and is checked by `labelSchema` before it
 *           reaches a printer from a renderer: one label, no host-control or setup command.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `contracts/types/label.type.ts`, see NOTICE).
 */
import type { LabelFormat } from "../enums/label-format.enum";
import type { RasterImage } from "./raster-image.type";

/** A label to print. */
export type Label =
  | {
      /** The job's id; the printed result names it back. */
      readonly jobId: string;
      /** Copies to print, at least one. */
      readonly copies: number;
      readonly format: typeof LabelFormat.Zpl;
      /** The ZPL II document, `^XA` to `^XZ`. */
      readonly zpl: string;
    }
  | {
      readonly jobId: string;
      readonly copies: number;
      readonly format: typeof LabelFormat.Raster;
      /** The image to print. */
      readonly raster: RasterImage;
    };
