import {
  applyNamePrefix,
  NAMING_KINDS,
  NAMING_RULE_KEYS,
  namePrefixOptions,
  namePrefixesError,
  namingRulesOf,
  namingRulesView,
  normaliseNamePrefixes,
  type NamingContext,
  type NamingKind,
  type NamingRules,
} from "@academorix/domain";

import { coded } from "./errors";

/*
 * Naming rules for teams, chat groups and channels (L5, ACA-1841), the part tenancy and messaging
 * share: the flag rule, the stored rules, the wire view, the checked change, the Settings rows and
 * the name a create endpoint keeps. Tenancy owns the rules and their endpoints
 * (`GET|PUT /tenancy/naming-rules`) and applies them to a new team (`POST /tenancy/teams`);
 * messaging applies them to a new chat group or channel (`POST /messages/groups`,
 * `POST /messages/broadcasts`). Each passes its own config and Settings reads: Encore attributes a
 * `~encore/clients` call to the service whose code makes it, so a lib module can't hold one.
 *
 * Never forced: a create request without `namePrefix` keeps its name exactly as typed (the staff
 * override), with the flag on or off. With `namePrefix`, the server checks it is one the academy
 * offers for that kind and puts it in front of the name, never twice.
 *
 * Off by default: `tenancy.namingRules` (off everywhere, tenant-overridable, in no all-on list).
 * Only a flag-store answer opens it; a store that can't be read keeps it closed.
 */

export const NAMING_RULES_FLAG = "tenancy.namingRules";

export const NAMING_RULES_OFF = "Naming rules aren't switched on for this academy";

/** The caller's read of `tenancy.namingRules` (`config.capabilityFlag`). */
export type NamingRulesFlagRead = () => Promise<{ on: boolean; source: "store" | "defaults" }>;

/** The caller's read of the academy's stored `tenancy.*` values (`settings.tenantValuesInternal`). */
export type NamingRulesStoreRead = () => Promise<{
  entries: readonly { key: string; value: unknown }[];
}>;

/** Whether naming rules are on for the caller (fail closed). */
export async function namingRulesOn(read: NamingRulesFlagRead): Promise<boolean> {
  try {
    const f = await read();
    return f.on && f.source === "store";
  } catch {
    return false;
  }
}

export async function requireNamingRulesOn(read: NamingRulesFlagRead): Promise<void> {
  if (!(await namingRulesOn(read)))
    throw coded.failedPrecondition("tenancy_naming_rules_off", NAMING_RULES_OFF);
}

/** The academy's rules from its stored values (a missing or broken value reads as none). */
export async function storedNamingRules(read: NamingRulesStoreRead): Promise<NamingRules> {
  const { entries } = await read();
  const value = (kind: NamingKind) => entries.find((e) => e.key === NAMING_RULE_KEYS[kind])?.value;
  return namingRulesOf({ team: value("team"), group: value("group"), channel: value("channel") });
}

/** The academy root of the caller's grants: an academy-wide setting is changed only there. */
export const academyRootOf = (a: { grantedPaths: readonly string[] }): string =>
  a.grantedPaths[0]?.split(".")[0] ?? "academy";

/** The wire shape of both GET and PUT (plain arrays: the Encore parser reads wire types). */
export interface NamingRulesWire {
  rules: { team: string[]; group: string[]; channel: string[] };
  /** How many prefixes one kind may hold. */
  maxPrefixes: number;
  /** The longest prefix, in characters (`{ageGroup}` not counted). */
  maxLength: number;
  /** The placeholder a team prefix may hold: the team's own age group. */
  ageGroupToken: string;
  /** No prefix is set for any kind (the default). */
  isDefault: boolean;
  /** The caller may change the rules (`settings.tenant.edit` at the academy). */
  canManage: boolean;
}

/** The wire view for a caller (pure). */
export function namingRulesWire(rules: NamingRules, canManage: boolean): NamingRulesWire {
  const v = namingRulesView(rules, canManage);
  return {
    rules: { team: [...v.rules.team], group: [...v.rules.group], channel: [...v.rules.channel] },
    maxPrefixes: v.maxPrefixes,
    maxLength: v.maxLength,
    ageGroupToken: v.ageGroupToken,
    isDefault: v.isDefault,
    canManage: v.canManage,
  };
}

/** The checked rules from a request: every kind tidied and valid, or a refusal naming it (pure). */
export function checkedNamingRules(raw: {
  team: readonly string[];
  group: readonly string[];
  channel: readonly string[];
}): NamingRules {
  const out: Record<NamingKind, string[]> = { team: [], group: [], channel: [] };
  for (const kind of NAMING_KINDS) {
    const v = normaliseNamePrefixes([...raw[kind]]);
    const why = namePrefixesError(kind, v);
    if (why !== null || !Array.isArray(v))
      throw coded.invalidArgument(
        "tenancy_naming_rules_invalid",
        `${kind}: ${why ?? "Prefixes are a list of text"}`,
      );
    out[kind] = v.filter((x): x is string => typeof x === "string");
  }
  return out;
}

/**
 * The Settings rows that store the academy's rules as the saving member (`importLegacyOverrides`:
 * the Settings Service checks each key's own validation again, leaves an equal value alone and
 * publishes `settings-changed`) (pure).
 */
export interface NamingRulesRow {
  layer: "tenant";
  tenantId: string;
  key: string;
  value: string[];
}

export function namingRulesRows(tenantId: string, rules: NamingRules): NamingRulesRow[] {
  return NAMING_KINDS.map((kind): NamingRulesRow => ({
    layer: "tenant",
    tenantId,
    key: NAMING_RULE_KEYS[kind],
    value: [...rules[kind]],
  }));
}

/** What a create endpoint asks to name one new team, chat group or channel. */
export interface NamedOnCreate {
  kind: NamingKind;
  /** The name staff typed (or edited from the suggestion). */
  name: string;
  /** The offered prefix staff kept; absent, null or empty keeps the name exactly as typed. */
  namePrefix?: string | null;
  /** Whether this request creates the record (a prefix applies on create only). */
  creating: boolean;
  /** A team's age group (fills `{ageGroup}`). */
  context?: NamingContext;
  flag: NamingRulesFlagRead;
  store: NamingRulesStoreRead;
}

/**
 * The name to store: as typed without a prefix (the staff override, flag on or off); with one, the
 * flag must be on, the request must create the record and the prefix must be one the academy
 * offers for the kind (filled in for the team's age group). The prefix then goes in front, never
 * twice. Reads nothing unless a prefix is sent.
 */
export async function nameOnCreate(req: NamedOnCreate): Promise<string> {
  const prefix = req.namePrefix ?? "";
  if (prefix === "") return req.name;
  if (!req.creating)
    throw coded.invalidArgument(
      "tenancy_naming_prefix_create_only",
      "A name prefix applies when creating; edit the name itself instead",
    );
  await requireNamingRulesOn(req.flag);
  const offered = namePrefixOptions(req.kind, await storedNamingRules(req.store), req.context);
  if (!offered.includes(prefix))
    throw coded.invalidArgument(
      "tenancy_naming_prefix_not_offered",
      "That prefix isn't one of the academy's naming rules",
    );
  return applyNamePrefix(prefix, req.name);
}
