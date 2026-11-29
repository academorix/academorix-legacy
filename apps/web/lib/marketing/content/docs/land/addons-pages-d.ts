/**
 * The words of the four add-on pages that are drawn from their own boards in this group
 * (developer-api, live-streaming, ads-connector, background-check): their own hero and their own
 * signature sections, everything between the hero and "What you need". The shared sections (needs,
 * price by plan, questions, related, the closing band) are built by `./addons-build.ts` for all
 * sixteen pages, so a price never appears here: the capsule in `base` and the table come from the
 * price book.
 *
 * Words come from the design lane's content files (`landing-addons-canvas/content/<slug>.json`) and
 * from the boards `LandAddOn<Name>P1` where the board draws a frame the file does not hold (the
 * editor, the key list, the gate, the credentials table). Fictional cast only; every reference
 * and key is masked.
 */
import type { AoCredCell, AoHeroBase, Section } from "../../schema";

/** What `addons-build.ts` hands a page: the shared hero words, capsule and status. */
export type AoHeroWords = Omit<AoHeroBase, "_key">;

/** Spread `base` (minus its slug type) into the page's own hero. */
const hero = <T extends string>(type: T, base: AoHeroWords) => ({
  ...base,
  _type: type,
  _key: "hero",
});

/* ─── developer-api ───────────────────────────────────────────────────────────────────────── */

