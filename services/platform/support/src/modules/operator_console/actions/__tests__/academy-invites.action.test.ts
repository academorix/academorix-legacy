import { beforeEach, describe, expect, it, vi } from "vitest";

const logged: unknown[][] = [];
vi.mock("encore.dev/log", () => ({
  info: (...a: unknown[]) => void logged.push(a),
  warn: (...a: unknown[]) => void logged.push(a),
  error: (...a: unknown[]) => void logged.push(a),
  debug: (...a: unknown[]) => void logged.push(a),
}));

import {
  emailAcademyInvite,
  type InviteEmailSend,
} from "../../../support/actions/academy-invites.action";

/*
 * The founder's invitation email: one message to the invite's address, in the language the
 * operator chose, with the code in the body only. A failed send never fails the issue and nothing
 * the service logs carries the code or the address.
 */

const CODE = "sentinel-invite-3f9a1c-never-printed";
const invite = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "founder@example.test",
  expiresAt: "2026-11-25T00:00:00.000Z",
};

type Sent = Parameters<InviteEmailSend>[0];

beforeEach(() => {
  logged.length = 0;
});

describe("emailAcademyInvite", () => {
  it("sends exactly one email to the invite address, with the code in the body only", async () => {
    const sent: Sent[] = [];
    const ok = await emailAcademyInvite(invite, CODE, "en", async (r) => {
      sent.push(r);
      return { status: "sent" };
    });
    expect(ok).toBe(true);
    expect(sent).toHaveLength(1);
    const m = sent[0]!;
    expect(m.to).toBe("founder@example.test");
    expect(m.subject).toBe("You're invited to set up your academy on Academorix");
    expect(m.html).toContain(CODE);
    expect(m.text).toContain(CODE);
    expect(m.text).toMatch(/\/sign-up\?step=academy/);
    expect(m.text).toContain("25 November 2026");
    // Not in the subject, nor in the dedupe key the provider keeps.
    expect(m.subject).not.toContain(CODE);
    expect(m.idempotencyKey).toBe(`academy-invite-${invite.id}`);
    expect(m.idempotencyKey).not.toContain(CODE);
  });

  it("follows the language: Arabic, Russian and French, unknown falls back to English", async () => {
    const subjects: Record<string, string> = {};
    // `fr` is one of the fifteen email languages (ACA-2072); `ja` is not.
    for (const lang of ["ar", "ru", "fr", "ja", undefined]) {
      await emailAcademyInvite(invite, CODE, lang, async (r) => {
        subjects[String(lang)] = r.subject;
        return { status: "sent" };
      });
    }
    expect(subjects.ar).toBe("تمت دعوتك لإعداد أكاديميتك على أكاديموريكس");
    expect(subjects.ru).toBe("Вас приглашают создать свою академию в Academorix");
    expect(subjects.fr).toBe("Vous êtes invité à configurer votre académie sur Academorix");
    expect(subjects.ja).toBe("You're invited to set up your academy on Academorix");
    expect(subjects.undefined).toBe(subjects.ja);
  });

  it("a failed or skipped send answers false and does not throw", async () => {
    expect(await emailAcademyInvite(invite, CODE, "en", async () => ({ status: "failed" }))).toBe(
      false,
    );
    expect(await emailAcademyInvite(invite, CODE, "en", async () => ({ status: "skipped" }))).toBe(
      false,
    );
    expect(
      await emailAcademyInvite(invite, CODE, "en", async () => {
        throw new Error(`provider rejected ${CODE} for ${invite.email}`);
      }),
    ).toBe(false);
  });

  it("sends nothing for an invite without an address", async () => {
    const send = vi.fn(async () => ({ status: "sent" }));
    expect(await emailAcademyInvite({ ...invite, email: null }, CODE, "en", send)).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it("neither the code nor the address reaches a log line, even when the send throws", async () => {
    await emailAcademyInvite(invite, CODE, "en", async () => ({ status: "failed" }));
    await emailAcademyInvite(invite, CODE, "en", async () => {
      throw new Error(`provider rejected ${CODE} for ${invite.email}`);
    });
    expect(logged.length).toBeGreaterThan(0);
    const all = JSON.stringify(logged);
    expect(all).not.toContain(CODE);
    expect(all).not.toContain("founder@example.test");
  });
});
