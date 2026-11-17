// Academorix file contract:
// Purpose: Builds the board as the model sees it, sending a child's name and number only with AI consent and dropping health or safeguarding labels.
// Boundary: what ai-facts.function declares and nothing the rest of the ai module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { formationsFor, surface, type BoardContent } from "@academorix/domain";

import { specialTerms } from "../../../../../../lib/special-terms";

/*
 * The board as Academorix AI sees it (Studio AI, plan §77): ids, kinds, roles, shirt numbers (with
 * consent) and positions. Pure, so it is tested without Encore.
 *
 * Per-child AI consent (C9) applies to the board too. A token linked to an athlete is a real
 * child, and its label is that child's roster name. The name goes to the model only when the
 * child has a current Consent Centre "yes" for Academorix AI (`consented`, from
 * safety.aiConsents, asked on every call so a withdrawal counts at once). The shirt number is the
 * child's too, so it goes only with that same "yes" (review R4). Without it the model gets the
 * token's position role only: the formation slot's role ("GK", "CM"), which belongs to the board,
 * not the child, and is filtered like any other typed label. The minors rule (C10, no AI for an
 * under-18 athlete) is about the caller; Studio AI is staff-only (`requireStaff`), so it never
 * runs for one.
 *
 * Free text on everything else (an unlinked token's label, a zone's label) is what a coach typed:
 * the engine redacts contact details and document numbers in the whole prompt (platform/ai
 * `redactPii`), and a label holding a health or safeguarding term is dropped here, never sent.
 *
 * The model's operations refer to tokens by id (the system prompt says so and `applyAiOps`
 * resolves ids only), so leaving a name out never changes which token an operation moves.
 */

/** A coach-typed label, or null when it holds a health or safeguarding term (never sent). */
export function freeTextLabel(label: string | null | undefined): string | null {
  const t = (label ?? "").trim();
  if (!t) return null;
  return specialTerms(t).length ? null : t;
}

/**
 * The board facts for the prompt. `consented`: athlete ids with a current AI "yes" (required, so
 * every caller asks safety.aiConsents for the linked athletes; an empty set withholds them all).
 */
export function boardFacts(b: BoardContent, consented: ReadonlySet<string>) {
  const s = surface(b.surfaceId);
  return {
    surface: { id: s.id, field: s.field },
    formationId: b.formationId,
    formations: formationsFor(s.format).map((f) => f.id),
    tokens: b.tokens.map((t) => {
      // A token linked to a child without a current AI "yes": no name and no shirt number.
      const withheld = !!t.athleteId && !consented.has(t.athleteId);
      return {
        id: t.id,
        kind: t.kind,
        label: withheld ? null : freeTextLabel(t.label),
        role: freeTextLabel(t.role),
        number: withheld ? null : t.number,
        x: t.x,
        y: t.y,
      };
    }),
    equipment: b.equipment.map((e) => ({ id: e.id, kind: e.kind, x: e.x, y: e.y })),
    zones: b.zones.map((z) => ({ id: z.id, label: freeTextLabel(z.label) })),
    arrows: b.arrows.map((a) => ({ id: a.id, type: a.type, from: a.fromTokenId, to: a.toTokenId })),
    steps: b.frames.length,
  };
}

/** The distinct athlete ids linked on the board (asked about in one consent call). */
export function linkedAthleteIds(b: BoardContent): string[] {
  return [...new Set(b.tokens.map((t) => t.athleteId).filter((id): id is string => !!id))];
}
