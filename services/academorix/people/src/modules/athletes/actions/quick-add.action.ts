import { isEmail } from "@academorix/domain";
import { api, type Header } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { createAthleteFlow, type CreateAthleteRequest } from "./athletes.action";
import { idempotencyStore } from "../../../infra/cache";
import type { CreateAthleteResultWire } from "../../people/functions/wire.function";
import { gate } from "../../people/functions/gate.function";

/*
 * Quick-add (spec 052, apps/academorix/docs/src/internal/specs/052-athlete-invite/plan.md): the shortest staff path to a
 * child. Its own module because the create flow (athletes.ts) already imports invites.ts.
 */

interface QuickAddRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athlete: { firstName: string; lastName: string; dateOfBirth: string; gender: string };
  guardian: {
    email: string;
    /** Optional: until typed, the contact is the address's name part + the child's surname. */
    firstName?: string;
    lastName?: string;
    /** Defaults to `guardian`. */
    relationship?: string;
  };
}

/** The guardian draft quick-add links (one primary guardian, typed by staff → `pending_claim`). */
export function quickAddGuardian(req: Pick<QuickAddRequest, "athlete" | "guardian">) {
  const email = req.guardian.email?.trim().toLowerCase() ?? "";
  return {
    email,
    // Letters only (the name rule); an address with none leaves it empty → "First name is required".
    firstName:
      req.guardian.firstName?.trim() ||
      (email.split("@")[0] ?? "")
        .replace(/[^\p{L}]+/gu, " ")
        .trim()
        .slice(0, 40)
        .trim(),
    lastName: req.guardian.lastName?.trim() || req.athlete.lastName?.trim() || "",
    relationship: req.guardian.relationship || "guardian",
    isPrimary: true,
  };
}

/**
 * `POST /people/athletes/quick-add` — child name + DOB + one guardian email: the athlete at the
 * caller's home scope, a `pending_claim` link and the family invite. The full create flow runs
 * underneath (`athletes.create`, plan limit, duplicate check, audit `athlete.created` +
 * `family_invite.sent`); the family fills in the rest once they claim.
 */
export const quickAddAthlete = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/athletes/quick-add" },
  async (req: QuickAddRequest): Promise<CreateAthleteResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("athletes", a.tenantID);
      const guardian = quickAddGuardian(req);
      if (!isEmail(guardian.email))
        throw coded.invalidArgument("people_enter_valid_email", "Enter a valid email");
      const full: CreateAthleteRequest = {
        idempotencyKey: req.idempotencyKey,
        athlete: req.athlete,
        guardians: [guardian],
        documents: [],
        enrollment: null,
        membership: null,
      };
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "quickAddAthlete",
          key: req.idempotencyKey,
        },
        () => createAthleteFlow(a, full),
      );
    }),
);