function developerApi(base: AoHeroWords): Section[] {
  return [
    {
      ...hero("aoDevApiHero", base),
      window: {
        tab: "athlete.http",
        path: "Developer API",
        send: "Send",
        request: [
          { verb: "GET", text: "/people/athletes/ath_7KQ2M9" },
          { key: "Authorization:", text: "Bearer amx_••••3f9a" },
          { key: "Accept:", text: "application/json" },
        ],
        responseLabel: "Response",
        status: "200 OK",
        ms: 88,
        msUnit: "ms",
        body: [
          "{",
          '  "id": "ath_7KQ2M9",',
          '  "firstName": "•••• personal",',
          '  "dateOfBirth": "•••• personal",',
          '  "status": "active",',
          '  "medicalNotes": null',
          "}",
        ],
        never: "never sent to a key",
        hookLabel: "Webhook",
        event: "attendance.submitted",
        from: "Academorix",
        fromNote: "signed event",
        system: "Your system",
        host: "sync.elite-office.example",
        answer: "200 in 140 ms",
        log: [
          { time: "16:40", event: "invoice.paid", result: "retrying, 3 of 8" },
          { time: "16:31", event: "attendance.submitted", result: "200 in 140 ms" },
          { time: "12 Nov", event: "athlete.registered", result: "failed, 8 of 8" },
        ],
      },
      alt: "A code editor and a terminal. A request for one athlete is typed with a masked key, the answer streams in with personal values masked, and a webhook event travels along a line to a box labelled Your system, which answers 200 in 140 milliseconds",
    },
    {
      _type: "aoDevApiKeys",
      _key: "keys",
      anchor: "keys",
      label: "Keys",
      title: "Keys that reach only what you pick",
      titleMark: "only what you pick",
      body: "Name each key, choose none, read or read and write for each area, and limit it to one branch or the whole academy. It is shown once.",
      points: [
        "A key never reaches more than you can do yourself",
        "Only people who can change academy settings make keys",
      ],
      levels: ["None", "Read", "Read and write"],
      keys: {
        title: "API keys",
        create: "Create key",
        items: [
          {
            name: "Website sync",
            value: "amx_••••3f9a",
            state: { text: "Active", tone: "ok" },
            access: "Athletes: read · whole academy",
            lastUsed: "Last used 2 min ago",
            selected: true,
          },
          {
            name: "Attendance export",
            value: "amx_••••8c21",
            state: { text: "Expires in 9 days", tone: "warn" },
            access: "Attendance: read · Downtown Sports Park",
            lastUsed: "Last used today 06:00",
          },
          {
            name: "Finance export",
            value: "amx_••••d407",
            state: { text: "Expired", tone: "none" },
            access: "Invoices: read · whole academy",
            lastUsed: "Last used 10 Nov",
          },
        ],
        made: {
          title: "Key created",
          name: "Calendar feed",
          value: "amx_••••••••••7b2e",
          copy: "Copy",
          area: "Athletes and teams",
          note: "Copy it now. It won't be shown again.",
        },
      },
      calls: {
        title: "What this key can call",
        chip: "Website sync · amx_••••3f9a",
        columns: {
          method: "Method",
          endpoint: "Endpoint",
          needs: "Needs",
          key: "This key",
        },
        rows: [
          {
            method: "GET",
            path: "/people/athletes",
            needs: "Athletes and teams, read",
            key: { text: "Allowed", tone: "ok" },
          },
          {
            method: "GET",
            path: "/people/athletes/{id}",
            needs: "Athletes and teams, read",
            key: { text: "Allowed", tone: "ok" },
          },
          {
            method: "PATCH",
            write: true,
            path: "/people/athletes/{id}",
            needs: "Athletes and teams, read and write",
            key: { text: "403 Refused", tone: "bad" },
          },
          {
            method: "GET",
            path: "/attendance/registers",
            needs: "Schedule and attendance, read",
            key: { text: "Not in this key", tone: "none" },
          },
          {
            method: "GET",
            path: "/commerce/admin/invoices/{id}/payments",
            needs: "Invoices and payments, read",
            key: { text: "Not in this key", tone: "none" },
          },
        ],
        setTitle: "What Website sync is set to",
        scopes: [
          { area: "Athletes and teams", level: 1 },
          { area: "Schedule and attendance", level: 0 },
          { area: "Invoices and payments", level: 0 },
        ],
        notice:
          "Never more than you can do yourself. Medical, safeguarding, messages, pay and bank details are never offered to a key.",
      },
      alt: "The API keys list: Website sync, key ending 3f9a, athletes read for the whole academy, used 2 minutes ago, active; Attendance export ending 8c21, expires in 9 days; Finance export ending d407, expired. Below it, a new key named Calendar feed created with read access, its value masked as amx then dots then 7b2e, and a notice that it is shown once",
      callsAlt:
        "The endpoints that the Website sync key can call, and what it is set to: read for athletes and teams, none for schedule and invoices. GET people athletes and GET one athlete are allowed. PATCH one athlete is refused with 403 because the key only reads. GET attendance registers and GET invoice payments are not in this key. A notice says a key never reaches more than you can do yourself",
    },
    {
      _type: "aoDevApiWebhooks",
      _key: "webhooks",
      anchor: "webhooks",
      label: "Webhooks",
      title: "Webhooks that retry and say why they failed",
      titleMark: "and say why they failed",
      body: "Send events such as invoice.paid or attendance.submitted to your own address over HTTPS. Every delivery is signed.",
      columns: { event: "Event", attempts: "8 attempts over 24 hours", state: "State" },
      rows: [
        {
          event: "invoice.paid",
          meta: "16:40 · http_500",
          attempts: ["warn", "warn", "warn", "none", "none", "none", "none", "none"],
          state: { text: "Retrying · 3 of 8", tone: "warn" },
        },
        {
          event: "attendance.submitted",
          meta: "16:31 · 200 in 140 ms",
          attempts: ["ok", "none", "none", "none", "none", "none", "none", "none"],
          state: { text: "Delivered", tone: "ok" },
        },
        {
          event: "athlete.registered",
          meta: "12 Nov 09:12 · timeout",
          attempts: ["bad", "bad", "bad", "bad", "bad", "bad", "bad", "bad"],
          state: { text: "Failed · 8 of 8", tone: "bad" },
          replay: "Replay",
        },
      ],
      stats: [
        { big: "8", text: "Failed deliveries retry 8 times over 24 hours" },
        { big: "30", text: "Deliveries are kept 30 days, and you can replay one" },
        { big: "Signed", text: "Every delivery is signed. Sent over HTTPS only" },
      ],
      alt: "Three webhook deliveries to sync.elite-office.example, each shown as eight attempts: invoice.paid retrying, 3 of 8, after http_500; attendance.submitted delivered on the first attempt, 200 in 140 milliseconds; athlete.registered failed, 8 of 8, after a timeout, with a Replay button",
    },
    {
      _type: "aoDevApiRequests",
      _key: "requests",
      anchor: "requests",
      label: "Requests",
      title: "See every request, never the private fields",
      titleMark: "never the private fields",
      body: "The request log shows the time, the key, the answer and how long it took. Personal values stay masked.",
      points: [
        "Opening a log is recorded in the audit log",
        "You get an alert at 80% and 100% of your requests. Keys never stop for use",
      ],
      log: {
        title: "Requests",
        count: "3 of 1,284 in the last 24 hours",
        columns: { time: "Time", request: "Request", answer: "Answer", took: "Took" },
        rows: [
          {
            time: "16:42:08",
            request: "GET /people/athletes/ath_7KQ2M9",
            key: "Website sync",
            answer: { text: "200 OK", tone: "ok" },
            took: "88 ms",
          },
          {
            time: "16:30:12",
            request: "PATCH /people/athletes/ath_3PX8L1",
            key: "Website sync, read-only key",
            answer: { text: "403 Refused", tone: "bad" },
            took: "21 ms",
          },
          {
            time: "15:58:03",
            request: "GET /commerce/admin/invoices/inv_9TR2/payments",
            key: "Finance export, expired 10 Nov",
            answer: { text: "401 Expired", tone: "warn" },
            took: "12 ms",
          },
        ],
      },
      answer: {
        title: "The answer",
        lines: [
          '"id": "ath_7KQ2M9",',
          '"firstName": "•••• personal",',
          '"dateOfBirth": "•••• personal",',
          '"status": "active",',
          '"medicalNotes": null',
        ],
        note: "never sent to a key",
      },
      meter: {
        title: "Requests this month",
        big: "61,240",
        text: "of 100,000 included on Business · resets 1 Dec",
        marks: ["80%", "100%"],
        note: "Alerts at 80% and 100%. Keys never stop for use.",
        percent: 61,
      },
      logAlt:
        "The request log, 3 of 1,284 in the last 24 hours: GET one athlete answered 200 OK in 88 milliseconds for the Website sync key; PATCH one athlete answered 403 Refused for the same read-only key; GET invoice payments answered 401 Expired for the Finance export key, expired 10 Nov",
      answerAlt:
        "The answer to the first request: id ath_7KQ2M9, first name and date of birth masked as personal, status active, medical notes null, never sent to a key",
      meterAlt:
        "The usage meter: 61,240 of 100,000 requests included this month, resets 1 Dec, with marks at 80 and 100 percent where an alert is sent",
    },
  ];
}

