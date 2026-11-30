import { describe, expect, it } from "vitest";

import {
  BUFFER_ENDPOINT,
  BufferPublisher,
} from "../../external_publishing/functions/buffer.function";
import { ExternalPublishError } from "../../external_publishing/functions/provider.function";

/*
 * The Buffer adapter against a fake `fetch` shaped like Buffer's documented GraphQL API
 * (https://developers.buffer.com, read 2026-11-12): no network, no real account.
 */

interface Call {
  url: string;
  auth: string | null;
  query: string;
  variables: Record<string, unknown> | undefined;
}

type Reply = { status?: number; body?: unknown } | Error;

function harness(reply: (c: Call) => Reply) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const sent = JSON.parse(String(init?.body)) as { query: string; variables?: never };
    const call: Call = {
      url: String(url),
      auth: new Headers(init?.headers).get("authorization"),
      query: sent.query,
      variables: sent.variables,
    };
    calls.push(call);
    const r = reply(call);
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
  }) as unknown as typeof fetch;
  return { calls, buffer: new BufferPublisher(fetchImpl) };
}

const TOKEN = "buffer-key-for-tests";
const failure = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    expect(e).toBeInstanceOf(ExternalPublishError);
    return (e as ExternalPublishError).code;
  }
};

describe("Buffer: channels", () => {
  it("reads the key's organizations, then each one's channels", async () => {
    const { calls, buffer } = harness((c) =>
      c.query.includes("organizations")
        ? { body: { data: { account: { organizations: [{ id: "org_1" }, { id: "org_2" }] } } } }
        : {
            body: {
              data: {
                channels:
                  (c.variables!.input as { organizationId: string }).organizationId === "org_1"
                    ? [
                        {
                          id: "ch_1",
                          name: "academy",
                          displayName: "Academy FC",
                          service: "instagram",
                          isDisconnected: false,
                          isLocked: false,
                        },
                        {
                          id: "ch_2",
                          name: "academy-page",
                          displayName: null,
                          service: "facebook",
                          isDisconnected: true,
                          isLocked: false,
                        },
                      ]
                    : [],
              },
            },
          },
    );
    expect(await buffer.channels(TOKEN)).toEqual([
      { id: "ch_1", name: "Academy FC", service: "instagram", usable: true },
      { id: "ch_2", name: "academy-page", service: "facebook", usable: false },
    ]);
    expect(calls).toHaveLength(3);
    for (const c of calls) {
      expect(c.url).toBe(BUFFER_ENDPOINT);
      expect(c.auth).toBe(`Bearer ${TOKEN}`);
    }
  });

  it("a refused key is `unauthorized`, by status or by GraphQL error", async () => {
    expect(await failure(harness(() => ({ status: 401 })).buffer.channels(TOKEN))).toBe(
      "unauthorized",
    );
    expect(
      await failure(
        harness(() => ({
          body: { errors: [{ message: "nope", extensions: { code: "UNAUTHENTICATED" } }] },
        })).buffer.channels(TOKEN),
      ),
    ).toBe("unauthorized");
  });

  it("429 is `rate_limited`; a 5xx, a network error or an empty answer is `unavailable`", async () => {
    expect(await failure(harness(() => ({ status: 429 })).buffer.channels(TOKEN))).toBe(
      "rate_limited",
    );
    expect(await failure(harness(() => ({ status: 503 })).buffer.channels(TOKEN))).toBe(
      "unavailable",
    );
    expect(await failure(harness(() => new Error("socket")).buffer.channels(TOKEN))).toBe(
      "unavailable",
    );
    expect(await failure(harness(() => ({ body: {} })).buffer.channels(TOKEN))).toBe("unavailable");
  });
});

