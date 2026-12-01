// Types for monitoring.mjs (plain ESM so CI runs it with any Node, no build step).

export type Env = "prod" | "staging";
export type Surface = "web" | "console" | "api" | "ops" | "help" | "sites";
export type MonitorType = "status" | "keyword" | "expected_status_code";

export interface Notify {
  call: boolean;
  sms: boolean;
  email: boolean;
  push: boolean;
}

export interface AlertPolicy {
  regions: string[];
  checkFrequency: number;
  requestTimeout: number;
  recoveryPeriod: number;
  confirmationPeriod: number;
  /** The on-call person every alert pages (a role, no personal name). */
  onCall: string;
  notify: Record<Env, Notify>;
}

export interface Monitor {
  key: string;
  env: Env;
  surface: Surface;
  name: string;
  url: string;
  type: MonitorType;
  keyword?: string;
  expectedStatusCodes?: number[];
}

export interface Heartbeat {
  name: string;
  secret: string;
  period: number;
  grace: number;
}

export type LogLevel = "error" | "warn";

export interface LogAlert {
  key: string;
  env: Env;
  name: string;
  /** The exact log message the alert matches. */
  message: string;
  level: LogLevel;
  /** Lines within `window` that open an incident. */
  threshold: number;
  /** Seconds. */
  window: number;
  /** Who it pages: always alertPolicy.onCall. */
  onCall: string;
  /** What the on-call does: a apps/academorix/docs/src/internal/runbooks/*.md file. */
  runbook: string;
}

export interface LogAlertStep {
  name: string;
  env: Env;
  message: string;
  level: LogLevel;
  threshold: number;
  window: number;
  runbook: string;
  onCall: string;
  notify: Notify;
}

export interface MonitoringConfig {
  alertPolicy: AlertPolicy;
  monitors: Monitor[];
  heartbeats: Heartbeat[];
  logAlerts?: LogAlert[];
}

export interface ApiRecord {
  id: string;
  attributes: Record<string, unknown>;
}

export type SyncStep =
  | { action: "create"; name: string; attributes: Record<string, unknown> }
  | { action: "update"; id: string; name: string; changes: Record<string, unknown> }
  | { action: "ok"; id: string; name: string };

export const CONFIG_PATH: URL;
export const ENVS: Env[];
export const SURFACES: Surface[];
export const TYPES: MonitorType[];
export const LOG_LEVELS: LogLevel[];

export function loadMonitoring(path?: URL | string): MonitoringConfig;
export function validateMonitoring(cfg: MonitoringConfig): string[];
export function monitorAttributes(m: Monitor, policy: AlertPolicy): Record<string, unknown>;
export function attributeChanges(
  want: Record<string, unknown>,
  have: Record<string, unknown> | undefined,
): Record<string, unknown>;
export function planSync(
  cfg: MonitoringConfig,
  existing: ApiRecord[],
  opts?: { env?: Env },
): { steps: SyncStep[]; unmanaged: { id: string; name: unknown; url: unknown }[] };
export function heartbeatDrift(
  cfg: MonitoringConfig,
  existing: ApiRecord[],
): { name: string; problem: string }[];
export function logAlertPlan(cfg: MonitoringConfig, opts?: { env?: Env }): LogAlertStep[];
export function smokeTargets(cfg: MonitoringConfig, env: string, surfaces?: string[]): Monitor[];
export function judgeProbe(m: Monitor, status: number, body?: string): string | null;
