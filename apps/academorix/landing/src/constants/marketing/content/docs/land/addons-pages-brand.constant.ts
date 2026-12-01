/**
 * The words of four add-on pages about the academy's own name and address, drawn from their boards
 * (`landing-addons-canvas`, `LandAddOn{OwnDomain,WhiteLabel,EmailSender,OwnWhatsApp}P1/P2`): own-domain,
 * white-label, email-sender, whatsapp-number. Their own hero and own signature sections, everything
 * between the hero and "What you need". The shared sections (needs, price by plan, questions,
 * related, the closing band) are built by `./addons-build.constant.ts` for all sixteen pages, so a price is
 * never typed here: the capsule in `base` and the table come from the price book, and the one place
 * a sentence of "What you need" names a price (`brandNeeds`) writes it from the capsule.
 *
 * The drawn academy is the invented Elite Sports Academy; the boards' words are the design lane's
 * (`content/<slug>.json` and the boards). Fictional cast only. An invented academy's own colours are
 * content (`swatches`), not tokens.
 */
import { hasPriceToken } from "../../../prices/tokens.constant";
import type { AddOnNeedsSection, AoHeroBase, Section } from "../../schema";
import { capsuleOf, type AddOnSlug } from "./addons-prices.constant";

/** What `addons-build.ts` hands a page: the shared hero words, capsule and status. */
export type AoHeroWords = Omit<AoHeroBase, "_key">;

const hero = <T extends string>(type: T, base: AoHeroWords) => ({
  ...base,
  _type: type,
  _key: "hero",
});

/* ─── own-domain ──────────────────────────────────────────────────────────────────────────── */

function ownDomain(base: AoHeroWords): Section[] {
  const academy = "Elite Sports Academy";
  return [
    {
      ...hero("aoDomainHero", base),
      note: "Your address on Academorix is on every plan and is not replaced.",
      from: ["elitesports", ".academorix", ".com"],
      to: ["console.", "elitesports", ".ae"],
      checking: "Checking",
      verified: "Verified",
      alt: "An address bar at display size. The address elitesports.academorix.com is selected and retyped as console.elitesports.ae. The lock closes and the status changes from Checking to Verified.",
    },
    {
      _type: "aoDomainThread",
      _key: "thread",
      anchor: "how",
      label: "Set up in three steps",
      title: "Three steps, then it checks itself",
      titleMark: "then it checks itself",
      stepWord: "Step",
      of: "of 03",
      names: ["Add your address", "Add two records", "We check, then it is live"],
      steps: [
        {
          title: "Add your address",
          text: "Switch on Your own domain in Apps, then type the address, such as console.elitesports.ae, and choose console or website.",
        },
        {
          title: "Add two records where you manage your domain",
          text: "A TXT record proves the domain is yours and a CNAME record points it to Academorix. We show both, each with a copy button. They can take up to an hour to show.",
        },
        {
          title: "We check, then the certificate is issued",
          text: "We check by ourselves every 10 minutes for 3 days and tell you in Activity when the address is live. The secure certificate renews by itself.",
        },
      ],
      add: {
        address: "console.elitesports.ae",
        console: "Console",
        website: "Website",
        added: "Added",
        alt: "The Add an address form with console.elitesports.ae typed, the Console choice selected next to Website, and the status Added",
      },
      records: {
        items: [
          { type: "TXT", name: "_academorix.console", value: "academorix-verify=7f3k9q2m" },
          { type: "CNAME", name: "console", value: "tenants.academorix.com" },
        ],
        nameLabel: "Name",
        valueLabel: "Value",
        copy: "Copy",
        notFound: "Not found yet",
        found: "Found",
        alt: "Two DNS records to add where you manage your domain: a TXT record named _academorix.console with the value academorix-verify=7f3k9q2m, and a CNAME record named console pointing to tenants.academorix.com, each with a Copy button and a status that changes from Not found yet to Found",
      },
      check: {
        address: "console.elitesports.ae",
        checking: "Checking",
        verified: "Verified",
        stages: ["Added", "DNS verified", "Certificate issued", "Live"],
        alt: "The status of console.elitesports.ae: Checking, then Verified. The steps Added, DNS verified, Certificate issued and Live are all reached",
      },
      cert: {
        title: "Secure certificate",
        address: "console.elitesports.ae",
        issued: "Issued",
        renews: "Renews by itself",
        alt: "A secure certificate for console.elitesports.ae, issued, and renewing by itself",
      },
    },
    {
      _type: "aoDomainShows",
      _key: "shows",
      anchor: "shows",
      label: "Where it shows",
      title: "Where your address shows",
      lead: "Your console, your family sign-up page and the links in your emails.",
      academy,
      verified: "Verified",
      console: {
        title: "Console",
        text: "Staff sign in and work here",
        address: "console.elitesports.ae",
        heading: "Today",
        rows: [
          { time: "17:00", name: "Under 12 Blue", tone: "ok" },
          { time: "18:00", name: "Under 14 Red", tone: "bad" },
          { time: "19:00", name: "Open training", tone: "warn" },
        ],
        alt: "The address bar console.elitesports.ae, marked Verified, above the console of Elite Sports Academy showing today's sessions",
      },
      signup: {
        title: "Family sign-up",
        text: "Families join your academy here",
        address: "join.elitesports.ae",
        heading: "Join our academy",
        fields: ["Parent or guardian email", "Phone number"],
        button: "Continue",
        alt: "The address bar join.elitesports.ae, marked Verified, above the family sign-up page of Elite Sports Academy",
      },
      email: {
        title: "Emails",
        text: "Links open at your address",
        address: "join.elitesports.ae",
        from: "Elite Sports Academy via Academorix",
        subject: "Finish joining",
        time: "09:10",
        link: "join.elitesports.ae/finish",
        alt: "An email from Elite Sports Academy via Academorix with a link that opens at join.elitesports.ae",
      },
      note: "While people sign in, the bar shows auth.academorix.com for a moment. Then they come back to your address.",
    },
  ];
}

