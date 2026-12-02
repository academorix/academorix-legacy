import { request } from "@playwright/test";

import { ApiClient, asRecord } from "./api-client";
import { ACE, API_URL, ELITE } from "./env";

/*
 * The demo accounts (services/platform/service-kit/seed/demo-accounts.ts, loaded by POST /dev/seed) as API
 * personas. A session is a bearer token from the local-only POST /dev/sign-in, then
 * `identity/switch-tenant` to the wanted academy (a hint the server checks against memberships).
 * Tenant and scope are never sent as request parameters.
 *
 * The seeded staff have no passkey or authenticator, so sessions are minted with
 * `secondFactor: true` (local only): they count as signed in with a second factor, which the
 * money moments ask for (row 20.7, lib/step-up.ts). A fresh step-up is still never implied.
 */
export const PERSONAS = {
  owner: "reem@elite.academy",
  admin: "farah@elite.academy",
  branchManager: "huda@elite.academy",
  finance: "karim@elite.academy",
  coach: "daniel@elite.academy",
  frontDesk: "hessa@elite.academy",
  medical: "noor@elite.academy",
  guardian: "sara@elite.academy",
  athlete: "zain@student.elite.academy",
} as const;

export type PersonaKey = keyof typeof PERSONAS;
export const PERSONA_KEYS = Object.keys(PERSONAS) as PersonaKey[];

/** Tenant B: the seeded owner acting in the second demo academy (Ace Tennis Club, no data). */
export const TENANT_B_OWNER = PERSONAS.owner;

export interface Session {
  client: ApiClient;
  email: string;
  tenantId: string | null;
}

/**
 * Mint a session for `email` acting in `academy` (default Elite). Throws a readable error.
 * `secondFactor: false` mints a plain session, as a member with no factor signs in.
 */
export async function signInAs(
  email: string,
  academy: string = ELITE,
  { secondFactor = true }: { secondFactor?: boolean } = {},
): Promise<Session> {
  const anon = await request.newContext({ baseURL: API_URL });
  const res = await new ApiClient(anon, "anon", null).post("/dev/sign-in", {
    email,
    secondFactor,
  });
  await anon.dispose();
  const token = asRecord(res.json).token;
  if (typeof token !== "string")
    throw new Error(
      `dev sign-in as ${email} failed (${res.status} ${res.code ?? ""}): is the backend local and seeded? (POST /dev/seed)`,
    );
  return sessionFor(email, token, academy);
}

/** A session for an already-minted bearer `token`, switched to `academy`. */
export async function sessionFor(email: string, token: string, academy: string): Promise<Session> {
  const ctx = await request.newContext({ baseURL: API_URL });
  const client = new ApiClient(ctx, email, token);
  const me = asRecord((await client.get("/identity/me")).json);
  const memberships = Array.isArray(me.memberships) ? me.memberships : [];
  const wanted = memberships.find((m) => asRecord(asRecord(m).tenant).name === academy);
  const wantedId = asRecord(asRecord(wanted).tenant).id;
  let tenantId = typeof me.activeTenantId === "string" ? me.activeTenantId : null;
  if (typeof wantedId !== "string") throw new Error(`${email} is not a member of ${academy}`);
  if (wantedId !== tenantId) {
    const sw = await client.post("/identity/switch-tenant", { tenantId: wantedId });
    if (!sw.ok) throw new Error(`switch-tenant for ${email} failed: ${sw.status} ${sw.code}`);
    tenantId = wantedId;
  }
  return { client, email, tenantId };
}

export const signInAsTenantB = (): Promise<Session> => signInAs(TENANT_B_OWNER, ACE);

/** A client with no credentials. */
export async function anonymous(): Promise<ApiClient> {
  return new ApiClient(await request.newContext({ baseURL: API_URL }), "anonymous", null);
}
