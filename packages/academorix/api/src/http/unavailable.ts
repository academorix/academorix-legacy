import type { AcademorixClient } from "../client";
import { ApiError } from "../core/errors";

/**
 * A client that answers nothing: every method rejects with `ApiError("unavailable", reason)`.
 * What an app holds when a staging / production build has no backend configured — it renders
 * its configuration error instead of ever reaching for demo data.
 */
export function createUnavailableClient(reason: string): AcademorixClient {
  return new Proxy({} as AcademorixClient, {
    get(_target, prop) {
      // Not methods: promise / serializer probes.
      if (typeof prop !== "string" || prop === "then" || prop === "toJSON") return undefined;
      if (prop === "setToken") return () => undefined;
      return async () => {
        throw new ApiError("unavailable", reason);
      };
    },
  });
}
