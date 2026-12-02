/*
 * Record handles (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md C15). The model never sees a record
 * id: each record a tool returns gets a per-question handle (`r1`, `r2`, …) and the server keeps
 * the handle → record map in the question's state. Tool inputs, question options, answer blocks
 * and actions name handles; the server resolves them and re-checks them as the caller before any
 * use. A made-up handle resolves to nothing. Pure.
 */

/** Record kinds a handle can stand for (the apps link `{ kind, id }` through their own routes). */
export type HandleKind =
  | "team"
  | "athlete"
  | "session"
  | "invoice"
  | "booking"
  | "board"
  | "goal"
  // The match on screen ("Ask about this match", `ai.video.ask`).
  | "fixture"
  // A lead of the enrolment pipeline (the role tool set, ACA-2722): named by its contact's first name.
  | "lead"
  // The venue plan on screen (Planner advice, ACA-1310): named "this plan", never by its name or id.
  | "plan";

export interface HandleRecord {
  kind: HandleKind;
  id: string;
  /** What the person sees (a first name, a team or session title, an invoice number). */
  label: string;
  sub?: string | null;
  at?: string | null;
  /** Server-only facts used to build actions (an invoice's amount due); never sent to the model. */
  data?: Record<string, unknown>;
}

const HANDLE = /^r(\d{1,3})$/;
export const MAX_HANDLES = 400;

export class Handles {
  private readonly byHandle = new Map<string, HandleRecord>();
  private readonly byRecord = new Map<string, string>();

  constructor(entries: readonly (readonly [string, HandleRecord])[] = []) {
    for (const [h, r] of entries) {
      this.byHandle.set(h, r);
      this.byRecord.set(`${r.kind}:${r.id}`, h);
    }
  }

  /** The record's handle, the same one each time it comes back in this question. */
  add(r: HandleRecord): string {
    const key = `${r.kind}:${r.id}`;
    const known = this.byRecord.get(key);
    if (known) {
      // Keep the freshest label / data (a later read may know more).
      this.byHandle.set(known, { ...this.byHandle.get(known)!, ...r });
      return known;
    }
    if (this.byHandle.size >= MAX_HANDLES) throw new Error("too many records in one question");
    const h = `r${this.byHandle.size + 1}`;
    this.byHandle.set(h, r);
    this.byRecord.set(key, h);
    return h;
  }

  /** The record behind a handle, or null (unknown, made up, or another kind than expected). */
  get(handle: unknown, kind?: HandleKind | readonly HandleKind[]): HandleRecord | null {
    if (typeof handle !== "string" || !HANDLE.test(handle)) return null;
    const r = this.byHandle.get(handle);
    if (!r) return null;
    if (kind && !(typeof kind === "string" ? [kind] : kind).includes(r.kind)) return null;
    return r;
  }

  entries(): [string, HandleRecord][] {
    return [...this.byHandle];
  }
}
