import type {
  ChangeKind,
  PushDevice,
  PushPlatform,
  RegisterPushDeviceInput,
} from "@academorix/oversight-api";

/*
 * Pushes, behind one interface: the phone's (`native.ts`, expo-notifications) and a fake the
 * tests and the demo use (`createFakePush`). A push says what kind of thing changed and which reads
 * it makes stale (the change feed's shape), never a record, a name or a number a person could read:
 * `parsePushMessage` keeps exactly that and drops anything else a payload carries.
 *
 * Pure: no React Native import here.
 */

export type PushPermission = "granted" | "denied" | "undetermined";

export interface PushToken {
  platform: PushPlatform;
  token: string;
}

export interface PushMessage {
  kind: ChangeKind;
  /** The domain roots of the reads to ask again. */
  refresh: readonly string[];
}

export interface PushService {
  permission(): Promise<PushPermission>;
  requestPermission(): Promise<PushPermission>;
  /** This install's token, or `null` when pushes are not available (no permission, no project). */
  token(): Promise<PushToken | null>;
  onMessage(listener: (message: PushMessage) => void): () => void;
}

const CHANGE_KINDS: Record<ChangeKind, true> = {
  "alert.created": true,
  "approval.requested": true,
  "request.updated": true,
  "case.updated": true,
  "count.changed": true,
};

const isChangeKind = (value: unknown): value is ChangeKind =>
  typeof value === "string" && Object.hasOwn(CHANGE_KINDS, value);

const ROOT = /^[a-zA-Z_]{1,40}$/;

/** A push's data as the app reads it: a known kind and the roots to read again, nothing else. */
export function parsePushMessage(data: unknown): PushMessage | null {
  if (typeof data !== "object" || data === null) return null;
  const kind: unknown = Reflect.get(data, "kind");
  const refresh: unknown = Reflect.get(data, "refresh");
  if (!isChangeKind(kind)) return null;
  if (!Array.isArray(refresh)) return null;
  const roots: string[] = [];
  for (const r of refresh) if (typeof r === "string" && ROOT.test(r)) roots.push(r);
  return { kind, refresh: roots.slice(0, 20) };
}

/**
 * Registers this install with the server once the official allowed pushes. Answers the device, or
 * `null` when pushes are not available; never asks for the permission itself (a screen does, with
 * words of its own, when the official chooses to).
 */
export async function registerForPush(
  push: PushService,
  register: (input: RegisterPushDeviceInput) => Promise<PushDevice>,
  app: { appVersion: string; locale: string; idempotencyKey: string },
): Promise<PushDevice | null> {
  if ((await push.permission()) !== "granted") return null;
  const token = await push.token();
  if (!token) return null;
  return register({ ...token, ...app });
}

export interface FakePush extends PushService {
  /** Delivers a push's data as the phone would (through `parsePushMessage`). */
  deliver(data: unknown): void;
  setPermission(permission: PushPermission): void;
}

/** Pushes for the tests and the demo: a fixed token, a permission the test sets, delivery by hand. */
export function createFakePush(
  options: { permission?: PushPermission; platform?: PushPlatform } = {},
): FakePush {
  let permission: PushPermission = options.permission ?? "granted";
  const listeners = new Set<(message: PushMessage) => void>();
  return {
    permission: async () => permission,
    requestPermission: async () => {
      if (permission === "undetermined") permission = "granted";
      return permission;
    },
    token: async () =>
      permission === "granted"
        ? { platform: options.platform ?? "ios", token: "ExponentPushToken[oversight-demo-device]" }
        : null,
    onMessage(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    deliver(data) {
      const message = parsePushMessage(data);
      if (message) for (const l of listeners) l(message);
    },
    setPermission(next) {
      permission = next;
    },
  };
}
