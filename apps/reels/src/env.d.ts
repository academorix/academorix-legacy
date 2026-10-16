// webpack 5's import.meta.webpackContext (Remotion bundles with webpack) — typed for the content loader only.
interface ImportMeta {
  webpackContext(
    request: string,
    options: { recursive?: boolean; regExp?: RegExp },
  ): { keys(): string[]; (id: string): unknown };
}
