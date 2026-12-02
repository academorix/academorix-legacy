import Constants from "expo-constants";
import { randomUUID } from "expo-crypto";

import { api, API_IS_DEMO } from "../api.function";
import { createFakeDeviceFiles } from "../device/files.function";
import { createFakeLocation } from "../device/location.function";
import {
  createNativeFiles,
  createNativeLocation,
  createNativeNetwork,
  createNativePush,
} from "../device/native.function";
import { createFakeNetwork } from "../device/network.function";
import { createFakePush } from "../device/push.function";
import { createFakeRealtime, createPollingRealtime } from "../device/realtime.function";
import type { Timers } from "../outbox/runner.function";
import {
  openDataLayer,
  type DataLayer,
  type DataLayerDeps,
  type DeviceServices,
} from "./layer.function";
import {
  cipherDatabaseHost,
  memoryDatabaseHost,
  nativeRandom,
  nativeSecrets,
} from "./native.function";
import { StoreError } from "../../stores/data/store.store";

/*
 * Which implementation of each device service the app runs: the demo (the sample world of the
 * fixture adapter, `src/functions/api.function.ts`) uses the fakes, as the tests do: no push is registered with a push
 * service, no position is read, no file of the phone is touched and the change feed is the demo's
 * own. A build on the real API uses the phone's (`src/functions/device/native.function.ts`) and polls the server's feed.
 */

const timers: Timers = {
  set(fn, ms) {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
};

const APP_VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

function appVersion(): string {
  const version: unknown = Constants.expoConfig?.version;
  return typeof version === "string" && APP_VERSION.test(version) ? version : "0.1.0";
}

export function deviceServices(): DeviceServices {
  if (API_IS_DEMO)
    return {
      push: createFakePush({ permission: "undetermined" }),
      location: createFakeLocation({ permission: "undetermined" }),
      files: createFakeDeviceFiles(),
      realtime: createFakeRealtime(),
      network: createFakeNetwork(true),
    };
  return {
    push: createNativePush(),
    location: createNativeLocation(),
    files: createNativeFiles(),
    realtime: createPollingRealtime({ listChanges: (q) => api.listChanges(q), timers }),
    network: createNativeNetwork(),
  };
}

export type StoreKind = "encrypted" | "memory";

/** The data layer for the signed-in official: on the encrypted file, or in memory where there is no cipher. */
export async function openPhoneDataLayer(
  officialId: string,
  locale: string,
): Promise<{ layer: DataLayer; kind: StoreKind; deps: DataLayerDeps }> {
  const base: Omit<DataLayerDeps, "host"> = {
    secrets: nativeSecrets,
    random: nativeRandom,
    api,
    services: deviceServices(),
    timers,
    now: Date.now,
    unit: Math.random,
    newId: randomUUID,
    app: { appVersion: appVersion(), locale },
  };
  try {
    const deps = { ...base, host: cipherDatabaseHost };
    return { layer: await openDataLayer(officialId, deps), kind: "encrypted", deps };
  } catch (error) {
    if (!(error instanceof StoreError) || error.code !== "no_cipher") throw error;
    const deps = { ...base, host: memoryDatabaseHost };
    return { layer: await openDataLayer(officialId, deps), kind: "memory", deps };
  }
}
