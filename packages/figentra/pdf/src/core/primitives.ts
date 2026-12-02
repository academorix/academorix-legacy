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

/**
 * A react-pdf host element is its tag name at runtime; the types describe the component it stands for.
 * The one place a name is read as a component, so the nine primitives below carry no cast of their own.
 */
const tag = <T>(name: string): T => name as unknown as T;

export const Document = tag<typeof ReactPdf.Document>("DOCUMENT");
export const G = tag<typeof ReactPdf.G>("G");
export const Image = tag<typeof ReactPdf.Image>("IMAGE");
export const Page = tag<typeof ReactPdf.Page>("PAGE");
export const Path = tag<typeof ReactPdf.Path>("PATH");
export const Polygon = tag<typeof ReactPdf.Polygon>("POLYGON");
export const Svg = tag<typeof ReactPdf.Svg>("SVG");
export const Text = tag<typeof ReactPdf.Text>("TEXT");
export const View = tag<typeof ReactPdf.View>("VIEW");

/** `StyleSheet.create` is the identity function in react-pdf; kept so documents read the same. */
export const StyleSheet: Pick<typeof ReactPdf.StyleSheet, "create"> = {
  create: ((styles: unknown) => styles) as typeof ReactPdf.StyleSheet.create,
};