/* ─── white-label ─────────────────────────────────────────────────────────────────────────── */

function whiteLabel(base: AoHeroWords): Section[] {
  return [
    {
      ...hero("aoWhiteHero", base),
      ours: "Academorix",
      academies: [
        {
          name: "Elite Sports Academy",
          look: "Space Grotesk, square corners",
          swatches: ["#0B1F3A", "#13305C", "#1FBFAE", "#F2F7FB"],
        },
        {
          name: "Coral Bay Swim School",
          look: "Fredoka, round corners",
          swatches: ["#F4745B", "#FBE8CB", "#2E150E", "#F89A84"],
        },
        {
          name: "Northfield Athletics",
          look: "Fraunces, soft corners",
          swatches: ["#123D2B", "#1B5A40", "#F1E7C8", "#F5EFDD"],
        },
      ],
      signIn: { line: "Sign in to your academy", field: "Email address", button: "Sign in" },
      alt: "A sign-in page across the whole stage that changes between three invented academies: Elite Sports Academy in navy and teal, Coral Bay Swim School in coral and sand, and Northfield Athletics in forest green and cream. The crest, wordmark, colours, heading font and button shape change together.",
      tabsAlt:
        "Three invented academies on the same product: Elite Sports Academy, navy and teal, Space Grotesk, square corners; Coral Bay Swim School, coral and sand, Fredoka, round corners; Northfield Athletics, forest green and cream, Fraunces, soft corners",
    },
    {
      _type: "aoWhiteWall",
      _key: "wall",
      anchor: "how",
      label: "Powered by Academorix, switched off",
      title: "One switch, every surface",
      titleMark: "every surface",
      lead: "Turn it off once. It goes from the sign-in page, your website, widgets, emails, invoices and certificates.",
      poweredBy: "Powered by Academorix",
      surfaces: {
        school: "Elite Sports Academy",
        place: "Downtown Sports Park",
        invoice: {
          caption: "Invoice",
          tag: "Invoice",
          title: "Your November invoice",
          due: "Due 30 Nov. Pay by card or bank transfer.",
          meta: [
            { label: "Invoice", value: "INV-2041" },
            { label: "Issued", value: "1 Nov" },
            { label: "Team", value: "Under 12 Blue" },
          ],
          lines: [
            { label: "Monthly fee", value: "AED 450.00" },
            { label: "Kit", value: "AED 120.00" },
            { label: "Match day transport", value: "AED 60.00" },
            { label: "Tournament entry", value: "AED 100.00" },
          ],
          total: { label: "Total", value: "AED 730.00" },
          pay: "Pay now",
          options: ["Card", "Bank transfer"],
          foot: "Questions about this invoice? Reply to the email it came with.",
          alt: "The November invoice from Elite Sports Academy, total AED 730.00, first with the Academorix fonts and a Powered by Academorix line, then in the academy's own fonts and colours with no Powered by line",
        },
        signin: {
          caption: "Sign-in page",
          sub: "Sign in to your account",
          field: "Email address",
          button: "Sign in",
          alt: "The sign-in page of Elite Sports Academy, first with the Academorix fonts and a Powered by Academorix line, then in the academy fonts with no Powered by line",
        },
        email: {
          caption: "Email",
          from: "Elite Sports Academy",
          fromVia: "Elite Sports Academy via Academorix",
          subject: "Term 2 timetable",
          time: "09:10",
          title: "Your Term 2 timetable",
          button: "View timetable",
          alt: "An email from Elite Sports Academy, first with the Academorix fonts and a Powered by Academorix line, then in the academy fonts with no Powered by line",
        },
        widget: {
          caption: "Website widget",
          title: "Book a trial",
          days: ["Sun 22", "Mon 23", "Tue 24"],
          times: ["17:00", "18:00"],
          alt: "The Book a trial widget on the website of Elite Sports Academy, first with the Academorix fonts and a Powered by Academorix line, then in the academy fonts with no Powered by line",
        },
        cert: {
          caption: "Certificate",
          title: "Certificate of achievement",
          awarded: "Awarded to",
          team: "Under 12 Blue",
          note: "Term 2 Cup winners",
          role: "Head coach",
          alt: "A certificate for the team Under 12 Blue, first with the Academorix fonts and a Powered by Academorix line, then in the academy fonts with no Powered by line",
        },
      },
      note: "Each surface is numbered in the order it is read and the order it re-skins. The Powered by Academorix line fades out of each one as it changes.",
    },
    {
      _type: "aoWhiteChanges",
      _key: "changes",
      changes: {
        label: "What changes",
        title: "Your name, everywhere families look",
        titleMark: "everywhere families look",
        items: [
          {
            title: "The Powered by Academorix line",
            text: "Hidden on the sign-in page, website, widgets, emails, invoices and certificates.",
          },
          {
            title: "Your own fonts",
            text: "WOFF2 files you have the right to use, for headings and for Arabic. We check every letter, digit and Arabic form before the fonts go live. Barlow stays for body text unless you upload your own.",
          },
          {
            title: "A preview before you save",
            text: "Each place shows with and without Powered by Academorix before families see it.",
          },
        ],
        note: "Admins change the switch and the fonts. Owners buy or remove the add-on.",
      },
      stays: {
        title: "What never changes",
        titleMark: "changes",
        items: [
          { title: "Security emails and legal pages", text: "Keep the Academorix name" },
          { title: "The Assistant's mark", text: "Stays as it is" },
          {
            title: "The app in the stores",
            text: "Keeps the Academorix name. A branded store app is a separate add-on.",
          },
        ],
        why: "Families must know who handles their data.",
        alt: "What always keeps the Academorix name",
      },
    },
  ];
}

