/*
 * Vite / Vitest `?raw` imports: a test reads a document from the repo (the published legal texts) as a
 * string, without Node types in this package. Tests only; nothing in the build imports a `?raw`.
 */
declare module "*.md?raw" {
  const text: string;
  export default text;
}
