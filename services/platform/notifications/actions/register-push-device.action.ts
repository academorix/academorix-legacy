import { defineAction } from "../../../lib/kit/declaration";

export const registerPushDevice = defineAction({
  key: "push_device.register",
  doc: `\`POST /notifications/push-devices\` — register the caller's device: an Expo push token (mobile)
or a browser PushSubscription encoded by \`webPushToken\` (console PWA, row 11.17).`,
  endpoint: { method: "POST", path: "/notifications/push-devices", tags: ["safety-always"] },
  permission: "member",
  idempotency: { op: "registerPushDevice" },
  audit: null,
  prepare: { file: "../preferences", export: "prepareRegisterPushDevice" },
  input: 'Idem & { platform: "ios" | "android" | "web"; token: string; }',
  output: "{ devices: number; }",
  typeImports: [],
  handler: { file: "../preferences", export: "registerPushDeviceHandler" },
  meta: {
    risk: "L1",
    app: null,
    resource: "notifications",
    invalidates: ["notifications"],
    live: false,
    sensitive: false,
  },
});
