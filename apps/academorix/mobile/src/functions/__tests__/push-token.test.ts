import { describe, expect, it } from "vitest";

import app from "../../../app.json";
import { easProjectId, isExpoPushToken } from "../push-token.function";

describe("F-1: the push token the app registers", () => {
  it("accepts Expo push tokens", () => {
    expect(isExpoPushToken("ExponentPushToken[abcdefghijklmnop]")).toBe(true);
    expect(isExpoPushToken("ExpoPushToken[AbC_d-123456789]")).toBe(true);
  });

  it("refuses raw APNs / FCM device tokens and junk", () => {
    expect(isExpoPushToken("a".repeat(64))).toBe(false); // APNs hex
    expect(isExpoPushToken("dQw4w9WgXcQ:APA91bHun4MxP5egoKMwt2KZFBaFUH-1RYqx")).toBe(false); // FCM
    expect(isExpoPushToken("ExponentPushToken[short]")).toBe(false);
    expect(isExpoPushToken("local-dev-ios-iPhone")).toBe(false);
    expect(isExpoPushToken(null)).toBe(false);
  });

  it("reads the EAS project id from the app config, then the EAS config", () => {
    expect(easProjectId({ expoConfig: { extra: { eas: { projectId: " p1 " } } } })).toBe("p1");
    expect(easProjectId({ expoConfig: null, easConfig: { projectId: "p2" } })).toBe("p2");
    expect(easProjectId({ expoConfig: { extra: {} } })).toBeNull();
    expect(easProjectId({ easConfig: { projectId: "" } })).toBeNull();
  });

  it("the shipped app.json carries a project id", () => {
    expect(easProjectId({ expoConfig: app.expo })).toMatch(/^[0-9a-f-]{36}$/);
  });
});
