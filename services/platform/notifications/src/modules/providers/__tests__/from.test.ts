import { afterEach, describe, expect, it, vi } from "vitest";

import { configFor, envConfig } from "#lib/env-config";
import {
  displayName,
  fromFor,
  fromPlain,
  fromWithName,
  replyToFor,
} from "../functions/email.function";
import { resendEmail } from "../functions/resend.function";

/*
 * ACA-2163: academy mail sends from the sending subdomain; account mail stays on the root. The
 * addresses come from `envConfig().email.from`; staging and production are on `mail.academorix.com`
 * (verified in Resend, eu-west-1, 23 Nov 2026); account mail stays on the root.
 */

const API = "https://x.test";
const staging = configFor("staging", API, "staging").email.from;
const production = configFor("production", API, "production").email.from;
const SUBDOMAIN = "notifications@mail.academorix.com";
const ROOT = "notifications@academorix.com";

describe("email.from per environment", () => {
  it("staging: academy mail from mail.academorix.com, account mail from the root; local part kept", () => {
    expect(staging).toEqual({ account: ROOT, academy: SUBDOMAIN });
  });
  it("production: the same as staging", () => {
    expect(production).toEqual({ account: ROOT, academy: SUBDOMAIN });
  });
  it("the AWS cells and Encore dev follow; account mail is on the root everywhere", () => {
    for (const cfg of [
      configFor("staging", API, "staging-aws"),
      configFor("production", API, "production-aws"),
      configFor("staging", API, "dev"),
    ]) {
      expect(cfg.email.from.academy).toBe(SUBDOMAIN);
      expect(cfg.email.from.account).toBe(ROOT);
    }
  });
  it("local and test keep the root (nothing reaches a provider there)", () => {
    for (const cfg of [configFor("local", API, ""), configFor("test", API, "")])
      expect(cfg.email.from).toEqual({ account: ROOT, academy: ROOT });
    expect(envConfig().email.from.academy).toBe(ROOT);
  });
});

describe("the From a message carries", () => {
  it("staging: '<Academy> via Academorix <notifications@mail.academorix.com>'", () => {
    expect(fromFor({ fromName: "Elite Academy" }, staging)).toBe(
      "Elite Academy via Academorix <notifications@mail.academorix.com>",
    );
  });
  it("production: '<Academy> via Academorix <notifications@mail.academorix.com>' too; account mail on the root", () => {
    expect(fromFor({ fromName: "Elite Academy" }, production)).toBe(
      "Elite Academy via Academorix <notifications@mail.academorix.com>",
    );
    expect(fromFor({}, production)).toBe("Academorix <notifications@academorix.com>");
  });
  it("sign-in and other account mail (no name, no class) stays on the root in staging", () => {
    expect(fromFor({}, staging)).toBe("Academorix <notifications@academorix.com>");
    expect(fromFor({ fromName: null }, staging)).toBe("Academorix <notifications@academorix.com>");
  });
  it("an academy send with no from name (the Academorix frame) still leaves the subdomain", () => {
    expect(fromFor({ fromName: null, sender: "academy" }, staging)).toBe(
      "Academorix <notifications@mail.academorix.com>",
    );
  });
  it("an account notice that carries a name keeps the root", () => {
    expect(fromFor({ fromName: "Elite Academy", sender: "account" }, staging)).toBe(
      "Elite Academy via Academorix <notifications@academorix.com>",
    );
  });
  it("strips address syntax and control characters from the name", () => {
    // "ab.c" has a dot, which is not allowed in a bare phrase: quoted.
    expect(fromWithName("Evil <a@b.c>\r\n", "academy", staging)).toBe(
      '"Evil ab.c via Academorix" <notifications@mail.academorix.com>',
    );
    expect(fromWithName("<@>", "academy", staging)).toBe(
      "Academorix <notifications@mail.academorix.com>",
    );
  });
});

