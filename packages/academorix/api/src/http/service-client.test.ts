import { describe, expect, it, vi } from "vitest";

import { SERVICE_CLIENTS } from "../generated/encore";
import Client from "../generated/encore/client";
import type { BaseClient } from "../generated/encore/base";
import { lazyEncoreClient, type ServiceLoaders } from "./service-client";

const BASE = "http://api.test";

/** A stand-in ServiceClient class that records the BaseClient it was built on. */
function fakeService(built: BaseClient[]) {
  return class {
    constructor(readonly base: BaseClient) {
      built.push(base);
    }
    async ping(n: number) {
      return { pong: n };
    }
    notAMethod = 1;
  };
}

describe("lazyEncoreClient", () => {
  it("loads a service on its first call, once, and builds every service on one BaseClient", async () => {
    const built: BaseClient[] = [];
    const people = vi.fn(async () => fakeService(built));
    const tenancy = vi.fn(async () => fakeService(built));
    const loaders: ServiceLoaders = { people, tenancy };
    const enc = Reflect.get(lazyEncoreClient(BASE, {}, loaders), "people");
    expect(people).not.toHaveBeenCalled();

    const ping = Reflect.get(enc, "ping");
    await expect(ping(1)).resolves.toEqual({ pong: 1 });
    await expect(Reflect.get(enc, "ping")(2)).resolves.toEqual({ pong: 2 });
    expect(people).toHaveBeenCalledTimes(1);
    expect(tenancy).not.toHaveBeenCalled();

    const client = lazyEncoreClient(BASE, {}, loaders);
    await Reflect.get(Reflect.get(client, "people"), "ping")(3);
    await Reflect.get(Reflect.get(client, "tenancy"), "ping")(4);
    expect(built).toHaveLength(3);
    expect(built[1]).toBe(built[2]);
  });

  it("retries a failed load once, rejects after a second failure, and tries again on the next call", async () => {
    const built: BaseClient[] = [];
    const fail = () => Promise.reject(new TypeError("Failed to fetch dynamically imported module"));
    const people = vi
      .fn<() => Promise<ReturnType<typeof fakeService>>>()
      .mockImplementationOnce(fail)
      .mockImplementationOnce(async () => fakeService(built));
    const enc = Reflect.get(lazyEncoreClient(BASE, {}, { people }), "people");
    await expect(Reflect.get(enc, "ping")(1)).resolves.toEqual({ pong: 1 });
    expect(people).toHaveBeenCalledTimes(2);

    const flaky = vi
      .fn<() => Promise<ReturnType<typeof fakeService>>>()
      .mockImplementationOnce(fail)
      .mockImplementationOnce(fail)
      .mockImplementationOnce(async () => fakeService(built));
    const again = Reflect.get(lazyEncoreClient(BASE, {}, { people: flaky }), "people");
    await expect(Reflect.get(again, "ping")(1)).rejects.toThrow("dynamically imported module");
    await expect(Reflect.get(again, "ping")(2)).resolves.toEqual({ pong: 2 });
    expect(flaky).toHaveBeenCalledTimes(3);
  });

  it("offers only the table's services, never a promise, and refuses a name that is not a method", async () => {
    const built: BaseClient[] = [];
    const client = lazyEncoreClient(BASE, {}, { people: async () => fakeService(built) });
    expect(Reflect.get(client, "nobody")).toBeUndefined();
    expect("people" in client).toBe(true);
    expect("nobody" in client).toBe(false);
    const people = Reflect.get(client, "people");
    // Awaiting a stand-in (or the client) must not start a load: neither is a thenable.
    expect(Reflect.get(people, "then")).toBeUndefined();
    expect(Reflect.get(client, "then")).toBeUndefined();
    expect(built).toHaveLength(0);
    await expect(Reflect.get(people, "notAMethod")()).rejects.toThrow(
      "The people service has no method notAMethod.",
    );
  });

  it("calls the real generated services through the shared fetcher (bundled and lazy ones)", async () => {
    const urls: string[] = [];
    const fetcher: typeof fetch = async (input) => {
      urls.push(String(input));
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "content-type": "application/json" },
      });
    };
    const enc = lazyEncoreClient(BASE, { fetcher });
    await expect(enc.activity.appPing({ surface: "console" })).resolves.toEqual({ ok: true });
    await expect(enc.identity.me()).resolves.toEqual({ ok: true });
    expect(urls).toEqual([`${BASE}/activity/app-ping`, `${BASE}/identity/me`]);
  });

  it("has a loader for every service of the generated client, in its order", () => {
    const eager = new Client(BASE, {});
    const services = Object.keys(eager).filter((k) => k !== "options" && k !== "target");
    expect(Object.keys(SERVICE_CLIENTS)).toEqual(services);
  });
});