describe("Buffer: createPost", () => {
  const ok = {
    body: { data: { createPost: { __typename: "PostActionSuccess", post: { id: "p_9" } } } },
  };

  it("sends the text to one channel as a draft, with no media of any kind", async () => {
    const { calls, buffer } = harness(() => ok);
    expect(
      await buffer.publish(TOKEN, { channelId: "ch_1", text: "Well played", mode: "draft" }),
    ).toEqual({ externalRef: "p_9" });
    expect(calls[0]!.variables).toEqual({
      input: {
        channelId: "ch_1",
        text: "Well played",
        schedulingType: "automatic",
        mode: "addToQueue",
        saveToDraft: true,
      },
    });
    expect(JSON.stringify(calls[0]!.variables)).not.toMatch(/assets|image|video|url/i);
  });

  it("queue mode joins the channel's queue (no draft flag)", async () => {
    const { calls, buffer } = harness(() => ok);
    await buffer.publish(TOKEN, { channelId: "ch_1", text: "Hello", mode: "queue" });
    expect(calls[0]!.variables).toEqual({
      input: { channelId: "ch_1", text: "Hello", schedulingType: "automatic", mode: "addToQueue" },
    });
  });

  it("a typed mutation error is a code; Buffer's own message never travels", async () => {
    const reply = (typename: string) => () => ({
      body: {
        data: { createPost: { __typename: typename, message: "Well played is too long" } },
      },
    });
    const { buffer } = harness(reply("InvalidInputError"));
    let thrown: unknown;
    try {
      await buffer.publish(TOKEN, { channelId: "ch_1", text: "Well played", mode: "draft" });
    } catch (e) {
      thrown = e;
    }
    expect((thrown as ExternalPublishError).code).toBe("rejected");
    expect(String((thrown as Error).message)).not.toMatch(/Well played/);
    expect(String((thrown as Error).message)).not.toContain(TOKEN);
    const pub = (t: string) =>
      harness(reply(t)).buffer.publish(TOKEN, { channelId: "c", text: "x", mode: "draft" });
    expect(await failure(pub("UnauthorizedError"))).toBe("unauthorized");
    expect(await failure(pub("LimitReachedError"))).toBe("rejected");
    expect(await failure(pub("NotFoundError"))).toBe("rejected");
    expect(await failure(pub("UnexpectedError"))).toBe("unavailable");
  });

  it("an answer that never came is an unknown outcome; a refusal is not", async () => {
    const pub = (reply: () => Reply) =>
      harness(reply)
        .buffer.publish(TOKEN, { channelId: "c", text: "x", mode: "queue" })
        .then(
          () => null,
          (e: ExternalPublishError) => [e.code, e.outcomeUnknown] as const,
        );
    // The 10-second timeout (an AbortSignal's TimeoutError) and a dropped connection.
    expect(await pub(() => new DOMException("timed out", "TimeoutError"))).toEqual([
      "unavailable",
      true,
    ]);
    expect(await pub(() => new Error("socket hang up"))).toEqual(["unavailable", true]);
    // A gateway's 5xx after the origin took the request, an unreadable 2xx, an unexpected error
    // and a success with no post id.
    expect(await pub(() => ({ status: 502 }))).toEqual(["unavailable", true]);
    expect(await pub(() => ({ body: {} }))).toEqual(["unavailable", true]);
    expect(
      await pub(() => ({ body: { data: { createPost: { __typename: "UnexpectedError" } } } })),
    ).toEqual(["unavailable", true]);
    expect(
      await pub(() => ({ body: { data: { createPost: { __typename: "PostActionSuccess" } } } })),
    ).toEqual(["unavailable", true]);
    // Refused before anything was taken: it never left.
    expect(await pub(() => ({ status: 401 }))).toEqual(["unauthorized", false]);
    expect(await pub(() => ({ status: 429 }))).toEqual(["rate_limited", false]);
    expect(await pub(() => ({ status: 400 }))).toEqual(["rejected", false]);
    expect(
      await pub(() => ({ body: { data: { createPost: { __typename: "InvalidInputError" } } } })),
    ).toEqual(["rejected", false]);
  });
});
