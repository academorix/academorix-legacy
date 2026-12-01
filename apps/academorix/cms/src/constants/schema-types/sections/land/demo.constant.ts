/**
 * The "demo" area (`/demo`) — mirrors `apps/academorix/landing/src/constants/marketing/content/schema/land/demo.constant.ts` field
 * for field. `demoBookingCopy` is the optional `booking` field of the existing `demoBooking`
 * section (`../core.constant.ts`), the words around the coded demo request form; `demoCall` (ACA-2344) is
 * the one section type the area adds: how the 30 minutes of the call are spent.
 *
 * Tokens the site fills: `{name}` (the visitor's first name), `{email}` (the address they typed),
 * `{academy}`, `{address}` (our contact address from Site settings → Contact) and `{reference}`
 * (the request's short reference, shown only when the server returns it).
 */
import {
  defineSection,
  num,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
} from "#constants/schema-types/helpers.constant";

const TOKENS =
  "Tokens filled by the site: {name}, {email}, {academy}, {address} (our contact address), {reference}.";

const failure = (name: string, title: string, aside: boolean) =>
  obj(
    name,
    [
      str("lead", { required: true, description: "Bold start of the alert." }),
      text("body", { required: true, rows: 2, description: TOKENS }),
      str("action", { required: true, description: "The action's label." }),
      ...(aside ? [str("aside", { description: "A short line beside the action." })] : []),
      text("fine", { required: true, rows: 2, description: "The line under the action." }),
    ],
    { required: true, title },
  );

/** The optional `booking` field of `demoBooking`. */
export const demoBookingCopy = obj(
  "booking",
  [
    obj(
      "picker",
      [
        str("done", { required: true, description: '"Done": closes the phone sheet.' }),
        str("clear", { required: true, description: '"Clear": empties the sports.' }),
        str("selected", { required: true, description: '"{count} selected".' }),
        str("remove", {
          required: true,
          description: '"Remove {label}": a chip\'s remove button.',
        }),
        str("close", { required: true, description: '"Close": the sheet\'s close button.' }),
        str("search", {
          required: true,
          description: '"Search": the search field of a list longer than 7 options (sports).',
        }),
        str("noMatches", {
          required: true,
          description: '"No matches for "{query}"": {query} is what was typed.',
        }),
        str("clearSearch", { required: true, description: '"Clear search".' }),
      ],
      {
        required: true,
        title: "Pickers",
        description: "The small words of the country and sports pickers.",
      },
    ),
    str("nextTitle", { required: true, title: "What happens next (heading)" }),
    strList("next", {
      required: true,
      title: "What happens next",
      description: "The same three steps as the acknowledgement email.",
    }),
    obj(
      "time",
      [
        str("label", {
          required: true,
          description: '"Best time for a call, your time (optional)".',
        }),
        {
          name: "options",
          type: "array",
          title: "Options",
          description:
            "Ids must stay morning, afternoon, evening (what the form endpoint accepts).",
          of: [
            {
              type: "object",
              name: "demoTimeOption",
              fields: [str("id", { required: true }), str("label", { required: true })],
            },
          ],
        },
      ],
      {
        title: "Preferred time",
        description: "The optional preferred-time picker. Left empty, the form draws no picker.",
      },
    ),
    obj(
      "marketing",
      [
        str("label", {
          required: true,
          description: '"Email me Academorix news and tips now and then (optional)".',
        }),
        str("hint", { required: true, description: '"You can unsubscribe at any time."' }),
      ],
      {
        title: "Marketing opt-in",
        description:
          "The optional box under the consent, unticked by default. Left empty, it is not drawn.",
      },
    ),
    str("trialPrompt", { required: true, description: '"Rather try it yourself first?"' }),
    typed("trial", "linkRef", {
      required: true,
      description: "The free trial link (href console:/sign-up).",
    }),
    str("formTitle", { required: true, description: '"Tell us about your academy".' }),
    str("consentName", {
      required: true,
      description: "The consent box's name in the error summary.",
    }),
    text("privacy", {
      required: true,
      rows: 2,
      description: "The line under the form; {link} is replaced by the privacy link.",
    }),
    typed("privacyLink", "linkRef", { required: true }),
    str("flag", { required: true, description: "Accessible name of the hosting flag (Qatar)." }),
    obj(
      "done",
      [
        str("chip", { required: true }),
        str("reference", { required: true }),
        str("title", { required: true, description: "The name is painted on the lime slab." }),
        text("body", { required: true, rows: 2, description: TOKENS }),
        typed("primary", "linkRef", { required: true }),
        typed("more", "linkRef", { required: true }),
        text("help", { required: true, rows: 2, description: TOKENS }),
        text("helpNoReference", { required: true, rows: 2, description: TOKENS }),
        obj(
          "ack",
          [
            str("from", { required: true }),
            str("subject", { required: true }),
            str("to", {
              required: true,
              description: `${TOKENS} {date}: when the request was sent, in the page's language.`,
            }),
            str("eyebrow", { required: true }),
            str("title", { required: true }),
            str("intro", { required: true }),
            str("reference", { required: true }),
            text("reply", { required: true, rows: 2 }),
            text("reason", { required: true, rows: 2 }),
            text("alt", { required: true, rows: 2, description: TOKENS }),
            text("caption", { required: true, rows: 2 }),
          ],
          {
            required: true,
            title: "Acknowledgement email",
            description:
              "The email as it lands (@academorix/emails lead-acknowledged); keep it in step with the template.",
          },
        ),
      ],
      { required: true, title: "Done state" },
    ),
    obj(
      "failed",
      [
        str("kept", { required: true }),
        obj("keptLabels", [str("academy", { required: true }), str("sports", { required: true })], {
          required: true,
          title: "Kept answers: short labels",
          description:
            'Short labels of the kept answers ("Academy", "Sports"); name and email keep the form\'s labels.',
        }),
        str("edit", { required: true }),
        failure("retry", "Not sent: try again", true),
        obj(
          "offline",
          [str("lead", { required: true }), text("body", { required: true, rows: 2 })],
          { required: true, title: "Offline" },
        ),
        failure("wait", "Too many requests: wait", false),
        failure("mail", "Form switched off: email us", false),
      ],
      { required: true, title: "When a request does not go through" },
    ),
  ],
  {
    title: "Around the form (2026-11 design)",
    description:
      "Next steps, the done state and the failed states. Field labels and messages are Site settings → Forms.",
  },
);

/** `demoCall`: the title and lede beside a bar split by minutes and one column per part. */
export const demoCall = defineSection(
  "demoCall",
  "Demo: on the call (minutes bar)",
  [
    str("unit", {
      required: true,
      description:
        'The minutes above a part: "{minutes} min". {total} is the whole call (for "5 of 30").',
    }),
    str("barPart", {
      required: true,
      description:
        'One part as the bar\'s accessible name says it: "{minutes} minutes: {title}" ({total} too). The parts are joined as a list.',
    }),
    objList(
      "parts",
      "demoCallPart",
      [
        num("minutes", {
          required: true,
          integer: true,
          min: 1,
          max: 120,
          description:
            "Whole minutes. The parts add up to the call's length; each sets its share of the bar.",
        }),
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
      ],
      {
        required: true,
        min: 2,
        max: 4,
        description:
          "In the order of the call. Never numbered: the minutes are the information. The split is a promise; the owner confirms it.",
        preview: { select: { title: "title", subtitle: "minutes" } },
      },
    ),
  ],
  { requireTitle: true },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [demoCall];
