import { createRequire } from "node:module";
import { createElement } from "react";
import type * as ReactEmail from "@react-email/components";

/*
 * `@react-email/components` (about 45 MiB resident once loaded: its own code plus a Markdown and
 * a code-highlighting engine this package never uses) is loaded the first time an email is
 * rendered, not when a backend that sends no email starts: all the services share one process in a
 * 512 MiB container (ACA-2096). Each component below is a thin stand-in with the library
 * component's own props type; it resolves the real one at render time, so the markup is identical.
 */
const nodeRequire = createRequire(import.meta.url);
let loaded: typeof ReactEmail | undefined;

/** The real library, loaded on first use. */
export const reactEmail = (): typeof ReactEmail =>
  (loaded ??= nodeRequire("@react-email/components"));

type Name =
  | "Body"
  | "Button"
  | "Column"
  | "Container"
  | "Font"
  | "Head"
  | "Heading"
  | "Hr"
  | "Html"
  | "Img"
  | "Link"
  | "Preview"
  | "Row"
  | "Section"
  | "Text";

function standIn<K extends Name>(name: K): (typeof ReactEmail)[K] {
  const component = (props: object) => createElement(reactEmail()[name] as never, props as never);
  Object.defineProperty(component, "name", { value: name });
  return component as never;
}

export const Body = standIn("Body");
export const Button = standIn("Button");
export const Column = standIn("Column");
export const Container = standIn("Container");
export const Font = standIn("Font");
export const Head = standIn("Head");
export const Heading = standIn("Heading");
export const Hr = standIn("Hr");
export const Html = standIn("Html");
export const Img = standIn("Img");
export const Link = standIn("Link");
export const Preview = standIn("Preview");
export const Row = standIn("Row");
export const Section = standIn("Section");
export const Text = standIn("Text");

/** `render` from the library: HTML, or plain text with `{ plainText: true }`. */
export const render: (typeof ReactEmail)["render"] = (element, options) =>
  reactEmail().render(element, options);
