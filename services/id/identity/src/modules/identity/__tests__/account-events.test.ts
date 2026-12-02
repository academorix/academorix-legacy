import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { AUDIT_ACTIONS } from "@academorix/audit";
import { ACCOUNT_CHANGES } from "@academorix/emails";
import { describe, expect, it } from "vitest";

import {
  ACCOUNT_EVENT_KEYS,
  ACCOUNT_EVENTS,
  OPERATOR_STEP_UP,
  accountEvent,
  changeDedupe,
  countryCode,
  isAccountEventKey,
  isNewCountry,
} from "../actions/account-events";

/*
 * ACA-2772: the one table of account events (pure: no Encore runtime). Every event names a known
 * security event and audit action, every account change the issue lists is emailed and every
 * missing event or audit row exists, the files the table names really raise the event, and no
 * account mail carries a code, a link that signs in or an address.
 */

const HERE = __dirname;
/** `services/id/identity/src`: the table names its files by name, and they sit in the service's modules. */
const SRC = join(HERE, "../../..");
/** Every identity source (not tests), sorted. */
const SOURCES = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts"))
  .filter((f) => !f.split("/").includes("__tests__"))
  .map((f) => join(SRC, f))
  .sort();

/** The source a table name stands for (`step-up.ts` is `step_up/actions/step-up.action.ts`), or null. */
function locate(name: string): string | null {
  const stem = name.replace(/\.ts$/, "");
  const found = SOURCES.filter((p) =>
    p.replace(/(?:\.(?:action|function|service|listener))?\.ts$/, "").endsWith(`/${stem}`),
  );
  if (found.length > 1)
    throw new Error(`${name} names more than one identity source: ${found.join(", ")}`);
  return found[0] ?? null;
}
const read = (f: string) => readFileSync(locate(f) ?? join(SRC, f), "utf8");

/** The text between two markers ("" when a marker is missing: the test then fails on it). */
const between = (src: string, start: string, end: string) =>
  src.split(start)[1]?.split(end)[0] ?? "";

/** The SECURITY_ACTIONS list, read from its source (the store itself needs the Encore runtime). */
function securityActions(): Set<string> {
  const src = read("security-events-store.ts");
  const list = between(src, "export const SECURITY_ACTIONS = [", "] as const");
  return new Set([...list.matchAll(/^\s*"([a-z_.]+)",/gm)].flatMap((m) => m[1] ?? []));
}

/** Every identity source (not tests), for "something here records it". */
function identitySources(): string {
  return SOURCES.map((f) => readFileSync(f, "utf8")).join("\n");
}

