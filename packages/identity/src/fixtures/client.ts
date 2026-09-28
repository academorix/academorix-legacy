import { isApiError, type AcademorixClient } from "@academorix/api";

import { memoryTokenStore, type IdentityClient, type TokenStore } from "../core/client";
import { IdentityError } from "../core/errors";
import { normalizeEmail, validateTenantSwitch } from "../core/policy";
import type {
  ClientSurface,
  IdentitySession,
  LookupResult,
  PasskeySummary,
  SignInMethod,
  SignInOutcome,
  TwoFactorEnrollment,
  WorkspaceHint,
} from "../core/types";
import { DEFAULT_WORKSPACE_DIRECTORY, type FixtureWorkspaceDirectory } from "./directory";

/*
 * Fixture identity adapter over the in-memory demo world (`createFixtureClient`).
 *
 * Reproduces today's demo behaviour: any password signs in, a passkey needs the email, a magic
 * link is "delivered" to an in-memory outbox the demo UI opens, and the tenant switch goes
 * through the fixture's membership-checked `switchTenant`. Every data call keeps using the same
 * `AcademorixClient`, which this adapter hands the session token to.
 */

/** The demo world the adapter signs in against. */
export interface FixtureIdentityWorld {
  api: AcademorixClient;
  directory?: FixtureWorkspaceDirectory;
}

export interface FixtureIdentityOptions {
  /** Which surface this client serves — shapes `lookup` (console workspaces vs app). */
  surface: ClientSurface;
  /** Where the token survives a reload. Defaults to memory. */
  tokenStore?: TokenStore;
  /** Where "emailed" magic links land (the demo opens them from here). */
  outbox?: MagicLinkOutbox;
}

/** Demo mailbox for magic links. */
export interface MagicLinkOutbox {
  deliver(email: string, token: string): void;
  /** The latest undelivered-to-a-browser token for `email`, consumed on read. */
  take(email: string): string | null;
}

export function createMagicLinkOutbox(): MagicLinkOutbox {
  const box = new Map<string, string>();
  return {
    deliver: (email, token) => void box.set(normalizeEmail(email), token),
    take(email) {
      const key = normalizeEmail(email);
      const t = box.get(key) ?? null;
      box.delete(key);
      return t;
    },
  };
}

/** The fixture adapter adds one demo-only door: the app's email-only demo sign-in. */
export interface FixtureIdentityClient extends IdentityClient {
  /** Demo accounts sign in by email alone (mobile's demo list). Fixture only. */
  signInDemo(email: string): Promise<SignInOutcome>;
}

const CONSOLE_METHODS: readonly SignInMethod[] = ["password", "passkey", "magic_link"];
const APP_METHODS: readonly SignInMethod[] = ["magic_link", "passkey", "password"];
/** Demo 2FA code (TOTP stand-in). */
export const FIXTURE_TOTP_CODE = "123456";

