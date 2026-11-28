import { checkVenue, parseVenueModel } from "@academorix/venue";
import { api } from "encore.dev/api";
import { ai } from "~encore/clients";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotencyActor, idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { expandProposal, repairPrompt, VENUE_DRAFT_TOOL } from "./venue-draft-core";
import {
  VENUE_DRAFT_CAPABILITY,
  type VenueDraftCheckWire,
  type VenueDraftWire,
} from "./venue-draft-ai";
import {
  checkPictureInput,
  PICTURE_SEND_MAX_BYTES,
  PICTURE_TYPES,
  proposalFromPicture,
  readPicturePlan,
  venuePicturePrompt,
  venuePictureSystemPrompt,
  venuePictureToolSchema,
  type ScaleMark,
} from "./venue-draft-picture";
import { resourcesOf, venueOr404 } from "./venues";

/*
 * Venue in 3D, E6 (ACA-1275): "draw it from a picture". The manager sends the academy's OWN picture of the place (a
 * site plan, a drawing, a drone photo it owns) with one known length marked on it; the Assistant reads the picture and
 * answers through `propose_venue` with a plan in PICTURE PIXELS, which `venue-draft-picture.ts` turns into metres with
 * the marked scale (every position and size marked "check this") and `venue-draft-core.ts` expands into a schema 1
 * `VenueModel`, checked by `parseVenueModel` (one repair round, the picture sent again) and `checkVenue`.
 *
 * NOTHING IS SAVED HERE, the picture least of all: it goes to the AI service for this call and is never stored, logged
 * or audited (the audit records counts). The editor applies the draft to its in-memory model only on "Use this draft".
 * Authorised before anything is spent (`facilities.manage` at the venue's scope); idempotent (metered once per key).
 * The AI service refuses the picture on a provider without vision, before anything is spent or sent.
 */

const MAX_OUTPUT_TOKENS = 2000;
const MAX_CHECKS = 200;

export interface PicturePointWire {
  x: number;
  y: number;
}

export interface DraftVenueFromPictureRequest {
  idempotencyKey: string;
  venueId: string;
  /** The picture as sent to the model: PNG, JPEG or WebP, base64, at most 4 MB. */
  picture: { mediaType: string; data: string };
  /** The picture's size in pixels (of the picture sent, after any scaling down). */
  size: { width: number; height: number };
  /** One known length on the picture: two points (pixels) and the real length between them (metres). */
  mark: { a: PicturePointWire; b: PicturePointWire; metres: number };
}

const checkWire = (c: ReturnType<typeof checkVenue>[number]): VenueDraftCheckWire => ({
  topic: c.topic,
  level: c.level,
  spaceId: c.spaceId,
  message: c.message,
});

const invalidPicture = (message: string) =>
  coded.invalidArgument("facilities_venue_picture_invalid", message);

export const draftVenueFromPicture = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/facilities/venues/:venueId/draft-from-picture",
    sensitive: true,
    // one picture at the cap as base64 plus the rest (8 MiB, as ai.generate)
    bodyLimit: 8388608,
  },
  async (req: DraftVenueFromPictureRequest): Promise<VenueDraftWire> =>
    guard(async () => {
      const a = tenantCaller();
      const all = await resourcesOf();
      const v = venueOr404(all, a, req.venueId);
      requirePermission(a, "facilities.manage", v.scopePath);

      const pic = req.picture;
      if (!pic || !PICTURE_TYPES.some((t) => t === pic.mediaType))
        throw invalidPicture("The picture must be a PNG, JPEG or WebP");
      const data = typeof pic.data === "string" ? pic.data : "";
      if (!data || (data.length / 4) * 3 > PICTURE_SEND_MAX_BYTES + 2)
        throw invalidPicture(
          `The picture must be at most ${PICTURE_SEND_MAX_BYTES / (1024 * 1024)} MB`,
        );
      const size = { width: Number(req.size?.width), height: Number(req.size?.height) };
      const m = req.mark;
      const mark: ScaleMark = {
        a: [Number(m?.a?.x), Number(m?.a?.y)],
        b: [Number(m?.b?.x), Number(m?.b?.y)],
        metres: Number(m?.metres),
      };
      const input = checkPictureInput(size, mark);
      if (!input.ok)
        throw coded.invalidArgument("facilities_venue_picture_mark_invalid", input.problem);

      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "draftVenueFromPicture",
          key: req.idempotencyKey,
        },
        async () => {
          const system = venuePictureSystemPrompt();
          const tools = [
            {
              name: VENUE_DRAFT_TOOL,
              description:
                "Propose what is on the picture: the plot's outline, the buildings with levels and the spaces from the kinds list, as rectangles in picture pixels. Nothing is saved until the manager accepts it.",
              inputSchema: JSON.stringify(venuePictureToolSchema()),
            },
          ];
          const first = venuePicturePrompt(size, mark);
          const ask = async (prompt: string) => {
            // The AI service owns the switches, credits, routing and the picture's checks (type, bytes, size, vision);
            // its coded refusals reach the console as they are.
            const res = await ai.generate({
              capability: VENUE_DRAFT_CAPABILITY,
              system,
              prompt,
              maxOutputTokens: MAX_OUTPUT_TOKENS,
              contextRecords: 0,
              tools,
              needs: ["vision"],
              images: [{ mediaType: pic.mediaType, data }],
            });
            return res.toolCalls.find((c) => c.name === VENUE_DRAFT_TOOL)?.input;
          };

          // pixels → metres → model; one repair round with the problems listed
          const attempt = (raw: string | undefined) => {
            const read = readPicturePlan(raw);
            if (!read.ok) return read;
            const metres = proposalFromPicture(read.plan, mark);
            if (!metres.ok) return metres;
            const built = expandProposal(metres.proposal, v.name);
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
              "facilities_ai_picture_draft_unusable",
              "The Assistant could not draw a valid venue from that picture. Check the marked length, or try a clearer site plan.",
            );

          const checks = checkVenue(out.model).map(checkWire).slice(0, MAX_CHECKS);
          await recordAudit(a, a.tenantID, {
            action: "venue.draft_suggested",
            scopePath: v.scopePath,
            target: { type: "venue", id: v.id, label: v.name },
            changes: [
              { field: "source", after: "picture", class: "public" },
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
          return { model: out.model, guessed: out.guessed, checks, repaired, aiGenerated: true };
        },
      );
    }),
);
