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

/**
 * The platform's own spend limits as they stand now (ACA-1400, AI-D15): the owner's monthly cap
 * reading that Slack, the log line and the API already carry, for the Ops AI spend screen. Money
 * only, integer micro-US$; no academy, member or question.
 */
export interface AiPlatformBudgetWire {
  /** This month, YYYY-MM (UTC). */
  month: string;
  /** The monthly ceiling `ai.budget.monthlyCapMicros`, micro-US$; 0 = no ceiling. */
  capMicros: number;
  /** This month's provider cost so far: every academy and both platform buckets, micro-US$. */
  spendMicros: number;
  /** Whole percent of the ceiling used (rounded down); null when there is no ceiling. */
  percent: number | null;
  /** The ceiling is reached: every new AI question is refused until the 1st (UTC). */
  reached: boolean;
  /** The operator alerts already sent this month (80, 100), lowest first. */
  alertsSent: number[];
  /** The public help chat's daily cap, micro-US$; 0 = no public question reaches a model. */
  publicDailyCapMicros: number;
  /** Today's (UTC) public help chat spend, micro-US$. */
  publicTodayMicros: number;
}

export interface AiSpendWire {
  months: string[];
  rows: AiSpendRowWire[];
  /** Every month in `months`, newest first. */
  totals: AiSpendMonthWire[];
  /** By month, bucket, provider, model and capability; costliest first within a month. */
  breakdown: AiSpendBreakdownWire[];
  /** The platform's monthly ceiling and the public help chat's daily cap, read now (ACA-1400). */
  platform: AiPlatformBudgetWire;
}