/* ─── email-sender ────────────────────────────────────────────────────────────────────────── */

function emailSender(base: AoHeroWords): Section[] {
  return [
    {
      ...hero("aoEmailHero", base),
      inbox: {
        search: "Search mail",
        planned: "Sample",
        folders: [
          { name: "Inbox", count: "12", on: true },
          { name: "Starred" },
          { name: "Sent" },
          { name: "Drafts", count: "2" },
          { name: "Archive" },
        ],
        top: {
          name: "Elite Sports Academy",
          via: "Elite Sports Academy via Academorix",
          viaAddress: "notifications@mail.academorix.com",
          address: "hello@elitesports.ae",
          subject: "Term 2 timetable",
          preview: "Training times for term 2 are ready. Open it to see each group's days.",
          time: "09:10",
        },
        rows: [
          {
            initials: "HM",
            who: "Hana Mahmoud",
            subject: "Pickup on Thursday",
            preview: "Can you take them home after the match? I will be late.",
            time: "08:42",
          },
          {
            initials: "SO",
            org: true,
            who: "School office",
            subject: "Photo day moves to next week",
            preview: "The photographer is ill. We will send the new time soon.",
            time: "Yesterday",
          },
          {
            initials: "RL",
            org: true,
            who: "Riverside Library",
            subject: "Two books are due on Sunday",
            preview: "Return them at the desk or renew them online.",
            time: "Yesterday",
          },
        ],
      },
      alt: "An inbox in a mail app. The top email, Term 2 timetable, shows its sender change from Elite Sports Academy via Academorix, notifications@mail.academorix.com, to Elite Sports Academy with a verified tick and hello@elitesports.ae.",
    },
    {
      _type: "aoEmailProof",
      _key: "proof",
      anchor: "how",
      label: "Records",
      title: "Open any email. See the proof.",
      titleMark: "See the proof.",
      lead: "Every mail app can show who an email is from, who signed it and who sent it. With your own sender, all three are your domain.",
      records: [
        { name: "SPF", text: "Says Academorix may send mail for your sending domain." },
        { name: "DKIM", text: "Signs every email, so it cannot be changed on the way." },
        {
          name: "Return path",
          text: "Where a bounced email goes back to. It stays in your domain.",
        },
      ],
      fine: "You add the records where you manage your domain. We check them every 10 minutes for 3 days and tell you in Activity when they are found. A DMARC record is recommended.",
      mail: {
        subject: "Term 2 timetable",
        planned: "Sample",
        name: "Elite Sports Academy",
        to: "to me",
        time: "09:10",
        rows: [
          {
            label: "from",
            value: "Elite Sports Academy <hello@elitesports.ae>",
            chip: "SPF",
          },
          { label: "to", value: "me" },
          { label: "signed by", value: "mail.elitesports.ae", chip: "DKIM" },
          { label: "mailed by", value: "mail.elitesports.ae", chip: "Return path" },
          { label: "date", value: "Today, 09:10" },
        ],
        brand: "Elite Sports Academy",
        heading: "Term 2 timetable is ready",
        text: "Training times for term 2 are ready. Open the timetable to find your group's days.",
        groups: [
          { name: "Orange belts", when: "Mon and Wed · 17:30", tone: "warn" },
          { name: "Green belts", when: "Tue and Thu · 17:30", tone: "ok" },
          { name: "Red belts", when: "Sat · 10:00", tone: "bad" },
        ],
        button: "See the timetable",
        sent: "Sent from hello@elitesports.ae",
        alt: "One email opened to its header details. From Elite Sports Academy, hello@elitesports.ae. Signed by mail.elitesports.ae. Mailed by mail.elitesports.ae. The three records SPF, DKIM and Return path light up one by one.",
      },
    },
    {
      _type: "aoEmailSafe",
      _key: "safe",
      label: "A safe start",
      title: "A test first, and a safe fallback",
      titleMark: "and a safe fallback",
      lead: "Nothing goes out from your address until a test passes. If a record breaks later, nothing is held back.",
      test: {
        chip: "Before you start",
        title: "Send a test to your own address",
        text: "The test must pass SPF, DKIM and DMARC before you start sending.",
        toLabel: "To",
        to: "mariam@elitesports.ae",
        button: "Send test",
        alt: "A To field with mariam@elitesports.ae and a Send test button",
      },
      fallback: {
        chip: "If a record breaks",
        title: "Mail goes back to the Academorix address",
        text: "Nothing is held back, and owners are told.",
        name: "Elite Sports Academy via Academorix",
        address: "notifications@mail.academorix.com",
        alt: "The sender while a record is broken: Elite Sports Academy via Academorix, notifications@mail.academorix.com",
      },
    },
  ];
}

