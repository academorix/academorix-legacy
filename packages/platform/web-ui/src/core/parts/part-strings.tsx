import { I18nOverrides } from "@academorix/i18n/react";
import { Component, use, useMemo, type ReactNode } from "react";

import { useI18n } from "../i18n";
import { ErrorState } from "../states";

/*
 * The loader for a catalogue part (locales/<lang>/<part>.json, packages/figentra/i18n/scripts/catalogue-parts.mjs),
 * shared by every app that has one (ACA-2653 R1: the console's Website editor and Venue views, the Venue app).
 * A part's strings are not in the catalogue the first page loads: the app's build serves each part as a module per
 * language (`virtual:catalog-part/<part>/<lang>`) and the screens that read it wrap themselves in <PartStrings>.
 * English travels with the screens' chunk (`en`); any other language loads when the screens open in it, or when the
 * language changes while they are open. Until the part is in, the screens are held behind the route's Suspense (its
 * skeleton), so they never render a raw key; a part that fails to load shows an error with Retry instead. English fills
 * any key a language lacks, as the main catalogue does.
 */

export type PartCatalog = Record<string, string>;

/** What a part's module per language imports as: the catalogue is its default export. */
export type PartImporters = Readonly<Record<string, () => Promise<{ default: PartCatalog }>>>;

/** The part didn't load; `cause` is what the import threw. */
export class PartLoadError extends Error {}

/**
 * One loader per part: asks for a language's module once at a time. A language with no importer (English, or a
 * language the app has no part for) answers an empty part; a failed import is forgotten, so Retry asks again.
 */
export function createPartLoader(
  name: string,
  importers: PartImporters,
): (catalog: string) => Promise<PartCatalog> {
  const none: Promise<PartCatalog> = Promise.resolve({});
  const loading = new Map<string, Promise<PartCatalog>>();
  return (catalog) => {
    const load = importers[catalog];
    if (!load) return none;
    let pending = loading.get(catalog);
    if (!pending) {
      pending = load().then(
        (module) => module.default,
        (cause: unknown) =>
          Promise.reject(new PartLoadError(`${name} strings did not load`, { cause })),
      );
      pending.catch(() => loading.delete(catalog));
      loading.set(catalog, pending);
    }
    return pending;
  };
}

export interface PartStringsProps {
  /** English's part, imported with the screens (`import en from "virtual:catalog-part/<part>/en"`). */
  en: PartCatalog;
  /** The part's loader (`createPartLoader`). */
  load: (catalog: string) => Promise<PartCatalog>;
  children: ReactNode;
}

export function PartStrings({ en, load, children }: PartStringsProps) {
  return (
    <PartBoundary>
      <WithPart en={en} load={load}>
        {children}
      </WithPart>
    </PartBoundary>
  );
}

function WithPart({ en, load, children }: PartStringsProps) {
  const code = useI18n().definition.catalog;
  // English is already here; any other language suspends until its part has loaded.
  const own = code === "en" ? null : use(load(code));
  const overrides = useMemo(() => (own ? { ...en, ...own } : en), [en, own]);
  return <I18nOverrides overrides={overrides}>{children}</I18nOverrides>;
}

/**
 * A part that failed to load (offline, a deploy removed the chunk): an error with Retry. Any other error goes on to
 * the route's own error element.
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
