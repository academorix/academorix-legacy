import { warn } from "encore.dev/log";

/*
 * Is an academy's NEW billing paused? (owner decisions 2026-11-14, D6.) Paused while it is
 * read-only (trial lapsed, closing), suspended, or unpaid past the read-only threshold
 * (`staffReadOnly`). Commerce raises no new charge then (`pay/commerce/src/modules/billing/services/billing-pause.service.ts`).
 *
 * The answer that counts is the one AT THE MOMENT OF THE ACT — the register mark, the cancel — not
 * when a subscriber later handles its message: a mark taken while paused stays unbilled even if the
 * message is handled after billing resumed, and the other way round. So the services that publish
 * those acts (attendance, scheduling) read it here and carry it in the message (`billingPaused`).
 */

export interface PlanStateLike {
  readOnly: boolean;
  suspended?: boolean;
  staffReadOnly?: boolean;
}

/** The pause rule on tenancy's plan state. */
export const billingPausedBy = (s: PlanStateLike): boolean =>
  s.readOnly || s.suspended === true || s.staffReadOnly === true;

/**
 * The pause state now, for a message about an act happening now. `undefined` when tenancy can't
 * say: the message then carries nothing and commerce reads the state itself when it handles it.
 * The caller passes `tenancy.planState` itself: Encore attributes a `~encore/clients` call to the
 * service whose code makes it, so a lib module can't hold one.
 */
export async function billingPausedNow(
  planState: (req: { tenantId: string }) => Promise<PlanStateLike>,
  tenantId: string,
): Promise<boolean | undefined> {
  try {
    return billingPausedBy(await planState({ tenantId }));
  } catch (e) {
    warn("plan state unreadable; the message carries no billing pause", {
      tenant: tenantId,
      error: e instanceof Error ? e.message : "unknown",
    });
    return undefined;
  }
}
