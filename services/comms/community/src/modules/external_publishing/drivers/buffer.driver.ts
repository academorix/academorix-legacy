// Academorix file contract:
// Purpose: Implements the external publisher on Buffer's GraphQL API with an injected fetch, text only, using the academy's own token passed per call.
// Boundary: what buffer.driver declares and nothing the rest of the external_publishing module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import type { CommunityExternalMode } from "@academorix/domain";

import {
  ExternalPublishError,
  type ExternalChannel,
  type ExternalPublisher,
  type ExternalPublishFailure,
} from "./external-publisher.driver";

/*
 * Buffer (https://developers.buffer.com, read 2026-11-12): one GraphQL endpoint,
 * `POST https://api.buffer.com`, `Authorization: Bearer <the academy's API key>`.
 *
 *   account { organizations { id } }                       the key's organizations
 *   channels(input: { organizationId })                    id, name, displayName, service,
 *                                                          isDisconnected, isLocked
 *   createPost(input: CreatePostInput!)                    channelId, text, schedulingType
 *                                                          (automatic), mode (addToQueue),
 *                                                          saveToDraft; answers a union:
 *                                                          PostActionSuccess { post { id } } or a
 *                                                          MutationError { message }
 *
 * No `assets` are ever sent: Buffer fetches media from a public, unsigned URL that must stay
 * reachable until the post goes out ("avoid expiring or signed URLs"), and has no upload
 * endpoint. The community never makes such a link, so a post goes out as text only.
 *
 * `fetch` is injected: tests pass their own and never reach Buffer. Buffer's own error text is
 * never returned, logged or thrown (it can echo the post); a failure is a code.
 */

export const BUFFER_ENDPOINT = "https://api.buffer.com";
const TIMEOUT_MS = 10_000;
/** A key can belong to several organizations; more than this is not an academy's account. */
const MAX_ORGANIZATIONS = 5;

const ORGANIZATIONS = `query Organizations { account { organizations { id } } }`;
const CHANNELS = `query Channels($input: ChannelsInput!) {
  channels(input: $input) { id name displayName service isDisconnected isLocked }
}`;
const CREATE_POST = `mutation CreatePost($input: CreatePostInput!) {
  createPost(input: $input) {
    __typename
    ... on PostActionSuccess { post { id } }
    ... on MutationError { message }
  }
}`;

interface GraphQlBody<T> {
  data?: T | null;
  errors?: { extensions?: { code?: string } }[];
}

const fail = (code: ExternalPublishFailure, outcomeUnknown = false) =>
  new ExternalPublishError(code, outcomeUnknown);

/** A top-level GraphQL error code, as a failure. */
function failureOfCode(code: string | undefined): ExternalPublishFailure {
  const c = (code ?? "").toUpperCase();
  if (c.includes("UNAUTH") || c.includes("FORBIDDEN")) return "unauthorized";
  if (c.includes("RATE") || c.includes("LIMIT")) return "rate_limited";
  return "rejected";
}

/** A typed mutation error (`__typename`), as a failure. */
function failureOfType(typename: string | undefined): ExternalPublishFailure {
  if (typename === "UnauthorizedError") return "unauthorized";
  if (typename === "UnexpectedError") return "unavailable";
  return "rejected";
}

export class BufferPublisher implements ExternalPublisher {
  readonly key = "buffer";

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  private async call<T>(token: string, query: string, variables?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(BUFFER_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(variables === undefined ? { query } : { query, variables }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      // A timeout or a dropped connection: the request may have been processed (outcome unknown).
      throw fail("unavailable", true);
    }
    if (res.status === 401 || res.status === 403) throw fail("unauthorized");
    if (res.status === 429) throw fail("rate_limited");
    // A gateway can answer 5xx after the origin took the request.
    if (res.status >= 500) throw fail("unavailable", true);
    let body: GraphQlBody<T> | null = null;
    try {
      body = (await res.json()) as GraphQlBody<T>;
    } catch {
      body = null;
    }
    if (body?.errors?.length) throw fail(failureOfCode(body.errors[0]?.extensions?.code));
    if (!res.ok) throw fail("rejected");
    // A 2xx we can't read: whatever was asked may have been done.
    if (!body?.data) throw fail("unavailable", true);
    return body.data;
  }

  async channels(token: string): Promise<ExternalChannel[]> {
    const who = await this.call<{ account?: { organizations?: { id?: string }[] } }>(
      token,
      ORGANIZATIONS,
    );
    const orgs = (who.account?.organizations ?? [])
      .map((o) => o.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0)
      .slice(0, MAX_ORGANIZATIONS);
    const out: ExternalChannel[] = [];
    for (const organizationId of orgs) {
      const r = await this.call<{
        channels?: {
          id?: string;
          name?: string;
          displayName?: string | null;
          service?: string;
          isDisconnected?: boolean;
          isLocked?: boolean;
        }[];
      }>(token, CHANNELS, { input: { organizationId } });
      for (const c of r.channels ?? []) {
        if (typeof c.id !== "string" || !c.id) continue;
        out.push({
          id: c.id,
          name: String(c.displayName || c.name || "").slice(0, 120),
          service: String(c.service ?? "").slice(0, 40),
          usable: c.isDisconnected !== true && c.isLocked !== true,
        });
      }
    }
    return out;
  }

  async publish(
    token: string,
    input: { channelId: string; text: string; mode: CommunityExternalMode },
  ): Promise<{ externalRef: string }> {
    const r = await this.call<{
      createPost?: { __typename?: string; post?: { id?: string } };
    }>(token, CREATE_POST, {
      input: {
        channelId: input.channelId,
        text: input.text,
        schedulingType: "automatic",
        mode: "addToQueue",
        // A draft waits in Buffer for a person there; otherwise it joins the channel's queue.
        ...(input.mode === "draft" ? { saveToDraft: true } : {}),
      },
    });
    const made = r.createPost;
    const id = made?.post?.id;
    if (made?.__typename === "PostActionSuccess" && typeof id === "string" && id) {
      return { externalRef: id };
    }
    // A typed refusal never left; anything else (no answer object, an unexpected error, a success
    // with no post id) is an unknown outcome.
    if (!made || made.__typename === "PostActionSuccess") throw fail("unavailable", true);
    const code = failureOfType(made.__typename);
    throw fail(code, code === "unavailable");
  }
}
