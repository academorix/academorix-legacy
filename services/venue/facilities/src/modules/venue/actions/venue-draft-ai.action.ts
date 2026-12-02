import { checkVenue, parseVenueModel, type CheckResult } from "@academorix/venue";
import { api } from "encore.dev/api";
import { ai } from "~encore/clients";

import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotencyActor, idempotent } from "#lib/idempotency";
import { recordAudit } from "../../facilities/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  expandProposal,
  readProposal,
  repairPrompt,
  venueDraftPrompt,
  venueDraftSystemPrompt,
  venueDraftToolSchema,
  VENUE_DRAFT_TOOL,
} from "../../venues/functions/venue-draft-core.function";
import { resourcesOf, venueOr404 } from "../../facilities/actions/venues.action";
import { gate } from "../../facilities/functions/gate.function";

/*
 * Venue in 3D, wave 2 (E5): "describe it". The manager types what the venue is; the Assistant answers ONLY
 * through the `propose_venue` tool, a compact plan (plot, buildings with levels, spaces as rectangles from
 * the kinds catalogue, gates) that this file expands into a schema 1 `VenueModel` and checks with
 * `parseVenueModel` (one repair round with the problems listed) and `checkVenue`. The model also lists every
 * size or position the text did not state (`guessed`), so the editor can mark them "Check this".
 *
 * NOTHING IS SAVED HERE. The answer goes to the editor, which applies it to the in-memory draft only when the
 * person presses "Use this draft"; the normal autosave then applies. Authorised before anything is spent
 * (`facilities.manage` at the venue's scope); idempotent (metered once per key). The text is a description of
 * a place: it holds no personal data, and it is never stored, logged or audited (the audit records counts).
 * People are never in the plan: the tool has no field for one.
 */

export const VENUE_DRAFT_CAPABILITY = "facilities.venue-draft";
export const MAX_DESCRIPTION = 2000;
/** The model's answer is capped by the AI service at 2000 tokens: the compact plan fits, a full model would not. */
const MAX_OUTPUT_TOKENS = 2000;
const MAX_CHECKS = 200;

// --- the endpoint --------------------------------------------------------------------------------

export interface DraftVenueFromTextRequest {
  idempotencyKey: string;
  venueId: string;
  /** What the venue is, in the manager's words; 1 to 2000 characters. */
  text: string;
  /** The plot's size when the manager knows it (metres). */
  plotHint?: { width: number; depth: number };
}

export interface VenueDraftGuessWire {
  /** A space id of the draft, or "plot" (the plot's size). */
  spaceId: string;
  /** width | depth | size | position | level | count | kind */
  field: string;
  reason: string;
}

export interface VenueDraftCheckWire {
  topic: string;
  level: string;
  spaceId: string | null;
  message: string;
}

export interface VenueDraftWire {
  /** A schema 1 `VenueModel` (typed `unknown` on the wire; the client package types it). Never saved by this call. */
  model: unknown;
  /** Every size or position the description did not state. */
  guessed: VenueDraftGuessWire[];
  /** The model's own checks (sizes, overlaps, bounds); a "fail" is shown, the person decides. */
  checks: VenueDraftCheckWire[];
  /** True when the first answer needed the one repair round. */
  repaired: boolean;
  /** Always true: the clients label it AI-generated. */
  aiGenerated: boolean;
}

const checkWire = (c: CheckResult): VenueDraftCheckWire => ({
  topic: c.topic,
  level: c.level,
  spaceId: c.spaceId,
  message: c.message,
});

export const draftVenueFromText = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/facilities/venues/:venueId/draft-from-text",
    sensitive: true,
  },
  async (req: DraftVenueFromTextRequest): Promise<VenueDraftWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      const all = await resourcesOf();
      const v = venueOr404(all, a, req.venueId);
      requirePermission(a, "facilities.manage", v.scopePath);
      const description = (req.text ?? "").trim();
      if (!description || description.length > MAX_DESCRIPTION)
        throw coded.invalidArgument(
          "facilities_describe_venue_in_1_2000_characters",
          `Describe the venue in 1–${MAX_DESCRIPTION} characters`,
        );
      const hint = req.plotHint;
      if (
        hint &&
        !(
          Number.isFinite(hint.width) &&
          Number.isFinite(hint.depth) &&
          hint.width >= 10 &&
          hint.depth >= 10 &&
          hint.width <= 2000 &&
          hint.depth <= 2000
        )
      )
        throw coded.invalidArgument(
          "facilities_invalid_argument",
          "the plot size must be between 10 and 2000 metres",
        );

      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "draftVenueFromText",
          key: req.idempotencyKey,
        },
        async () => {
          const system = venueDraftSystemPrompt();
          const tools = [
            {
              name: VENUE_DRAFT_TOOL,
              description:
                "Propose the plan of the venue: plot, buildings with levels, spaces from the kinds list, gates, and every guessed size. Nothing is saved until the manager accepts it.",
              inputSchema: JSON.stringify(venueDraftToolSchema()),
            },
          ];
          const first = venueDraftPrompt(description, hint);
          const ask = async (prompt: string) => {
            // The AI service owns the kill switch, the academy's switch and notice, credits and routing;
            // its own coded refusals (off, no credits, notice not accepted) reach the console as they are.
            const res = await ai.generate({
              capability: VENUE_DRAFT_CAPABILITY,
              system,
              prompt,
              maxOutputTokens: MAX_OUTPUT_TOKENS,
              contextRecords: 0,
              tools,
            });
            return res.toolCalls.find((c) => c.name === VENUE_DRAFT_TOOL)?.input;
          };

          // Parse the plan, expand it, validate the model; one repair round with the problems listed.
          const attempt = (input: string | undefined) => {
            const read = readProposal(input);
            if (!read.ok) return read;
            const built = expandProposal(read.proposal, v.name);
            const parsed = parseVenueModel(built.model);
            if (!parsed.ok) return { ok: false as const, problems: parsed.problems };
            return { ok: true as const, model: parsed.model, guessed: built.guessed };
          };
          let raw = await ask(first);
          let out = attempt(raw);
          let repaired = false;
          if (!out.ok) {
            repaired = true;
            raw = await ask(repairPrompt(first, raw, out.problems));
            out = attempt(raw);
          }
          if (!out.ok)
            throw coded.failedPrecondition(
              "facilities_ai_draft_unusable",
              "The Assistant could not draw a valid venue from that description. Try fewer or simpler spaces, or state the sizes.",
            );

          const checks = checkVenue(out.model).map(checkWire).slice(0, MAX_CHECKS);
          await recordAudit(a, a.tenantID, {
            action: "venue.draft_suggested",
            scopePath: v.scopePath,
            target: { type: "venue", id: v.id, label: v.name },
            changes: [
              { field: "spaces", after: out.model.spaces.length, class: "public" },
              { field: "guessed", after: out.guessed.length, class: "public" },
              {
                field: "checksFailing",
                after: checks.filter((c) => c.level === "fail").length,
                class: "public",
              },
              { field: "repaired", after: repaired, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return {
            model: out.model,
            guessed: out.guessed,
            checks,
            repaired,
            aiGenerated: true,
          };
        },
      );
    }),
);
