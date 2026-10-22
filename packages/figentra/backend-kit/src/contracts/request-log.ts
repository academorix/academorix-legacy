/* Types of `requestLog()` (row 14.26). */

/** The fields a request log carries; values only, no personal data. */
export type RequestLogFields = Record<string, string | number | boolean | null>;

/** The part of a logger `requestLog` needs: Encore's `log.with(fields)`. */
export interface FieldLogger<L> {
  with(fields: RequestLogFields): L;
}

/** The part of AuthData a request log reads. */
export interface RequestLogAuth {
  tenantID: string | null;
  activeScopePath: string | null;
}
