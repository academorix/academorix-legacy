import type { AuthData } from "../../../../../../lib/auth-data";
import { can } from "../../../../../../lib/authz";

/** Who may put a price or an offer on the public website: the staff who price plans or run finance. */
export const maySiteFees = (a: AuthData): boolean =>
  can(a, "discounts.manage", null) || can(a, "finance.manage", null);