let seq = 0;
const nextId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function createFixtureIdentityClient(
  world: FixtureIdentityWorld,
  opts: FixtureIdentityOptions,
): FixtureIdentityClient {
  const { api } = world;
  const directory = world.directory ?? DEFAULT_WORKSPACE_DIRECTORY;
  const store = opts.tokenStore ?? memoryTokenStore();
  const outbox = opts.outbox ?? createMagicLinkOutbox();

  /** Magic-link tokens issued → email (single use). */
  const links = new Map<string, string>();
  /** Users with 2FA enrolled → backup codes left. */
  const twoFactor = new Map<string, Set<string>>();
  /** Passkeys registered per account (keyed by email). */
  const passkeys = new Map<string, PasskeySummary[]>();
  /** A sign-in waiting on its second factor. */
  let pending: { email: string } | null = null;
  let current: { token: string; sessionId: string; createdAt: string } | null = null;

  async function account(email: string) {
    const key = normalizeEmail(email);
    return (await api.demoAccounts()).find((a) => a.email.toLowerCase() === key) ?? null;
  }

  async function toSession(token: string): Promise<IdentitySession> {
    api.setToken(token);
    const me = await api.me();
    const sessionId = current?.token === token ? current.sessionId : `ses_${me.user.id}`;
    return {
      sessionId,
      userId: me.user.id,
      personId: null,
      method: "bearer",
      activeTenantId: me.activeTenantId,
      expiresAt: null,
      token,
    };
  }

  async function userIdFor(email: string): Promise<string | null> {
    const a = await account(email);
    if (!a) return null;
    // The fixture user id is only known after sign-in; key 2FA/passkeys by email instead.
    return normalizeEmail(a.email);
  }

  /** Create the session for `email` (every method ends here). */
  async function establish(email: string, skipSecondFactor = false): Promise<SignInOutcome> {
    const key = await userIdFor(email);
    if (!skipSecondFactor && key && twoFactor.has(key)) {
      pending = { email };
      return { status: "two_factor_required", factors: ["totp", "backup_code"] };
    }
    let token: string;
    try {
      ({ token } = await api.signIn({ email }));
    } catch (e) {
      if (isApiError(e, "unauthenticated"))
        throw new IdentityError("invalid_credentials", "No account with that email.");
      throw e;
    }
    current = { token, sessionId: nextId("ses"), createdAt: new Date().toISOString() };
    await store.set(token);
    pending = null;
    return { status: "signed_in", session: await toSession(token) };
  }

  async function signedInKey(): Promise<string> {
    const s = await client.session();
    if (!s) throw new IdentityError("unauthenticated");
    return (await api.me()).user.email.toLowerCase();
  }

  const client: FixtureIdentityClient = {
    async lookup(email) {
      const key = normalizeEmail(email);
      const a = await account(key);
      const base: LookupResult = {
        email: key,
        methods: opts.surface === "console" ? CONSOLE_METHODS : APP_METHODS,
        socialProviders: [],
        workspaces: [],
        audience: "unknown",
        firstName: null,
      };
      if (!a) return base;
      const home = directory.tenants[0]!;
      if (opts.surface === "console") {
        if (!a.consoleRole)
          return { ...base, audience: "app", firstName: a.name.split(" ")[0] ?? null };
        const workspaces: WorkspaceHint[] = [
          { ...home, role: a.consoleRole, lastActiveAt: null },
          ...(directory.extra[key] ?? []).flatMap((m) => {
            const t = directory.tenants.find((x) => x.slug === m.slug);
            return t ? [{ ...t, role: m.role, lastActiveAt: m.lastActiveAt }] : [];
          }),
        ];
        return {
          ...base,
          audience: "console",
          firstName: a.name.split(" ")[0] ?? null,
          workspaces,
        };
      }
      if (a.personas.length === 0)
        return { ...base, audience: "console", firstName: a.name.split(" ")[0] ?? null };
      return {
        ...base,
        audience: "app",
        firstName: a.name.split(" ")[0] ?? null,
        workspaces: [{ ...home, role: null, lastActiveAt: null }],
      };
    },

    signInDemo: (email) => establish(email),

    async signInPassword({ email, password }) {
      if (!password) throw new IdentityError("invalid_credentials", "Enter your password.");
      return establish(email); // demo: any password
    },

    async signInPasskey(input) {
      if (!input?.email) throw new IdentityError("method_unavailable", "Enter your email first.");
      return establish(input.email);
    },

    async signInSocial() {
      throw new IdentityError("method_unavailable", "Social sign-in isn't available in the demo.");
    },

    async requestMagicLink({ email }) {
      // Same answer whether or not the email exists; only known accounts get a link.
      if (!(await account(email))) return;
      const token = nextId("ml");
      links.set(token, normalizeEmail(email));
      outbox.deliver(email, token);
    },

    async verifyMagicLink({ token }) {
      const email = links.get(token);
      if (!email) throw new IdentityError("link_expired", "This link was used or has expired.");
      links.delete(token);
      return establish(email);
    },

    async verify2FA({ factor, code }) {
      if (!pending) throw new IdentityError("unauthenticated", "Start signing in again.");
      const key = normalizeEmail(pending.email);
      const codes = twoFactor.get(key);
      const ok =
        factor === "totp" || factor === "otp"
          ? code.trim() === FIXTURE_TOTP_CODE
          : Boolean(codes?.delete(code.trim()));
      if (!ok) throw new IdentityError("invalid_code", "That code didn't work.");
      return establish(pending.email, true);
    },

    async signOut() {
      try {
        await api.signOut();
      } finally {
        api.setToken(null);
        current = null;
        pending = null;
        await store.clear();
      }
    },

    async session() {
      const token = current?.token ?? (await store.get());
      if (!token) return null;
      try {
        return await toSession(token);
      } catch (e) {
        if (isApiError(e, "unauthenticated")) {
          api.setToken(null);
          current = null;
          await store.clear();
          return null;
        }
        throw e;
      }
    },

    async switchTenant(tenantId) {
      const s = await client.session();
      if (!s) throw new IdentityError("unauthenticated");
      const id = validateTenantSwitch((await api.me()).memberships, tenantId);
      try {
        await api.switchTenant({ idempotencyKey: nextId("idem"), tenantId: id });
      } catch (e) {
        if (isApiError(e, "not_found"))
          throw new IdentityError("not_a_member", "Academy not found");
        throw e;
      }
      return (await client.session())!;
    },

    async listSessions() {
      const s = await client.session();
      if (!s) throw new IdentityError("unauthenticated");
      return [
        {
          sessionId: s.sessionId,
          current: true,
          createdAt: current?.createdAt ?? new Date().toISOString(),
          lastActiveAt: new Date().toISOString(),
          device: "This device",
        },
      ];
    },

    async revokeSession(sessionId) {
      const s = await client.session();
      if (s?.sessionId === sessionId) await client.signOut();
    },

    async revokeOtherSessions() {
      /* the fixture only knows this device's session */
    },

    async registerPasskey(input) {
      const key = await signedInKey();
      const pk: PasskeySummary = {
        id: nextId("pk"),
        name: input?.name ?? "Passkey",
        createdAt: new Date().toISOString(),
        deviceType: "multiDevice",
      };
      passkeys.set(key, [...(passkeys.get(key) ?? []), pk]);
      return pk;
    },

    async listPasskeys() {
      return passkeys.get(await signedInKey()) ?? [];
    },

    async removePasskey(id) {
      const key = await signedInKey();
      passkeys.set(
        key,
        (passkeys.get(key) ?? []).filter((p) => p.id !== id),
      );
    },

    async enrollTwoFactor({ password }) {
      if (!password) throw new IdentityError("invalid_credentials", "Enter your password.");
      const key = await signedInKey();
      const backupCodes = Array.from({ length: 8 }, () => Math.random().toString(36).slice(2, 12));
      twoFactor.set(key, new Set(backupCodes));
      const enrollment: TwoFactorEnrollment = {
        totpURI: `otpauth://totp/Academorix:${encodeURIComponent(key)}?issuer=Academorix&secret=DEMODEMODEMODEMO`,
        backupCodes,
      };
      return enrollment;
    },

    async disableTwoFactor({ password }) {
      if (!password) throw new IdentityError("invalid_credentials", "Enter your password.");
      twoFactor.delete(await signedInKey());
    },
  };
  return client;
}
