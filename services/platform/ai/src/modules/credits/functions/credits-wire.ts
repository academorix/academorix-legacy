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

/**
 * One line of the usage breakdown (ACA-2268, A1 piece 5): every academy's calls added up per
 * month, who the calls served, provider, model and capability. Never a tenant, member or text.
 */
export interface AiSpendBreakdownWire {
  /** YYYY-MM (UTC). */
  month: string;
  /** Who the calls served: `academy` (any academy), `operator` (Ops assist) or `public` (site help). */
  bucket: string;
  provider: string;
  /** The model; null for months already folded into monthly totals (the fold keeps no model). */
  model: string | null;
  capability: string;
  calls: number;
  /** Credits charged (academy calls that answered; 0 for operator and public calls). */
  credits: number;
  /** Provider cost in micro-US$, every outcome. */
  costMicros: number;
  inputTokens: number;
  outputTokens: number;
}

/** One month across every academy, for the operator's meters (ACA-2268, A1 piece 5). */
export interface AiSpendMonthWire {
  /** YYYY-MM (UTC). */
  month: string;
  /** Academy calls, credits and provider cost (micro-US$, every outcome). */
  calls: number;
  credits: number;
  costMicros: number;
  /**
   * What one credit cost the platform: the academies' provider cost (errors included, they are
   * spent too) over the credits charged, micro-US$ rounded; null when no credit was charged.
   */
  costPerCreditMicros: number | null;
  /** Provider cost of calls made for no academy (Ops assist, public help), micro-US$. */
  platformCostMicros: number;
}

export interface AiSpendWire {
  months: string[];
  rows: AiSpendRowWire[];
  /** Every month in `months`, newest first. */
  totals: AiSpendMonthWire[];
  /** By month, bucket, provider, model and capability; costliest first within a month. */
  breakdown: AiSpendBreakdownWire[];
}
