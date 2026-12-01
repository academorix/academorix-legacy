import type { PostHogWebClient } from "../adapters/posthog-web";

/** The SDK build a page loads: its address and its Subresource Integrity hash. */
export interface PostHogScript {
  src: string;
  integrity: string;
}

export interface PostHogScriptOptions extends PostHogScript {
  /** Adds the `<script>` and settles once it ran or failed. Injectable for tests. */
  appendScript?: (script: PostHogScript) => Promise<void>;
  /** Where the SDK leaves its client once it ran (`window.posthog`). Injectable for tests. */
  readGlobal?: () => unknown;
}

const SRI = /^sha(256|384|512)-[A-Za-z0-9+/]+={0,2}$/;

const CLIENT_METHODS = [
  "init",
  "capture",
  "identify",
  "reset",
  "opt_in_capturing",
  "opt_out_capturing",
  "startSessionRecording",
  "stopSessionRecording",
] as const;

function isPostHogClient(value: unknown): value is PostHogWebClient {
  return (
    typeof value === "object" &&
    value !== null &&
    CLIENT_METHODS.every((m) => typeof Reflect.get(value, m) === "function")
  );
}

function windowPostHog(): unknown {
  return typeof window === "undefined" ? undefined : Reflect.get(window, "posthog");
}

/**
 * The browser adds the script only if its bytes match `integrity`; it is fetched without
 * credentials and without a `Referer`, so PostHog's asset host never learns the page's address.
 */
function appendToHead({ src, integrity }: PostHogScript): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.integrity = integrity;
    script.crossOrigin = "anonymous";
    script.referrerPolicy = "no-referrer";
    script.async = true;
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener(
      "error",
      () => {
        script.remove();
        reject(new Error("posthog: the SDK did not load (network, blocker or integrity check)"));
      },
      { once: true },
    );
    document.head.append(script);
  });
}

/**
 * A `load` for `posthogWebAdapter` that adds PostHog's own pinned SDK build as one `<script>`
 * with a Subresource Integrity hash, instead of bundling posthog-js. Nothing happens until the
 * adapter calls it, and the adapter calls it only after the person allows analytics. It refuses
 * an address that is not https or a missing or malformed hash, so the page never runs a PostHog
 * script it did not pin.
 */
export function posthogScriptLoader({
  src,
  integrity,
  appendScript = appendToHead,
  readGlobal = windowPostHog,
}: PostHogScriptOptions): () => Promise<PostHogWebClient> {
  return async () => {
    if (!SRI.test(integrity))
      throw new Error("posthog: refusing to load the SDK without a Subresource Integrity hash");
    if (!URL.canParse(src) || new URL(src).protocol !== "https:")
      throw new Error("posthog: the SDK loads over https only");
    await appendScript({ src, integrity });
    const client = readGlobal();
    if (!isPostHogClient(client)) throw new Error("posthog: the SDK ran but left no client");
    return client;
  };
}