/* ─── whatsapp-number ─────────────────────────────────────────────────────────────────────── */

function whatsappNumber(base: AoHeroWords): Section[] {
  return [
    {
      ...hero("aoWaHero", base),
      titleMark: base.titleMark || "your name",
      phone: { clock: "9:41", name: "Elite Sports Academy", account: "Business account" },
      days: { before: "Yesterday", today: "Today" },
      earlier: { text: "Training this week is on Tuesday and Thursday at 17:30.", time: "09:10" },
      messages: [
        {
          from: "in",
          text: "U10 Boys training is moved to 17:30 today, in Hall 2.",
          time: "16:05",
        },
        { from: "out", text: "Thank you. We will be there.", time: "16:07" },
        {
          from: "in",
          text: "Reminder: the November invoice is due on Friday. You can pay it in the Academorix app.",
          time: "16:20",
        },
        {
          from: "in",
          text: "Payment received. Thank you.",
          time: "16:22",
          receipt: { title: "Receipt 1042", text: "November fees", amount: "AED 400.00" },
        },
      ],
      alt: "A WhatsApp chat from Elite Sports Academy, with a business tick. Messages arrive one at a time: U10 Boys training moved to 17:30, a reminder that the November invoice is due, and a payment receipt.",
    },
    {
      _type: "aoWaTemplates",
      _key: "templates",
      anchor: "how",
      label: "Templates",
      title: "From draft to approved",
      titleMark: "to approved",
      lead: "Messages the academy starts use a template that WhatsApp has approved. You write it, we send it to be checked, and you see where it stands. Coaches then use it in messages.",
      lanes: [
        { name: "Draft", text: "You write it" },
        { name: "With WhatsApp for approval", text: "WhatsApp checks it" },
        { name: "Approved", text: "Ready to send" },
      ],
      states: { draft: "Draft", review: "In review", approved: "Approved" },
      cards: [
        { name: "Session moved", kind: "Utility", languages: "English, Arabic", ends: 2 },
        { name: "Invoice reminder", kind: "Utility", languages: "English, Arabic", ends: 2 },
        { name: "Payment receipt", kind: "Utility", languages: "English, Arabic", ends: 2 },
        { name: "Trial booked", kind: "Utility", languages: "English, Arabic", ends: 1 },
        { name: "Holiday camp offer", kind: "Marketing", languages: "English", ends: 0 },
      ],
      caption: "Example templates, drawn to show how a template moves from draft to approved.",
      rules: [
        {
          title: "Only families who said yes",
          text: "Families choose WhatsApp in their notifications. Everyone else keeps getting push or email.",
        },
        {
          title: "STOP means stop",
          text: "Replying STOP stops every WhatsApp from the academy until the person sends START.",
        },
        {
          title: "Marketing is for adults",
          text: "Marketing goes only to adults who said yes, never to athletes under 18.",
        },
      ],
      alt: "Example message templates in three lanes: Draft, With WhatsApp for approval, and Approved. Session moved, Invoice reminder and Payment receipt are approved. Trial booked is with WhatsApp. Holiday camp offer is a draft.",
    },
  ];
}

