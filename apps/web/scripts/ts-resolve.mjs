/**
 * Node resolve hook for tests that import the content snapshot directly: the snapshot's
 * TypeScript uses extensionless relative imports (`./docs/pages`), which Node's type stripping
 * does not resolve on its own. Tries `<spec>.ts`, `<spec>.tsx`, then `<spec>/index.ts`.
 */
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (err) {
    if (!specifier.startsWith(".") || /\.[cm]?[jt]sx?$/.test(specifier)) throw err;
    for (const suffix of [".ts", ".tsx", "/index.ts"]) {
      try {
        return await next(specifier + suffix, context);
      } catch {}
    }
    throw err;
  }
}