/* ─── live-streaming ──────────────────────────────────────────────────────────────────────── */

function liveStreaming(base: AoHeroWords): Section[] {
  return [
    {
      ...hero("aoLiveHero", base),
      player: {
        status: "Preview",
        title: "U12 Girls v Harbour Juniors",
        views: { count: 42, label: "families, example" },
        time: "27:30",
        total: "38:12",
        chip: "Replay",
        play: "Play",
      },
      rail: {
        title: "Families only",
        sub: "U12 Girls families and staff",
        messages: [
          {
            initials: "FA",
            name: "Fatima",
            role: "Guardian",
            text: "What a save from the keeper.",
          },
          {
            initials: "GU",
            name: "A guardian",
            role: "Guardian",
            text: "Go girls, we can see every pass.",
          },
          {
            initials: "OH",
            name: "Omar Haddad",
            role: "Coach",
            text: "Thank you all for coming today.",
          },
          {
            initials: "GU",
            name: "A guardian",
            role: "",
            text: "Text me the photos on my number",
            held: "Held: contact details",
          },
        ],
        placeholder: "Write to the families",
        reactions: ["Heart", "Thumbs up", "Star"],
      },
      caption: "A drawing of the view, for an example academy.",
      alt: "A video player showing a preview of U12 Girls v Harbour Juniors. A Preview status pulses, an example count of families ticks up to 42, and the replay scrubber fills to 27:30 of 38:12.",
      railAlt:
        "The families-only rail beside the player: a guardian writes that it is a great save by the keeper, another message is held for a moderator because it carries contact details, and reaction buttons sit below.",
    },
    {
      _type: "aoLiveWatch",
      _key: "watch",
      anchor: "watch",
      label: "Who can watch",
      title: "Only this team's families",
      titleMark: "families",
      body: "The families and staff of the team, in the app. Nobody else. Before the stream starts, the coach confirms the camera avoids any child whose guardian has not said yes to video.",
      facts: [
        {
          icon: "streams",
          title: "Streams",
          text: "The team's families and staff",
        },
        {
          icon: "replays",
          title: "Replays",
          text: "The same people, until the day shown",
        },
        {
          icon: "comments",
          title: "Comments",
          text: "Held for a moderator when they carry contact details",
        },
        {
          icon: "report",
          title: "After a child-safety report",
          text: "The stream is paused for review by the safeguarding lead",
        },
      ],
      gate: {
        title: "Who gets through the gate",
        caption: "Streams and replays",
        rows: [
          {
            who: "families",
            people: ["FA", "RA", "+9"],
            title: "Families of U12 Girls",
            sub: "In the family app",
            allowed: true,
            state: "Can watch",
          },
          {
            who: "staff",
            people: ["OH", "SK"],
            title: "Staff of U12 Girls",
            sub: "Coaches and the moderator",
            allowed: true,
            state: "Can watch",
          },
          {
            who: "everyone",
            people: [],
            title: "Everyone else",
            sub: "Other teams' families, other academies, the public",
            allowed: false,
            state: "Cannot watch",
          },
        ],
      },
      alt: "A gate with three rows. Families of U12 Girls can watch. Staff of U12 Girls, the coaches and the moderator, can watch. Everyone else, such as other teams' families, other academies and the public, cannot watch.",
    },
    {
      _type: "aoLiveReplays",
      _key: "replays",
      anchor: "replays",
      label: "Replays",
      title: "Replays, kept for a set time",
      titleMark: "kept for a set time",
      body: "When a stream ends, the replay is kept for the days you set, then deleted. Each replay shows the day it goes.",
      shelf: { region: "Replays", previous: "Previous replays", next: "Next replays" },
      cards: [
        {
          title: "U12 Girls match",
          when: "Wed 11 Nov",
          note: "Deleted on 18 Nov",
          length: "1 h 04 min",
          badge: "Replay",
          thumb: "pitch",
          progress: 60,
          alt: "Replay thumbnail of a girls football match, kept until 18 November",
        },
        {
          title: "U10 Boys training",
          when: "Fri 13 Nov",
          note: "Deleted on 20 Nov",
          length: "48 min",
          badge: "Replay",
          thumb: "training",
          progress: 22,
          alt: "Replay thumbnail of a boys training session, kept until 20 November",
        },
        {
          title: "Swim gala, heats",
          when: "Sun 8 Nov",
          note: "Kept while it is in review",
          length: "1 h 12 min",
          badge: "In review",
          review: true,
          thumb: "pool",
          progress: 0,
          alt: "Replay thumbnail of a swim gala, paused for review",
        },
        {
          title: "U14 Girls match",
          when: "Thu 12 Nov",
          note: "Deleted on 19 Nov",
          length: "50 min",
          badge: "Replay",
          thumb: "pitch",
          progress: 40,
          alt: "Replay thumbnail of a girls football match, kept until 19 November",
        },
      ],
      note: "A stream paused for review keeps its replay until the review ends. If a guardian withdraws video consent, the replays their child is in are deleted within a day.",
    },
  ];
}

