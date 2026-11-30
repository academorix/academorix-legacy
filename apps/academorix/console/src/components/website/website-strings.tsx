import { I18nOverrides } from "@academorix/i18n/react";
import en from "virtual:catalog-part/website/en";
import { Component, use, useMemo, type ReactNode } from "react";

import { ErrorState } from "@/components/platform";
import { useI18n } from "@/components/i18n/i18n";

/*
 * The Website editor's strings (`console.website.*`) are not in the catalogue the first page
 * loads: the console build moves them into a part per language (`CATALOG_PARTS`,
 * src/build/catalog-parts.plugin.ts; bundle budget, row 3.8). English travels with the editor's chunk; Arabic
 * and Russian load when the editor opens in that language, or when the language changes while it
 * is open. Until the part is in, the editor is held behind the route's Suspense (its skeleton), so
 * it never renders a raw key; a part that fails to load shows an error with Retry instead. English
 * fills any key a language lacks, as the main catalogue does.
 */

type Catalog = Record<string, string>;

const LOADERS: Record<string, () => Promise<{ default: Catalog }>> = {
  ar: () => import("virtual:catalog-part/website/ar"),
  ru: () => import("virtual:catalog-part/website/ru"),
};

const NONE: Promise<Catalog> = Promise.resolve({});

/** The part didn't load; `cause` is what the import threw. */
class PartLoadError extends Error {}

const loading = new Map<string, Promise<Catalog>>();

/** One request per language at a time; a failed one is forgotten, so Retry asks again. */
function part(catalog: string): Promise<Catalog> {
  const load = LOADERS[catalog];
  if (!load) return NONE;
  let p = loading.get(catalog);
  if (!p) {
    p = load().then(
      (m) => m.default,
      (cause: unknown) =>
        Promise.reject(new PartLoadError("website strings did not load", { cause })),
    );
    p.catch(() => loading.delete(catalog));
    loading.set(catalog, p);
  }
  return p;
}

export function WebsiteStrings({ children }: { children: ReactNode }) {
  return (
    <PartBoundary>
      <WithPart>{children}</WithPart>
    </PartBoundary>
  );
}

function WithPart({ children }: { children: ReactNode }) {
  const code = useI18n().definition.catalog;
  // English is already here; any other language suspends until its part has loaded.
  const own = code === "en" ? null : use(part(code));
  const overrides = useMemo(() => (own ? { ...en, ...own } : en), [own]);
  return <I18nOverrides overrides={overrides}>{children}</I18nOverrides>;
}

/**
 * A part that failed to load (offline, a deploy removed the chunk): an error with Retry. Any other
 * error goes on to the route's own error element.
 */
class PartBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    if (!(error instanceof PartLoadError)) throw error;
    return <ErrorState error={error.cause} onRetry={() => this.setState({ error: null })} />;
  }
}
