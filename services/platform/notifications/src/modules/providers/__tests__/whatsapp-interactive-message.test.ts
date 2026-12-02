import { channelForm, WHATSAPP_LIMITS, type ChannelAnswer } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  contextOf,
  fromChannelMessage,
  interactivePayload,
  interactiveProblems,
  interactiveReplyIds,
  interactiveText,
  replyOf,
  templateText,
  type WhatsAppInteractive,
} from "../functions/whatsapp-interactive-message";

/*
 * ACA-2734, pure: interactive bodies within Meta's limits, and replies read only from Meta's reply
 * types (never from typed text).
 */

const buttons = (
  items: { id: string; title: string }[],
  body = "Pick one",
): WhatsAppInteractive => ({
  type: "button",
  body: { text: body },
  footer: { text: "Written by Academorix AI" },
  action: { buttons: items.map((reply) => ({ type: "reply", reply })) },
});

const list = (
  sections: { title: string; rows: { id: string; title: string; description?: string }[] }[],
  button = "Choose",
): WhatsAppInteractive => ({
  type: "list",
  body: { text: "Your sessions" },
  footer: { text: "Written by Academorix AI" },
  action: { button, sections },
});

describe("interactive bodies stay inside Meta's limits", () => {
  it("accepts one to three reply buttons", () => {
    expect(interactiveProblems(buttons([{ id: "ax.b0", title: "Approve" }]))).toEqual([]);
    expect(
      interactiveProblems(
        buttons([
          { id: "ax.b0", title: "Approve" },
          { id: "ax.b1", title: "Change" },
          { id: "ax.b2", title: "Cancel" },
        ]),
      ),
    ).toEqual([]);
  });

  it("refuses none, four, a long title, a missing id and duplicates", () => {
    expect(interactiveProblems(buttons([]))).toContain("buttons_count");
    expect(
      interactiveProblems(
        buttons(["a", "b", "c", "d"].map((x, i) => ({ id: `ax.b${i}`, title: x }))),
      ),
    ).toContain("buttons_count");
    expect(
      interactiveProblems(
        buttons([{ id: "ax.b0", title: "x".repeat(WHATSAPP_LIMITS.buttonTitle + 1) }]),
      ),
    ).toContain("button_title");
    expect(interactiveProblems(buttons([{ id: "", title: "Approve" }]))).toContain("button_id");
    expect(interactiveProblems(buttons([{ id: "x".repeat(257), title: "Approve" }]))).toContain(
      "button_id",
    );
    expect(
      interactiveProblems(
        buttons([
          { id: "ax.b0", title: "Yes" },
          { id: "ax.b0", title: "No" },
        ]),
      ),
    ).toContain("button_duplicate");
    expect(
      interactiveProblems(
        buttons([
          { id: "ax.b0", title: "Yes" },
          { id: "ax.b1", title: "yes" },
        ]),
      ),
    ).toContain("button_duplicate");
  });

  it("refuses an empty or too long body and a too long footer", () => {
    expect(interactiveProblems(buttons([{ id: "ax.b0", title: "Ok" }], "  "))).toContain(
      "body_empty",
    );
    expect(
      interactiveProblems(
        buttons([{ id: "ax.b0", title: "Ok" }], "x".repeat(WHATSAPP_LIMITS.body + 1)),
      ),
    ).toContain("body_too_long");
    const long: WhatsAppInteractive = {
      ...buttons([{ id: "ax.b0", title: "Ok" }]),
      footer: { text: "x".repeat(WHATSAPP_LIMITS.footer + 1) },
    };
    expect(interactiveProblems(long)).toContain("footer_too_long");
  });

  it("accepts a list of up to ten rows in all", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ id: `ax.b0.${i}`, title: `Row ${i}` }));
    expect(
      interactiveProblems(
        list([
          { title: "Today", rows: rows.slice(0, 5) },
          { title: "Tomorrow", rows: rows.slice(5) },
        ]),
      ),
    ).toEqual([]);
  });

  it("refuses eleven rows, an empty section, untitled sections, duplicate and long rows", () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({ id: `ax.b0.${i}`, title: `Row ${i}` }));
    expect(interactiveProblems(list([{ title: "All", rows }]))).toContain("rows_count");
    expect(interactiveProblems(list([{ title: "None", rows: [] }]))).toContain("rows_count");
    expect(
      interactiveProblems(
        list([
          { title: "", rows: [{ id: "ax.b0.0", title: "A" }] },
          { title: "Two", rows: [{ id: "ax.b0.1", title: "B" }] },
        ]),
      ),
    ).toContain("section_title");
    expect(
      interactiveProblems(
        list([
          { title: "One", rows: [{ id: "ax.b0.0", title: "A" }] },
          { title: "Two", rows: [{ id: "ax.b0.0", title: "B" }] },
        ]),
      ),
    ).toContain("row_duplicate");
    expect(
      interactiveProblems(
        list([
          {
            title: "One",
            rows: [{ id: "ax.b0.0", title: "x".repeat(WHATSAPP_LIMITS.rowTitle + 1) }],
          },
        ]),
      ),
    ).toContain("row_title");
    expect(
      interactiveProblems(
        list([
          {
            title: "One",
            rows: [
              {
                id: "ax.b0.0",
                title: "A",
                description: "x".repeat(WHATSAPP_LIMITS.rowDescription + 1),
              },
            ],
          },
        ]),
      ),
    ).toContain("row_description");
    expect(
      interactiveProblems(list([{ title: "One", rows: [{ id: "ax.b0.0", title: "A" }] }], "")),
    ).toContain("list_button");
    const sections = Array.from({ length: 11 }, (_, i) => ({
      title: `S${i}`,
      rows: [{ id: `ax.b${i}.0`, title: "A" }],
    }));
    expect(interactiveProblems(list(sections))).toContain("sections_count");
  });

  it("every message the channel kit builds passes (the kit and the sender agree)", () => {
    const answer: ChannelAnswer = {
      text: "Here are this week's sessions.",
      blocks: [
        {
          kind: "record_list",
          title: "Sessions",
          items: Array.from({ length: 14 }, (_, i) => ({
            kind: "session",
            id: `ses_${i}`,
            label: `Under-12 training ${i}`,
          })),
        },
        {
          kind: "action",
          label: "Open the schedule",
          action: { kind: "open", record: { kind: "schedule", id: "sch_1", label: "Schedule" } },
        },
      ],
    };
    for (const locale of ["en", "ar", "zh-Hans"]) {
      const form = channelForm("whatsapp", answer, { locale });
      const messages = form.channel === "whatsapp" ? form.messages.map(fromChannelMessage) : [];
      const problems = messages.flatMap((m) =>
        m.kind === "interactive"
          ? interactiveProblems(m.interactive)
          : m.body.length > WHATSAPP_LIMITS.text
            ? ["text_too_long"]
            : [],
      );
      expect(form.channel).toBe("whatsapp");
      expect(messages.some((m) => m.kind === "interactive")).toBe(true);
      expect(problems).toEqual([]);
    }
  });
});

