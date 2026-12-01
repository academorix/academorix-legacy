// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

/*
 * Better Stack heartbeat for the emergency alert fan-out (launch item). Every 5 minutes: ping only
 * when the safety database answers AND no stored alert is stuck mid hand-off:
 *
 *   emergency_broadcasts  handoff_completed_at IS NULL (not every recipient handed to
 *                         notifications), closed_at IS NULL, discarded_at IS NULL, and sent_at
 *                         older than 2 minutes and younger than 24 hours (older ones are
 *                         abandoned: staff can Discard or Close them), AND no live attempt holds
 *                         it: no running attempt whose heartbeat (`handoff_started_at`, moved on
 *                         by every confirmed chunk) is inside STALE_ATTEMPT_MS (emergency-handoff.ts).
 *
 * Since the hand-off left the request (ACA-2190) a large alert is delivered by the job in chunks
 * over several minutes; while that attempt keeps confirming chunks it is not stuck. A crashed or
 * lost attempt is (until the sweeper resumes it), and so is an alert the sweeper gave up on.
 *
 * The queue itself (the `emergency-handoff` Pub/Sub topic) has no queryable depth; its backlog
 * shows as exactly this state, because the job only finishes a broadcast by setting
 * `handoff_completed_at`. Also unhealthy while any recipient of the last 24 hours is "not
 * delivered" (notifications' one re-send of their emergency push failed too) and has not
 * acknowledged (ACA-2242, `emergency-delivery.ts`). Unhealthy: no ping, one warning with a count (never an alert id, title,
 * message or recipient). The value is the Encore secret `BetterStackHeartbeatEmergency`, set by a human
 * in production only; unset = nothing visible. Cross-academy count via the policies' bypass clause.
 */
export const betterStackHeartbeatEmergency = secret("BetterStackHeartbeatEmergency");

/**
 * Keyed hash of a pickup code. A 6-digit code has only a million values, so an unkeyed hash
 * would be reversible from a database copy; the key (`PickupCodePepper`, set by a human per
 * environment) keeps it one-way. Local runs and tests use a fixed development key.
 */
export const pickupCodePepper = secret("PickupCodePepper");

export const betterStackHeartbeatLatePickups = secret("BetterStackHeartbeatLatePickups");