describe("the account-event table", () => {
  it("names a known security event and a catalogued audit action for every event", () => {
    const security = securityActions();
    for (const key of ACCOUNT_EVENT_KEYS)
      expect(security.has(accountEvent(key).security), key).toBe(true);
    const audits = ACCOUNT_EVENT_KEYS.flatMap((k) => accountEvent(k).audit ?? []);
    expect(audits.filter((a) => !Object.hasOwn(AUDIT_ACTIONS, a))).toEqual([]);
    expect(security.has(OPERATOR_STEP_UP.security)).toBe(true);
    expect(Object.hasOwn(AUDIT_ACTIONS, OPERATOR_STEP_UP.audit)).toBe(true);
  });

  it("every account-change email is one the template writes", () => {
    const changes = ACCOUNT_EVENT_KEYS.flatMap((k) => {
      const email = accountEvent(k).email;
      return email?.kind === "account_change" ? [email.change] : [];
    });
    expect(changes.length).toBeGreaterThan(10);
    expect(changes.filter((c) => !ACCOUNT_CHANGES.includes(c))).toEqual([]);
  });

  it("emails every account change the issue lists as not emailed", () => {
    const emailed: Record<string, string> = {
      "factor added (authenticator)": "totp.enabled",
      "passkey added": "passkey.added",
      "passkey removed": "passkey.removed",
      "authenticator app on": "totp.enabled",
      "authenticator app off": "totp.disabled",
      "backup codes regenerated": "backup_codes.regenerated",
      "email changed": "email.changed",
      "API key created": "api_key.created",
      "session revoked": "session.revoked",
      "recovery started": "recovery.started",
      "recovery finished": "recovery.finished",
      "new country": "sign_in.new_country",
    };
    for (const [what, key] of Object.entries(emailed))
      expect(
        isAccountEventKey(key) ? accountEvent(key).email?.kind : "not in the table",
        what,
      ).toBe("account_change");
  });

  it("has the security event and the audit row the issue lists as missing", () => {
    for (const key of [
      "totp.enabled",
      "totp.disabled",
      "backup_codes.regenerated",
      "password.changed",
      "sign_in.password_failed",
    ] as const) {
      const e = accountEvent(key);
      expect(e.by.security, key).toBe("dispatcher");
      expect(e.audit, key).not.toBeNull();
      expect(e.by.audit, key).toBe("dispatcher");
    }
    // An operator's step-up: audited and in the operator trail by step-up.ts (ACA-2769).
    expect(OPERATOR_STEP_UP.trail).toBe(true);
    expect(read("step-up.ts")).toContain("support.recordOperatorStepUp");
    expect(read("step-up.ts")).toContain('"step_up.confirmed"');
  });

  it("pushes only what it also emails as an account change", () => {
    const pushed = ACCOUNT_EVENT_KEYS.filter((k) => accountEvent(k).push);
    expect(pushed.filter((k) => accountEvent(k).email?.kind !== "account_change")).toEqual([]);
  });

  it("the files it names raise the event, and a caller-owned record is really written", () => {
    const all = identitySources();
    for (const key of ACCOUNT_EVENT_KEYS)
      for (const f of accountEvent(key).wiredIn) {
        expect(locate(f), `${key}: ${f}`).not.toBeNull();
        expect(read(f), `${key} in ${f}`).toContain(`"${key}"`);
      }
    // Every event is raised somewhere (ACA-2771 wired the last one, email.changed).
    expect(ACCOUNT_EVENT_KEYS.filter((k) => accountEvent(k).wiredIn.length === 0)).toEqual([]);
    const callerOwned = ACCOUNT_EVENT_KEYS.filter((k) => accountEvent(k).by.security === "caller");
    expect(callerOwned.length).toBeGreaterThan(0);
    for (const key of callerOwned)
      expect(all, key).toContain(`action: "${accountEvent(key).security}"`);
    expect(read("api-keys.ts")).toContain('action: "api_key.created"');
    for (const f of OPERATOR_STEP_UP.wiredIn) expect(read(f)).toContain('"step_up.succeeded"');
  });

  it("every operator change has its words in the operator trail", () => {
    const support = readFileSync(
      join(
        HERE,
        "../../../../../../platform/support/src/modules/support_access/actions/internal.action.ts",
      ),
      "utf8",
    );
    const words = between(support, "export const ACCOUNT_CHANGE_WORDS", "};");
    expect(words.length).toBeGreaterThan(0);
    const trailed = ACCOUNT_EVENT_KEYS.filter((k) => accountEvent(k).trail);
    expect(trailed.filter((k) => !words.includes(`"${k}":`))).toEqual([]);
  });

  it("keys a change by its account, its event and its own key", () => {
    expect(changeDedupe("u-1", "passkey.added", "abc")).toBe("u-1:passkey.added:abc");
    expect(changeDedupe("u-1", "passkey.added", "abc")).not.toBe(
      changeDedupe("u-1", "passkey.removed", "abc"),
    );
    // A clock-only key (the lockout window, a try in it, a minute) is never shared by two accounts.
    for (const [key, dedupe] of [
      ["sign_in.locked", "1964321"],
      ["sign_in.password_failed", "1964321:1"],
      ["totp.enabled", "totp-on:29464815"],
      ["password.changed", "reset:29464815"],
    ] as const)
      expect(changeDedupe("u-1", key, dedupe)).not.toBe(changeDedupe("u-2", key, dedupe));
  });

  it("reads a country code from the edge, nothing else", () => {
    expect(countryCode("ae")).toBe("AE");
    expect(countryCode(" GB ")).toBe("GB");
    for (const bad of [null, undefined, "", "XX", "T1", "USA", "1A", "a"])
      expect(countryCode(bad)).toBeNull();
  });

  it("a new country is one never seen, and never the first", () => {
    expect(isNewCountry("FR", 1, false)).toBe(true);
    expect(isNewCountry("FR", 1, true)).toBe(false);
    expect(isNewCountry("FR", 0, false)).toBe(false);
    expect(isNewCountry(null, 3, false)).toBe(false);
  });

  it("every event is value-free: the table carries no address, code or credential word", () => {
    const src = read("account-events.ts");
    const table = between(src, "export const ACCOUNT_EVENTS = {", "} as const");
    expect(table.length).toBeGreaterThan(0);
    expect(table).not.toMatch(/@|token|secret|credentialId|password:/i);
    expect(Object.keys(ACCOUNT_EVENTS).length).toBe(ACCOUNT_EVENT_KEYS.length);
  });
});

describe("account mail carries no code, link that signs in, or address (grep)", () => {
  it("the account_change mail takes no url, code or token (but the previous address's undo link)", () => {
    const mailer = read("mailer.ts");
    const variant = between(mailer, 'kind: "account_change";', "    }");
    const keys = [...variant.matchAll(/^\s{6}(\w+)\??:/gm)].map((m) => m[1]);
    // ACA-2771: `undoUrl` is the one link, the 7-day undo of an email change, and only the previous
    // address's mail carries it (account-change.ts hands it to the second recipient alone).
    expect(keys.sort()).toEqual(
      [
        "at",
        "change",
        "country",
        "dedupe",
        "device",
        "firstName",
        "operator",
        "to",
        "undoUrl",
      ].sort(),
    );
    expect(read("account-change.ts")).toContain("undoUrl: i > 0 ? (input.undoUrl ?? null) : null");
  });

  it("the dispatcher never hands the mail a code, a token or a link", () => {
    const src = read("account-change.ts");
    expect(src).not.toMatch(/\bcode:|\btoken:|\burl:/);
  });
});