/* ─── ads-connector ───────────────────────────────────────────────────────────────────────── */

/**
 * Boards LandAddOnAdsConnectorV2P1 to P3 (29 Nov). Boost on Meta from the academy's own ad account.
 * Meta only (CTO 29 Nov): Google Ads and TikTok are drawn as Coming, and no other channel is named.
 * The add-on is off sale, so the page is Coming (the price book's state wins over every record):
 * the words say how a boost works and carry no price, no amount and nothing to buy.
 */
function adsConnector(base: AoHeroWords): Section[] {
  return [
    {
      ...hero("aoAdsHero", base),
      boost: {
        title: "New boost",
        crumb: "Marketing · Ads · Meta",
        steps: ["What to promote", "Picture", "Audience", "Budget and dates", "Check and approve"],
        current: 2,
        question: "Who should see it?",
        area: {
          title: "Near Marina, within 8 km",
          note: "From the venue's address. Never a family's home.",
        },
        lock: {
          title: "Never people under 18",
          note: "Fixed for every boost. The audience starts at 18. It isn't an option.",
          chip: "Can't be changed",
        },
        ad: {
          academy: "Elite Sports Academy",
          sponsored: "Sponsored",
          text: "Meet our coaches and try every programme. Free, 09:00 to 13:00.",
          host: "elitesports.academorix.com",
          headline: "Open day at Marina, Sat 13 Dec",
          cta: "Sign up",
        },
        caption:
          "Boost an open day. Under 18 is never an option, and a second member approves the spend.",
      },
      alt: "The New boost drawer at its audience step: the advert is shown near the Marina venue, within 8 km, and a locked row says it is never shown to people under 18. Beside it, the advert's preview for Elite Sports Academy: an open day at Marina on Saturday 13 December, with a Sign up button.",
    },
    {
      _type: "aoAdsSteps",
      _key: "steps",
      anchor: "how",
      label: "How a boost works",
      title: "Four steps, then a second member approves",
      titleMark: "a second member approves",
      steps: [
        {
          title: "Connect your own ad account",
          text: "You sign in on Meta's own page and choose your academy's Business ad account. Your academy pays Meta directly.",
        },
        {
          title: "Choose what to promote",
          text: "A trial offer, an event, an open day or a post from your feed, with your own words and picture.",
        },
        {
          title: "Pictures pass a consent check",
          text: "A child appears in an ad only if their photo consent covers advertising. An ad never carries a child's name.",
        },
        {
          title: "Approve, then see results",
          text: "A member who did not make the boost approves its spend. Reach, clicks and sign-ups come back as totals.",
        },
      ],
      connect: {
        name: "Meta",
        sub: "Facebook and Instagram",
        chip: "Connected",
        line: "Ad account Elite Sports Academy · ending 4821",
      },
      promote: {
        question: "What do you want to promote?",
        options: ["Trial offer", "Event", "Open day", "Post"],
      },
      consent: {
        title: "Photo consent check",
        rows: [
          { name: "Maya", state: "Covers ads", ok: true },
          { name: "Layla", state: "Covers ads", ok: true },
          { name: "Hana", state: "Doesn't cover ads", ok: false },
        ],
      },
      results: {
        name: "Holiday camp trial week",
        chip: "Running",
        stats: [
          { label: "Reach", value: "9,840" },
          { label: "Clicks", value: "312" },
          { label: "Sign-ups", value: "11" },
        ],
      },
    },
    {
      _type: "aoAdsChannels",
      _key: "channels",
      anchor: "channels",
      label: "Works with",
      title: "Meta today, on Facebook and Instagram",
      titleMark: "Facebook and Instagram",
      meta: {
        name: "Meta",
        text: "Boosts on Facebook and Instagram, from your own ad account",
        note: "Works with Meta. Not endorsed by Meta.",
      },
      others: {
        title: "Other channels",
        items: [
          { name: "Google Ads", chip: "Coming" },
          { name: "TikTok", chip: "Coming" },
        ],
        note: "Boost runs on Meta first. The other channels open on this page when they are ready.",
      },
    },
    {
      _type: "aoAdsMoney",
      _key: "money",
      anchor: "money",
      label: "Your money",
      title: "Your ad account, your spend",
      titleMark: "your spend",
      body: "We help you promote. Every boost is paid to Meta by your academy, at the budget a second member approves.",
      academy: { title: "Your academy", text: "Elite Sports Academy" },
      lines: [
        {
          title: "Ad spend",
          text: "From your own Meta ad account, at the budget that is approved",
        },
        { title: "The add-on", text: "On your Academorix billing, from the day it opens" },
      ],
      payee: { title: "Meta", text: "Charges your ad account" },
      never: { title: "Academorix", text: "Never holds ad money" },
      alt: "Your academy pays two things apart: ad spend goes from its own Meta ad account to Meta, and the add-on goes on its Academorix billing. Academorix never holds ad money.",
    },
    {
      _type: "aoAdsLeaves",
      _key: "leaves",
      anchor: "leaves",
      label: "What leaves",
      title: "What leaves, and what never does",
      titleMark: "what never does",
      body: "When a family books a trial, the booking is reported to your ad account only for an adult who said yes to ads. Results come back as totals, never joined to a person.",
      sent: {
        tag: "Leaves",
        title: "What is sent",
        items: [
          {
            title: "A hashed email",
            text: "One way. Turned into a hash on our servers before anything leaves.",
            code: "sha256 · 9f2c…e41a",
          },
          {
            title: "A hashed mobile number",
            text: "One way, the same. Only for an adult who gave their own yes.",
            code: "sha256 · 41b7…07d2",
          },
          {
            title: "A click id",
            text: "Meta's own id for the ad click, so it can match the trial to its ad.",
            code: "fbclid",
          },
        ],
      },
      never: {
        tag: "Never leaves",
        title: "What is never sent",
        items: [
          {
            title: "A name",
            text: "Meta gets no name and no record from Academorix.",
          },
          {
            title: "A child",
            text: "Nobody under 18 is ever targeted, matched, counted or sent.",
          },
          {
            title: "An address",
            text: "No home address, and no plain email or mobile number either.",
          },
        ],
      },
      extra: {
        title: "Lead forms land in Leads",
        text: "A lead form you run on Meta becomes a new lead in Academorix, with its questions matched to your lead fields. A child's name on a form is dropped, never taken.",
      },
      sentAlt: "What leaves: a hashed email, a hashed mobile number and Meta's click id",
      neverAlt: "What never leaves: a name, a child, an address, a plain email or number",
    },
    {
      _type: "aoAdsConsent",
      _key: "consent",
      anchor: "consent",
      label: "Consent",
      title: "A yes of its own",
      titleMark: "of its own",
      body: "A yes to ads is its own choice, kept apart from email or SMS marketing. It can be taken back as easily as it was given.",
      tag: "Example wording",
      quote:
        "I agree that Elite Sports Academy may share a one-way hash of my email and mobile number with Meta, so it can report my trial booking to its ads. This is separate from news and offers by email or SMS. I can take it back at any time.",
      source:
        "An adult reads this and says yes. Their yes is recorded on its own line in the consent ledger, with the wording they saw.",
    },
  ];
}

