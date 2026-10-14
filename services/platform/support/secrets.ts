import { secret } from "encore.dev/config";

/*
 * Application secrets — names only. A human sets each value per environment:
 *   encore secret set --type <local|dev|prod> IntercomIdentitySecret
 * Never in a file, test, fixture, log or chat. Tests run with none set.
 */

/** Intercom Messenger API secret for JWT signing (Intercom › Settings › Authentication › Messenger API Secret). */
const intercomIdentitySecret = secret("IntercomIdentitySecret");

/** The secret, or undefined when it is not set (local / test): no hash, so no Messenger. */
export function intercomSecret(): string | undefined {
  try {
    const v = intercomIdentitySecret();
    return v ? v : undefined;
  } catch {
    return undefined;
  }
}