describe("the display name is an RFC 5322 quoted-string when it needs one", () => {
  it("a comma, ';', ':' and '()' are quoted, so the name stays one name", () => {
    expect(fromWithName("Smith, Jones FC", "academy", staging)).toBe(
      '"Smith, Jones FC via Academorix" <notifications@mail.academorix.com>',
    );
    for (const name of ["A; B", "A: B", "Lions (U10)"])
      expect(fromWithName(name, "academy", staging)).toMatch(/^".*via Academorix" </);
  });
  it("a quote and a backslash are escaped inside the quoted-string", () => {
    expect(fromWithName('The "Lions" FC', "academy", staging)).toBe(
      '"The \\"Lions\\" FC via Academorix" <notifications@mail.academorix.com>',
    );
    expect(fromWithName("A\\B", "academy", staging)).toBe(
      '"A\\\\B via Academorix" <notifications@mail.academorix.com>',
    );
  });
  it("an Arabic name is kept whole and quoted", () => {
    expect(fromWithName("أكاديمية النجوم", "academy", staging)).toBe(
      '"أكاديمية النجوم via Academorix" <notifications@mail.academorix.com>',
    );
  });
  it("a plain name is not quoted", () => {
    expect(fromWithName("Elite Academy", "academy", staging)).toBe(
      "Elite Academy via Academorix <notifications@mail.academorix.com>",
    );
  });
  it("the cut at 60 counts code points: an emoji is never split in half", () => {
    const name = "x".repeat(59) + "😀😀";
    const cut = displayName(name);
    expect(Array.from(cut)).toHaveLength(60);
    expect(cut.endsWith("😀")).toBe(true);
    expect(cut).not.toMatch(
      /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/,
    );
    expect(displayName("x".repeat(80))).toHaveLength(60);
  });
  it("SES gets the unquoted form (it encodes the name itself)", () => {
    expect(fromPlain({ fromName: "Smith, Jones FC", sender: "academy" }, staging)).toBe(
      "Smith, Jones FC via Academorix <notifications@mail.academorix.com>",
    );
  });
});

describe("Reply-To on academy mail", () => {
  it("academy mail with none given replies to the root address (the subdomain has no inbox)", () => {
    expect(replyToFor({ fromName: "Elite Academy", sender: "academy" }, staging)).toBe(ROOT);
    expect(replyToFor({ fromName: null, sender: "academy" }, staging)).toBe(ROOT);
    expect(replyToFor({ fromName: "Elite Academy" }, staging)).toBe(ROOT);
  });
  it("the academy's verified reply-to wins", () => {
    expect(replyToFor({ sender: "academy", replyTo: "office@lions.example" }, staging)).toBe(
      "office@lions.example",
    );
  });
  it("account mail has none unless given", () => {
    expect(replyToFor({}, staging)).toBeNull();
    expect(replyToFor({ sender: "account" }, staging)).toBeNull();
    expect(replyToFor({ sender: "account", replyTo: "visitor@example.test" }, staging)).toBe(
      "visitor@example.test",
    );
  });
});

describe("the reply-to rule is unchanged (spec 057)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("Resend gets the academy's reply_to next to the From, untouched by the sender class", async () => {
    const sent: { from: string; reply_to?: string }[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ id: "re_1" }), { status: 200 });
    });
    const base = {
      to: "parent@example.test",
      subject: "s",
      html: "<p>h</p>",
      text: "h",
      idempotencyKey: "k",
    };
    await resendEmail.send(
      { ...base, fromName: "Elite Academy", sender: "academy", replyTo: "office@lions.example" },
      { apiKey: "sentinel-resend-0000-never-printed" },
    );
    await resendEmail.send(base, { apiKey: "sentinel-resend-0000-never-printed" });
    expect(sent[0]!.reply_to).toBe("office@lions.example");
    expect(sent[0]!.from).toBe("Elite Academy via Academorix <notifications@academorix.com>");
    expect(sent[1]).not.toHaveProperty("reply_to");
  });

  it("academy mail with no reply-to gets notifications@<root> as reply_to; account mail none", async () => {
    const sent: { reply_to?: string }[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ id: "re_1" }), { status: 200 });
    });
    const base = {
      to: "parent@example.test",
      subject: "s",
      html: "<p>h</p>",
      text: "h",
      idempotencyKey: "k",
    };
    const key = { apiKey: "sentinel-resend-0000-never-printed" };
    await resendEmail.send({ ...base, fromName: "Elite Academy", sender: "academy" }, key);
    await resendEmail.send({ ...base, sender: "academy" }, key);
    await resendEmail.send({ ...base, sender: "account" }, key);
    expect(sent[0]!.reply_to).toBe(ROOT);
    expect(sent[1]!.reply_to).toBe(ROOT);
    expect(sent[2]).not.toHaveProperty("reply_to");
  });
});