/* ─── background-check ────────────────────────────────────────────────────────────────────── */

function backgroundCheck(base: AoHeroWords): Section[] {
  const valid = (note: string, action?: string): AoCredCell => ({
    text: "Valid",
    tone: "ok",
    note,
    ...(action ? { action } : {}),
  });
  return [
    {
      ...hero("aoBgHero", base),
      card: {
        title: "Background check",
        sub: "Staff credential",
        initials: "MS",
        person: "Mariam Saleh",
        role: "Coach",
        statusLabel: "Status",
        referenceLabel: "Reference",
        front: { status: "Requested", reference: "Not recorded yet" },
        back: { status: "Clear", valid: "Valid to Nov 2027", reference: "Ref ending 4821" },
      },
      timeline: [
        { title: "Requested", text: "Ordered from the staff profile" },
        { title: "In progress", text: "The check is under way" },
        { title: "Clear", text: "Valid to Nov 2027, ref ending 4821" },
      ],
      alt: "A background check card for Mariam Saleh, Coach, that turns from Requested to Clear, valid to Nov 2027, with the reference ending 4821, beside a timeline of requested, in progress and clear",
    },
    {
      _type: "aoBgCredentials",
      _key: "credentials",
      anchor: "credentials",
      label: "Credentials",
      title: "See who is clear, at a glance",
      titleMark: "clear",
      body: "Each person shows their background check beside their coaching licence and first aid. An expired or missing one blocks assignment to teams and sessions.",
      stats: [
        { n: "14", label: "Staff", text: "Everyone on the staff list", tone: "plain" },
        { n: "11", label: "Verified staff", text: "All three required are valid", tone: "ok" },
        { n: "2", label: "Expiring soon", text: "Renew within 30 days", tone: "warn" },
        { n: "3", label: "Not verified", text: "Can't be assigned", tone: "bad" },
      ],
      columns: {
        person: "Staff member",
        check: "Background check",
        licence: "Coaching licence",
        firstAid: "First aid",
      },
      rows: [
        {
          initials: "MS",
          name: "Mariam Saleh",
          role: "Coach",
          selected: true,
          check: {
            text: "Clear",
            tone: "ok",
            note: "Valid to Nov 2027",
            extra: "Ref ending 4821",
          },
          licence: valid("Expires 3 Mar 2028"),
          firstAid: valid("Expires 18 Aug 2027"),
        },
        {
          initials: "OH",
          name: "Omar Haddad",
          role: "Head coach",
          check: valid("Expires 14 Jun 2028"),
          licence: valid("Expires 30 Aug 2027"),
          firstAid: {
            text: "Expiring",
            tone: "warn",
            note: "Expires 2 Dec 2026",
            action: "Renew",
          },
        },
        {
          initials: "SN",
          name: "Sara Nasser",
          role: "Coach",
          flag: "Can't be assigned",
          check: valid("Expires 9 Jan 2028"),
          licence: valid("Expires 31 Jul 2027"),
          firstAid: {
            text: "Expired",
            tone: "bad",
            note: "Expired 9 Nov 2026",
            action: "Renew",
          },
        },
        {
          initials: "NK",
          name: "Noor Kareem",
          role: "Front desk",
          flag: "Can't be assigned",
          check: {
            text: "Expiring",
            tone: "warn",
            note: "Expires 28 Nov 2026",
            action: "Renew",
          },
          licence: {
            text: "Missing",
            tone: "bad",
            note: "Nothing recorded",
            action: "Add",
          },
          firstAid: valid("Expires 4 Apr 2027"),
        },
      ],
      reminder: {
        title: "Expiry reminder",
        text: "Noor Kareem, Front desk. Background check expires 28 Nov 2026. Renew within 30 days.",
        action: "Renew",
      },
      keeps: {
        label: "Academorix keeps",
        last4: "4821",
        text: "The status, the dates and the last four of the reference.",
      },
      stays: {
        label: "Stays in the document store",
        text: "The certificate and its full number.",
      },
      alt: "The Staff and coaches credentials list: 14 staff, 11 verified, 2 expiring soon and 3 not verified. Mariam Saleh has a clear background check valid to Nov 2027, reference ending 4821. Omar Haddad has first aid expiring on 2 December 2026. Sara Nasser's first aid expired on 9 November 2026 and she can't be assigned. Noor Kareem's background check expires on 28 November 2026 and her coaching licence is missing.",
    },
    {
      _type: "aoBgPrivacy",
      _key: "privacy",
      anchor: "privacy",
      label: "Privacy",
      title: "Only the last four of a reference",
      titleMark: "of a reference",
      body: "The certificate and its full number stay in the document store. Academorix keeps the last four characters of the reference, nothing more.",
      field: {
        label: "Reference, last 4 only",
        last4: "4821",
        note: "A longer number was pasted. Only the last 4, 4821, are kept; the rest is never sent.",
      },
      everywhere: "Everywhere else it shows as ref ending 4821.",
      who: {
        title: "Who can see what",
        rows: [
          { what: "Credentials", who: "Console staff" },
          { what: "Reference", who: "Only the last four characters are kept" },
          { what: "Certificate and full number", who: "Stay in the document store" },
          { what: "Expired or missing check", who: "Blocks assignment to teams and sessions" },
        ],
      },
      alt: "The reference field after a long number is pasted: only the last four characters, 4821, are kept and the rest is never sent",
    },
  ];
}

/** Each page's own sections, from its hero to the section before "What you need". */
export const OWN_PAGES_D: Record<string, (base: AoHeroWords) => Section[]> = {
  "developer-api": developerApi,
  "live-streaming": liveStreaming,
  "ads-connector": adsConnector,
  "background-check": backgroundCheck,
};
