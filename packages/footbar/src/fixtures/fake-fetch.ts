/** A scripted `fetch` for tests: zero network, records every call. */
export interface FakeCall {
  url: URL;
  init: RequestInit | undefined;
}

export type Responder = (call: FakeCall, n: number) => Response | Promise<Response>;

export function fakeFetch(responder: Responder) {
  const calls: FakeCall[] = [];
  const fetch = async (input: string, init?: RequestInit) => {
    const call = { url: new URL(input), init };
    calls.push(call);
    return responder(call, calls.length);
  };
  return { fetch, calls };
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });

export const text = (body: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers });
