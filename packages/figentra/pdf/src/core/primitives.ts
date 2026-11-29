import { createRequire } from "node:module";
import type * as ReactPdf from "@react-pdf/renderer";

/*
 * `@react-pdf/renderer` (about 50 MiB resident once loaded) is loaded the first time a PDF is
 * rendered, not when a backend that renders no PDF starts: all the services share one process in
 * a 512 MiB container (ACA-2096). The element tags are plain strings in react-pdf 4
 * (`Document` is "DOCUMENT", `View` is "VIEW" …), so documents are built from these constants
 * with no library loaded; `primitives.test.ts` fails if the library's own values ever differ.
 */
const nodeRequire = createRequire(import.meta.url);
let loaded: typeof ReactPdf | undefined;

/** The real renderer, loaded on first use. */
export const reactPdf = (): typeof ReactPdf => (loaded ??= nodeRequire("@react-pdf/renderer"));

export const Document = "DOCUMENT" as unknown as typeof ReactPdf.Document;
export const G = "G" as unknown as typeof ReactPdf.G;
export const Image = "IMAGE" as unknown as typeof ReactPdf.Image;
export const Page = "PAGE" as unknown as typeof ReactPdf.Page;
export const Path = "PATH" as unknown as typeof ReactPdf.Path;
export const Polygon = "POLYGON" as unknown as typeof ReactPdf.Polygon;
export const Svg = "SVG" as unknown as typeof ReactPdf.Svg;
export const Text = "TEXT" as unknown as typeof ReactPdf.Text;
export const View = "VIEW" as unknown as typeof ReactPdf.View;

/** `StyleSheet.create` is the identity function in react-pdf; kept so documents read the same. */
export const StyleSheet: Pick<typeof ReactPdf.StyleSheet, "create"> = {
  create: ((styles: unknown) => styles) as typeof ReactPdf.StyleSheet.create,
};