describe("the interactive payload is the Cloud API's own shape", () => {
  it("sends reply buttons with their ids and titles", () => {
    expect(interactivePayload(buttons([{ id: "ax.b0", title: "Approve" }]))).toEqual({
      type: "button",
      body: { text: "Pick one" },
      footer: { text: "Written by Academorix AI" },
      action: { buttons: [{ type: "reply", reply: { id: "ax.b0", title: "Approve" } }] },
    });
  });

  it("sends a list, leaving out an empty section title and a missing description", () => {
    expect(
      interactivePayload(list([{ title: "", rows: [{ id: "ax.b0.0", title: "Maya" }] }], "Choose")),
    ).toEqual({
      type: "list",
      body: { text: "Your sessions" },
      footer: { text: "Written by Academorix AI" },
      action: { button: "Choose", sections: [{ rows: [{ id: "ax.b0.0", title: "Maya" }] }] },
    });
  });

  it("names the reply ids and the words a body offers", () => {
    const l = list([
      {
        title: "Today",
        rows: [
          { id: "ax.b0.0", title: "A" },
          { id: "ax.b0.1", title: "B" },
        ],
      },
    ]);
    expect(interactiveReplyIds(l)).toEqual(["ax.b0.0", "ax.b0.1"]);
    expect(interactiveText(l)).toBe("Your sessions\n• A\n• B");
    expect(interactiveText(buttons([{ id: "ax.b0", title: "Approve" }]))).toBe(
      "Pick one\n[Approve]",
    );
  });

  it("maps the kit's text and interactive messages to provider messages", () => {
    expect(fromChannelMessage({ type: "text", text: { body: "Hi" } })).toEqual({
      kind: "text",
      body: "Hi",
    });
    const i = buttons([{ id: "ax.b0", title: "Ok" }]);
    expect(fromChannelMessage({ type: "interactive", interactive: i })).toEqual({
      kind: "interactive",
      interactive: i,
    });
  });
});

describe("a reply is read only from Meta's reply types", () => {
  it("reads a pressed reply button and a picked list row", () => {
    expect(
      replyOf({
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "ax.b2", title: "Approve" } },
      }),
    ).toEqual({ kind: "button_reply", id: "ax.b2", title: "Approve" });
    expect(
      replyOf({
        type: "interactive",
        interactive: {
          type: "list_reply",
          list_reply: { id: "ax.b0.3", title: "Maya", description: "Under-12" },
        },
      }),
    ).toEqual({ kind: "list_reply", id: "ax.b0.3", title: "Maya" });
  });

  it("reads a template quick-reply only when it carries a payload", () => {
    expect(
      replyOf({ type: "button", button: { payload: "ax.t.answer", text: "Show answer" } }),
    ).toEqual({ kind: "quick_reply", id: "ax.t.answer", title: "Show answer" });
    expect(replyOf({ type: "button", button: { text: "Show answer" } })).toBeNull();
  });

  it("never reads a reply from typed text, even one that looks like a reply id", () => {
    expect(replyOf({ type: "text" })).toBeNull();
    expect(
      replyOf({
        type: "text",
        interactive: { type: "button_reply", button_reply: { id: "ax.b0", title: "Approve" } },
      }),
    ).toBeNull();
  });

  it("drops a reply with no id, an over-long id or a mismatched kind", () => {
    expect(
      replyOf({
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { title: "x" } },
      }),
    ).toBeNull();
    expect(
      replyOf({
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "x".repeat(257), title: "x" } },
      }),
    ).toBeNull();
    expect(
      replyOf({
        type: "interactive",
        interactive: { type: "list_reply", button_reply: { id: "ax.b0", title: "x" } },
      }),
    ).toBeNull();
    expect(replyOf({ type: "interactive", interactive: { type: "nfm_reply" } })).toBeNull();
  });

  it("reads the message a reply answers", () => {
    expect(contextOf({ context: { id: "wamid.abc" } })).toBe("wamid.abc");
    expect(contextOf({})).toBeNull();
    expect(contextOf({ context: { id: "" } })).toBeNull();
  });
});

describe("template parameters", () => {
  it("fold to one line, as Meta requires", () => {
    expect(templateText("a\tb     c")).toBe("a · b c");
    expect(templateText("line one\n\nline two")).toBe("line one · line two");
  });
});
