/** Wire types of the operator AI spend view (shared with support, which serves it). */

export interface AiSpendRowWire {
  tenantId: string;
  /** The academy's name (tenancy, read per request). */
  name: string;
  /** YYYY-MM (UTC). */
  month: string;
  /** Credits charged to the academy (ok rows). */
  credits: number;
  /** Provider cost in micro-US$, every outcome (errors and stops included). */
  costMicros: number;
  /** Model calls / steps. */
  calls: number;
}

export interface AiSpendWire {
  months: string[];
  rows: AiSpendRowWire[];
}