/** The pages of this group: their own hero and signature sections (before "What you need"). */
export const OWN_PAGES_BRAND: Partial<Record<AddOnSlug, (base: AoHeroWords) => Section[]>> = {
  "own-domain": ownDomain,
  "white-label": whiteLabel,
  "email-sender": emailSender,
  "whatsapp-number": whatsappNumber,
};

/* ─── what you need, and the closing band ─────────────────────────────────────────────────── */

/** The sentence of the plan box, written from the price book's capsule (never a typed price). */
function planText(slug: AddOnSlug): string {
  const c = capsuleOf(slug);
  return [`${c.lead} ${c.leadNote}`, ...c.lines].join(". ") + ".";
}

/** The set-up price line of the capsule ("Set-up AED 399.00 once"), when the add-on has one. */
const setupLine = (slug: AddOnSlug) => capsuleOf(slug).lines.find((l) => l.startsWith("Set-up"));

/** Own WhatsApp number: the steps after "Add it in Apps" (the first is written with its set-up price). */
const WA_STEPS = [
  {
    title: "Send your business details",
    text: "Your legal name, trade licence, website and the display name you want families to see. The name has to match your business.",
  },
  {
    title: "Wait for the checks, then go live",
    text: "WhatsApp checks the business and the name. We switch your messages over at a quiet hour and tell you. Until then, messages keep going from Academorix's number.",
  },
];

/** Own WhatsApp number: who can do what. */
const WA_WHO: NonNullable<AddOnNeedsSection["third"]> = {
  title: "Who can do what",
  rows: [
    { what: "Switch the sending number", who: "Owners only" },
    { what: "Fill in the request and templates", who: "Owners and admins" },
    { what: "Send a message", who: "Coaches use approved templates in messages" },
    { what: "Safety messages", who: "Push and email first, and never counted" },
  ],
};

