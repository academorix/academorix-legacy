/*
 * Media day (MD-6): the "AI-made portrait" mark and the provenance of a studio portrait. The pure half,
 * no I/O. Every portrait the product makes is shown as AI-made wherever it appears (the family app,
 * the console, an export): the mark is not a setting, not a permission and not something a person or
 * an academy can switch off, and the provenance behind it carries no personal data (the method id,
 * the provider's name and when it was made: never a name, a file, a photo or an id).
 *
 * The service puts `mark: portraitProvenance(job)` on every portrait it sends; a surface runs
 * `isPortraitMarked` / `assertPortraitMarked` before it shows or exports one (no mark, no portrait).
 */

/** The label key every client translates; the wording lives in the catalogues (en, ar, ru …). */
export const PORTRAIT_MARK_LABEL_KEY = "mediaday.mark.aiMade" as const;

export interface PortraitProvenance {
  /** Always true: there is no way to build a provenance that says otherwise. */
  aiMade: true;
  labelKey: typeof PORTRAIT_MARK_LABEL_KEY;
  /** The product's method id, e.g. `studio-v1`. */
  method: string;
  /** The provider's name as stored on the job (`fake` until a real one is allowed). */
  provider: string;
  /** When the portrait was made (ISO), or null while it does not exist yet. */
  madeAt: string | null;
}

/** The provenance of one job. A portrait that does not exist yet still carries the mark. */
export function portraitProvenance(job: {
  method: string;
  provider: string;
  finishedAt: Date | string | null | undefined;
  status: string;
}): PortraitProvenance {
  const made =
    job.status === "succeeded" && job.finishedAt ? new Date(job.finishedAt).toISOString() : null;
  return {
    aiMade: true,
    labelKey: PORTRAIT_MARK_LABEL_KEY,
    method: job.method,
    provider: job.provider,
    madeAt: made,
  };
}

/** The view carries the AI-made mark: present, saying AI-made, under the one label. */
export function isPortraitMarked(view: {
  mark?: Partial<PortraitProvenance> | null;
}): view is { mark: PortraitProvenance } {
  const m = view.mark;
  return !!m && m.aiMade === true && m.labelKey === PORTRAIT_MARK_LABEL_KEY;
}

/**
 * The guard a surface or an export runs before it hands a portrait on: no mark, no portrait. It
 * throws for a view that lacks the mark or says it is not AI-made, so a forgotten field is a failure
 * and not a silently unmarked child's image.
 */
export function assertPortraitMarked(view: { mark?: Partial<PortraitProvenance> | null }): void {
  if (!isPortraitMarked(view)) throw new Error("a portrait must carry the AI-made mark");
}
