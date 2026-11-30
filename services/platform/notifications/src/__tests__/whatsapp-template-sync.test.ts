import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Providers from "../modules/providers/functions/whatsapp.function";
import type * as Send from "../modules/whatsapp/services/whatsapp-send.service";

const listTemplates = vi.fn(async () => [
  {
    name: "academy_update",
    language: "en",
    status: "APPROVED",
    category: "UTILITY",
    rejectedReason: null,
  },
]);
vi.mock("../modules/providers/functions/whatsapp.function", async (orig) => ({
  ...(await orig<typeof Providers>()),
  listTemplates: (...args: unknown[]) => (listTemplates as (...a: unknown[]) => unknown)(...args),
}));

const credentials = vi.fn(() => ({
  accessToken: "fake-token",
  appSecret: "fake-secret",
  phoneNumberId: "1544926162031118",
}));
vi.mock("../modules/whatsapp/services/whatsapp-send.service", async (orig) => ({
  ...(await orig<typeof Send>()),
  whatsappCredentials: () => credentials(),
}));

import { syncWhatsAppTemplates } from "../modules/whatsapp/actions/whatsapp-templates.action";

describe("syncWhatsAppTemplates while the switch is off", () => {
  beforeEach(() => {
    listTemplates.mockClear();
    credentials.mockClear();
  });

  it("returns 0 without reading credentials or calling the provider", async () => {
    // Even with a business account id (staging) and working credentials, templateSync = false wins.
    expect(await syncWhatsAppTemplates(new Date("2026-11-27T10:00:00.000Z"))).toBe(0);
    expect(credentials).not.toHaveBeenCalled();
    expect(listTemplates).not.toHaveBeenCalled();
  });
});