/**
 * The boxes of "What you need" for this group: the plan sentence always from the price book; own
 * domain draws its three steps in its own section, so its box holds the plan and what you bring;
 * the add-ons of the content files that quote a price in a step get a step that says where the
 * price shows instead.
 *
 * @param slug - The add-on page.
 * @param needs - The shared "What you need" section of the page.
 * @param coming - The page is Coming: Own WhatsApp number then says what happens when it opens,
 *   with no step that switches it on (ACA-2971).
 * @returns The section as this group draws it.
 */
export function brandNeeds(
  slug: AddOnSlug,
  needs: AddOnNeedsSection,
  coming = false,
): AddOnNeedsSection {
  if (!OWN_PAGES_BRAND[slug]) return needs;
  const out: AddOnNeedsSection = { ...needs, plan: { ...needs.plan, text: planText(slug) } };
  if (slug === "own-domain") {
    delete out.steps;
    out.title = "Four things before you start";
    out.titleMark = "before you start";
    return out;
  }
  if (slug === "whatsapp-number" && coming) {
    // Coming (production has no WhatsApp number yet, ACA-2971): it stays listed with its price, but
    // nothing switches it on, so the steps say what happens when it opens, without "Add it in Apps".
    out.plan = { ...out.plan, text: `${planText(slug)} Nothing is charged before it opens.` };
    out.steps = { title: "When it opens", items: WA_STEPS };
    out.third = WA_WHO;
    return out;
  }
  if (slug === "whatsapp-number") {
    const setup = setupLine(slug);
    out.title = "Three things before you ask";
    out.titleMark = "before you ask";
    out.steps = {
      title: "Set up in three steps",
      items: [
        {
          title: "Add it in Apps",
          text: `The owner switches on Own WhatsApp number.${setup ? ` ${setup}.` : ""}`,
        },
        ...WA_STEPS,
      ],
    };
    out.third = WA_WHO;
    return out;
  }
  // white-label and email-sender: the first step quoted a price; say where it shows instead.
  if (out.steps)
    out.steps = {
      ...out.steps,
      items: out.steps.items.map((it, i) =>
        i === 0 && hasPriceToken(it.text)
          ? {
              ...it,
              text: "Switch it on in Apps. The price for your plan shows there. Where your plan includes it, it is already switched on.",
            }
          : it,
      ),
    };
  return out;
}

/** The closing band of a page whose content file has none. */
export const BRAND_CLOSING: Partial<
  Record<AddOnSlug, { headline: string; emphasis?: string; text: string }>
> = {
  "whatsapp-number": {
    headline: "Your name at the top.",
    emphasis: "at the top.",
    text: "Book a demo and we show you the set-up on a practice academy.",
  },
  // Canvas v4 (16 Nov): every add-on page ends related add-ons, lime slab, footer. These pages had no
  // closing words in their content file; the boards' slabs carry the hero's words (Background check)
  // or the words below. Every add-on is Live (owner, 16 Nov), so no "when it is ready", except the Ads
  // connector, off sale since 28 Nov (CTO): while it is Coming the build replaces this band's text.
  "ads-connector": {
    headline: "Report trials, only with a yes.",
    emphasis: "only with a yes.",
    text: "Book a demo and we show you the set-up on a practice academy.",
  },
  "background-check": {
    headline: "Checked before the first session.",
    emphasis: "the first session.",
    text: "Order a check for a coach or staff member from their profile and keep the outcome with their credentials.",
  },
  "store-app": {
    headline: "Your name, in the stores.",
    emphasis: "in the stores.",
    text: "Book a demo and we show you the set-up on a practice academy.",
  },
  "showcase-studio": {
    headline: "Your players, with a yes.",
    emphasis: "with a yes.",
    text: "Book a demo to see Showcase studio on the practice academy today.",
  },
  shop: {
    headline: "Kit orders, sorted.",
    emphasis: "sorted.",
    text: "Book a demo to see Shop on the practice academy today.",
  },
  workforce: {
    headline: "The week, staffed.",
    emphasis: "staffed.",
    text: "Staff tasks and checklists and the duty rota, in one place for your team.",
  },
};
