/**
 * The own sections of four add-on pages (design source `landing-addons-canvas`, boards
 * `LandAddOn<Name>P1`, `P2` and `Phone P1..P3`): SMS sender name, Branded store app, Video analysis
 * and E-signatures. `OWN_PAGES_B[slug](base)` returns the hero (the page's own hero section type with
 * the shared hero words in `base`) and the signature sections; `./addons-build.constant.ts` adds "What you
 * need", "Price by plan", "Questions", "Related add-ons" and the closing band after them.
 *
 * Every word a visitor reads on these four pages that is not in the content files
 * (`landing-addons-canvas/content/<slug>.json`) is written here, from the board: the lock screen
 * texts, the request steps, the store listing, the clip timeline, the waiver and its thread. Prices
 * are never here: the capsule and the table come from the price book.
 */
import type {
  AddOnNeedsSection,
  AoHeroBase,
  AoSignHeroSection,
  AoSignRecordSection,
  AoSmsHeroSection,
  AoSmsRequestSection,
  AoStoreHeroSection,
  AoStoreListingSection,
  AoStoreStandsSection,
  AoVideoCheckSection,
  AoVideoHeroSection,
  AoVideoShareSection,
  Section,
} from "#constants/marketing/content/schema/index";

type Base = Omit<AoHeroBase, "_type" | "_key">;
type Own = (base: Base) => Section[];

/* ─── SMS sender name ─────────────────────────────────────────────────────────────────────── */

const SMS_STEPS: AoSmsRequestSection["track"]["steps"] = [
  { title: "Request sent", text: "Sender name ELITESPORT", state: "done" },
  {
    title: "Documents checked",
    text: "Trade licence and letter of authorisation · 10 Nov",
    state: "done",
  },
  { title: "Provider review", text: "Through Unifonic. Nothing to do.", state: "now" },
  { title: "Approved", text: "We tell you in Activity and by email", state: "todo" },
  { title: "Live", text: "Texts come from ELITESPORT", state: "todo" },
];

const sms: Own = (base) => {
  const hero: AoSmsHeroSection = {
    _type: "aoSmsHero",
    _key: "hero",
    ...base,
    clock: { time: "09:41", date: "Thursday 12 November" },
    notices: [
      {
        number: "+971 50 123 4567",
        sender: "ELITESPORT",
        when: "now",
        text: "Orange belts are at 17:30 today. See you at the hall.",
      },
      {
        number: "+971 55 482 9911",
        sender: "ELITESPORT",
        when: "2m ago",
        text: "Grading forms are due on Sunday. Hand them in at the desk.",
      },
      {
        number: "+971 52 007 3345",
        sender: "ELITESPORT",
        when: "1h ago",
        text: "Kit check before Saturday's match. Please bring a water bottle.",
      },
      {
        number: "+971 56 790 1208",
        sender: "ELITESPORT",
        when: "Yesterday",
        text: "Tomorrow's session is on as planned.",
      },
    ],
    alt: "A phone lock screen at 09:41 with four text messages stacked. The sender of the newest, which first shows a long number, +971 50 123 4567, changes to ELITESPORT, and the three older messages follow. The newest says: Orange belts are at 17:30 today. See you at the hall.",
  };
  const request: AoSmsRequestSection = {
    _type: "aoSmsRequest",
    _key: "request",
    anchor: "how",
    label: "Sender name",
    title: "Ask for the name. We track it to approved.",
    titleMark: "We track it to approved.",
    body: "Pick the name phones show instead of a number. It is 3 to 11 letters or digits, so your academy's name is the best choice.",
    name: {
      letters: "ELITESPORT",
      total: 11,
      caption: "3 to 11 letters or digits. This one uses 10.",
      alt: "The name ELITESPORT, ten of eleven characters used",
    },
    providers: {
      label: "Sent through your own account",
      items: [
        { name: "Unifonic", note: "Your own account", tag: "Used for this request", on: true },
        { name: "Twilio", note: "Or your own account here" },
      ],
      note: "Your provider bills you, and we never count those texts. Provider keys are write-only: stored encrypted and never shown again. The console shows who set them and when.",
    },
    track: {
      title: "Sender name ELITESPORT",
      meta: "Text messages · asked by Mariam Saleh, 9 Nov",
      status: "Pending",
      phases: ["You ask", "Your provider checks", "Approved"],
      steps: SMS_STEPS,
      alt: "The sender name request for ELITESPORT as a horizontal track with five steps: request sent and documents checked are done, provider review is in progress, approved and live are still to come.",
    },
    facts: [
      {
        title: "A name can be refused",
        text: "A name that is too general, such as SPORTS, can be refused. You can ask again with a better name.",
      },
      {
        title: "Nothing stops while you wait",
        text: "Until your name is approved, texts show your provider's shared sender. Safety messages go by push and email first and are never held back.",
      },
      {
        title: "Each state says what is next",
        text: "Pending, verified or failed: each one says what to do next. We tell you in Activity and by email when it changes.",
      },
    ],
  };
  return [hero, request];
};

/* ─── Branded store app ───────────────────────────────────────────────────────────────────── */

const store: Own = (base) => {
  const hero: AoStoreHeroSection = {
    _type: "aoStoreHero",
    _key: "hero",
    ...base,
    titleMark: "icon",
    home: {
      time: "9:41",
      own: "Elite Sports",
      apps: [
        { label: "Calendar", icon: "calendar" },
        { label: "Mail", icon: "mail" },
        { label: "Photos", icon: "image" },
        { label: "Maps", icon: "pin" },
        { label: "Notes", icon: "note" },
        { label: "Clock", icon: "clock" },
        { label: "Weather", icon: "cloud" },
        { label: "Camera", icon: "camera" },
        { label: "Files", icon: "folder" },
        { label: "Music", icon: "music" },
        { label: "Books", icon: "book" },
        { label: "Wallet", icon: "wallet" },
        { label: "Reminders", icon: "list" },
        { label: "Settings", icon: "gear" },
        { label: "Contacts", icon: "person" },
      ],
      dock: ["comment", "compass", "mail", "music"],
    },
    listing: {
      preview: "Preview, not live",
      name: "Elite Sports",
      by: "Elite Sports Academy",
      line: "Sessions, fees and news",
      get: "Get",
      facts: [
        { label: "Price", value: "Free" },
        { label: "Languages", value: "English, Arabic" },
        { label: "Privacy", value: "No tracking" },
      ],
      shots: [
        { title: "Today", kind: "today" },
        { title: "Fees", kind: "fees", amount: "AED 400.00" },
        { title: "News", kind: "news" },
      ],
      text: "See every session for your family, pay fees and read news from your academy.",
    },
    alt: "A phone home screen. The app icon of Elite Sports Academy, a crest on the academy's colour, drops into an empty slot, and its name, Elite Sports, types under it.",
    listingAlt:
      "A store page preview for Elite Sports, from Elite Sports Academy: free, English and Arabic, no tracking, with three screenshots and a short description.",
  };
  const stands: AoStoreStandsSection = {
    _type: "aoStoreStands",
    _key: "stands",
    anchor: "how",
    label: "Where it stands",
    example: "Example academy",
    title: "Five steps, no dates",
    titleMark: "no dates",
    steps: [
      {
        title: "Ordered",
        text: "The owner orders it and saves the brand profile once: app name, icon and store texts.",
        chip: "Done",
        state: "done",
      },
      {
        title: "Store accounts",
        text: "Apple and Google accounts in your academy's name. Academorix is invited to both.",
        chip: "Done",
        state: "done",
      },
      {
        title: "Build",
        text: "Made from the same code as the Academorix app, with your name and icon.",
        chip: "Building",
        state: "now",
      },
      {
        title: "Store review",
        text: "Apple and Google review it in your academy's name. A refusal holds your app only.",
        chip: "Waiting",
        state: "next",
      },
      {
        title: "Live",
        text: "Families install it and sign in with the same account. You choose the release day.",
        chip: "Not yet",
        state: "next",
      },
    ],
    notes: [
      "Your console shows every step and names the next one. This is an example academy.",
      "A refused review holds your app only. Families keep using the Academorix app meanwhile.",
    ],
    alt: "Where it stands, shown for an example academy, in five steps with no dates: Ordered and Store accounts are done, Build is in progress, Store review is waiting, and Live is not yet.",
  };
  const listing: AoStoreListingSection = {
    _type: "aoStoreListing",
    _key: "listing",
    anchor: "listing",
    label: "Store listing",
    title: "Words in two languages",
    titleMark: "two languages",
    body: "Store texts in English and Arabic, with the same privacy answers as the Academorix app: no tracking, no ads.",
    texts: [
      {
        lang: "en",
        dir: "ltr",
        chip: "English",
        name: "Elite Sports Academy",
        sub: "Sessions, fees and news",
        fields: [
          { label: "Name under the icon", value: "Elite Sports" },
          {
            label: "Description",
            value:
              "See every session for your family, pay fees and read news from Elite Sports Academy. Sign in with the account you already have.",
          },
          { label: "Privacy", value: "No tracking. No ads." },
        ],
      },
      {
        lang: "ar",
        dir: "rtl",
        chip: "العربية",
        name: "أكاديمية إيليت الرياضية",
        sub: "الحصص والرسوم والأخبار",
        fields: [
          { label: "الاسم تحت الأيقونة", value: "إيليت سبورتس" },
          {
            label: "الوصف",
            value:
              "تابع كل حصص عائلتك، وادفع الرسوم، واقرأ أخبار أكاديمية إيليت الرياضية. سجّل الدخول بالحساب الذي لديك أصلاً.",
          },
          { label: "الخصوصية", value: "بلا تتبّع. بلا إعلانات." },
        ],
      },
    ],
  };
  return [hero, stands, listing];
};

/* ─── Video analysis ──────────────────────────────────────────────────────────────────────── */

const video: Own = (base) => {
  const hero: AoVideoHeroSection = {
    _type: "aoVideoHero",
    _key: "hero",
    ...base,
    hud: {
      label: "Tracking",
      tag: "By shirt number",
      match: "U10 Boys v Gulf Stars FC · whole match",
      stats: [
        { label: "Sprints", value: "9" },
        { label: "Distance", value: "3.1", unit: "km" },
        { label: "Top speed", value: "21.4", unit: "km/h" },
      ],
      note: "Counted from the video. A coach confirms before anyone is linked.",
    },
    events: [
      { label: "Sprint", kind: "sprint" },
      { label: "Shot", kind: "shot" },
      { label: "Press", kind: "press" },
    ],
    alt: "A football pitch seen from above at night. Four tracked players run one play from midfield to a shot, each marked by shirt number, while a panel counts nine sprints, 3.1 km covered and a top speed of 21.4 km/h. The play ends with a sprint, a press and a shot marked.",
  };
  const check: AoVideoCheckSection = {
    _type: "aoVideoCheck",
    _key: "check",
    anchor: "check",
    label: "Check",
    title: "A coach approves every number",
    titleMark: "every number",
    body: "Each player is matched by shirt number. The coach checks every number and confirms the player. Nothing reaches a player card before that.",
    card: {
      title: "Match timeline",
      meta: "U10 Boys v Gulf Stars FC · 1 h 04 min of footage",
      sportsLabel: "Sport",
      sports: [
        { key: "football", tab: "Football" },
        { key: "basketball", tab: "Basketball" },
      ],
      ruler: [
        { label: "0'", pct: 0 },
        { label: "10'", pct: 15.62 },
        { label: "20'", pct: 31.25 },
        { label: "30'", pct: 46.88 },
        { label: "40'", pct: 62.5 },
        { label: "50'", pct: 78.12 },
        { label: "60'", pct: 93.75 },
        { label: "1 h 04 min", pct: 100 },
      ],
      lanes: [
        { label: "Footage", kind: "footage", marks: [] },
        {
          label: "Shots",
          kind: "shots",
          marks: [
            { at: "6:20", pct: 9.89, state: "ok" },
            { at: "24:34", pct: 38.39, state: "ok" },
            { at: "41:10", pct: 64.33, state: "ok" },
            { at: "55:48", pct: 87.19, state: "wait" },
          ],
        },
        {
          label: "Sprints",
          kind: "sprints",
          marks: [
            { at: "3:05", pct: 4.81, state: "ok" },
            { at: "12:50", pct: 20.05, state: "ok" },
            { at: "24:18", pct: 37.97, state: "ok", selected: true },
            { at: "33:22", pct: 52.14, state: "wait" },
            { at: "47:30", pct: 74.22, state: "ok" },
            { at: "58:02", pct: 90.67, state: "ok" },
          ],
        },
        {
          label: "Press",
          kind: "press",
          marks: [
            { at: "9:40", pct: 15.11, state: "ok" },
            { at: "28:15", pct: 44.14, state: "ok" },
            { at: "44:55", pct: 70.19, state: "wait" },
          ],
        },
      ],
      legend: { ok: "Confirmed by a coach", wait: "Waiting for a coach" },
      selected: {
        title: "Sprint, 24:18",
        football: "Shirt 9 into the box. Measured from the video.",
        basketball: "Jersey 9 on the fast break. Measured from the video.",
      },
      steps: [
        {
          title: {
            football: "Counted by shirt number",
            basketball: "Counted by jersey number",
          },
          found: "10 players found. Seven confirmed.",
          shirts: [
            { n: "7", state: "on" },
            { n: "3", state: "q" },
            { n: "14", state: "q" },
            { n: "8", state: "q" },
            { n: "11", state: "off" },
          ],
          shirtsNote: "11 has no consent, so stays unidentified.",
        },
        {
          title: { football: "A coach confirms", basketball: "A coach confirms" },
          text: "Nothing is linked until a coach confirms. Nobody is recognised by face.",
          coach: { initials: "OH", name: "Omar Haddad", role: "Coach" },
          action: "Confirm 3 players",
        },
        {
          title: {
            football: "A suggestion on the player card",
            basketball: "A suggestion on the player card",
          },
          card: {
            title: "Suggestion",
            tag: "Waits for approval",
            rows: [
              { label: "Top speed", value: "21.4 km/h" },
              { label: "Sprints", value: "9" },
            ],
          },
          foot: "Families see it only after you approve.",
        },
      ],
      alt: "A clip timeline for U10 Boys v Gulf Stars FC, 1 hour 4 minutes. Markers for shots, sprints and presses sit along the footage. A sprint by shirt 9 at 24:18 is selected and drawn on a pitch map. Three steps follow: players counted by shirt number, a coach confirms, then a suggestion on the player card that waits for approval. A Football and Basketball tab shows the same view for either sport.",
    },
  };
  const share: AoVideoShareSection = {
    _type: "aoVideoShare",
    _key: "share",
    anchor: "share",
    label: "Upload and share",
    columns: [
      {
        label: "Upload",
        title: "Upload the match, we do the counting",
        titleMark: "we do the counting",
        body: "Add the recording to the match. You see where each analysis is, and you are told when it is ready.",
        points: [
          "An analysis that does not finish is never counted against your footage hours",
          "The raw video is deleted 30 days after the match",
        ],
        shot: {
          src: "/shots/addons/video-matches.webp",
          width: 1600,
          height: 1226,
          phone: { src: "/shots/addons/video-matches-phone.webp", width: 1050, height: 1245 },
          alt: "The Match video page in the console: four matches waiting, analysing, ready for review and shared with families, and the footage hours meter at 5 h 40 min of 8",
          caption: "Match video: every match, its status and its footage.",
        },
      },
      {
        label: "Share",
        title: "Share only after you approve",
        titleMark: "after you approve",
        body: "Families see only their own child's numbers. Highlight reels blur every child who is not a confirmed player with video consent.",
        points: [
          "Notifications never name another child",
          "Numbers under 70 in 100 confidence are never shared with families",
        ],
        shot: {
          src: "/shots/addons/video-review.webp",
          width: 1600,
          height: 1194,
          phone: { src: "/shots/addons/video-review-phone.webp", width: 1050, height: 1176 },
          alt: "The Review and share dialog with four checks and a Share with families button, next to the match numbers a guardian sees: distance 3.1 km, 9 sprints, top speed 21.4 km/h",
          caption: "Review and share, and what a guardian then sees.",
        },
      },
    ],
  };
  return [hero, check, share];
};

/* ─── E-signatures ────────────────────────────────────────────────────────────────────────── */

const sign: Own = (base) => {
  const hero: AoSignHeroSection = {
    _type: "aoSignHero",
    _key: "hero",
    ...base,
    doc: {
      academy: "Elite Sports Academy",
      kind: "Participation waiver · version 3",
      title: "Participation waiver",
      body: "I agree that my child takes part in sessions, matches and trips run by Elite Sports Academy, and I understand the risks of sport.",
      agree: "I've read the form and agree",
      signedBy: "Signed by Fatima Al Zaabi · typed name",
      fingerprintLabel: "Fingerprint of the text signed",
      fingerprint: "9f2c41d0…77a1e3",
      seal: { title: "Signed", when: "14 Nov, 16:32", locked: "Locked." },
    },
    alt: "A participation waiver from Elite Sports Academy, version 3. Fatima Al Zaabi has agreed, typed her name and drawn her signature. A round seal reads Signed 14 Nov, 16:32. Locked. and a padlock closes on the edge of the document.",
  };
  const record: AoSignRecordSection = {
    _type: "aoSignRecord",
    _key: "record",
    anchor: "record",
    label: "Record",
    title: "A signed form can't be changed",
    titleMark: "can't be changed",
    body: "A signed form is a record. Each step is kept, in order, with who and when.",
    thread: [
      {
        step: "Sent",
        when: "12 Nov 2026",
        text: "Mariam Saleh sent Participation waiver, version 3, to the family.",
      },
      {
        step: "Signed",
        when: "14 Nov 2026, 16:32",
        text: "Fatima Al Zaabi, mother. Typed name and drawn signature. Any one guardian can sign.",
      },
      {
        step: "Fingerprint",
        when: "The exact text",
        text: "A fingerprint of the exact text she signed. Change one letter and it no longer matches.",
        value: "9f2c41d0…77a1e3",
      },
      {
        step: "Device",
        when: "Kept as a salted hash",
        text: "The device is kept only as a one-way code, scrambled with a secret salt. It can't be turned back into a device.",
      },
      {
        step: "Locked",
        when: "From 14 Nov 2026, 16:32",
        text: "Nobody can edit or withdraw it. A new version of the waiver needs a new signature.",
      },
    ],
    threadAlt:
      "The audit trail of one signed form: sent 12 Nov 2026, signed 14 Nov 2026 at 16:32, a fingerprint of the exact text, the device kept as a salted hash, then locked.",
    form: {
      caption: "In the family app, before it is signed",
      academy: "Elite Sports Academy",
      deadline: "Sign by 30 Nov 2026",
      status: "Waiting",
      title: "Participation waiver",
      body: "I agree that my child takes part in sessions, matches and trips run by Elite Sports Academy, and I understand the risks of sport.",
      agree: "I've read the form and agree",
      nameLabel: "Your full name, as it is on your account",
      name: "Fatima Al Zaabi",
      drawLabel: "Draw your signature",
      sign: "Sign",
      decline: "Decline",
      note: "Once you sign, it can't be changed. If you decline, you tell the academy why.",
      alt: "The family app signing screen for the Participation waiver: a read-and-agree box, the typed name Fatima Al Zaabi, a drawn signature, and Sign and Decline buttons",
    },
  };
  return [hero, record];
};

/** The pages' own sections, by slug (`./addons-build.constant.ts` picks the hero and the signature sections here). */
export const OWN_PAGES_B: Partial<Record<string, Own>> = {
  "sms-sender": sms,
  "store-app": store,
  "video-analysis": video,
  "e-signatures": sign,
};

/**
 * "What you need" as the boards draw it for the two pages whose content file holds the steps and
 * the who-can-do-what box as flat text: the three set-up steps, or the four things to have ready,
 * and who can do what.
 */
export function needsB(slug: string, needs: AddOnNeedsSection): AddOnNeedsSection {
  if (slug === "sms-sender")
    return {
      ...needs,
      steps: {
        title: "Set up in three steps",
        items: [
          {
            title: "Connect your provider",
            text: "Add your Unifonic or Twilio credentials. They are stored encrypted and never shown again.",
          },
          {
            title: "Ask for your sender name",
            text: "Three to 11 letters or digits. Use your academy's name.",
          },
          {
            title: "Texts start coming from your name",
            text: "Until then, texts show your provider's shared sender.",
          },
        ],
      },
      third: {
        title: "Who can do what",
        rows: [
          { what: "Sender name", who: "Set by owners and admins" },
          {
            what: "Provider credentials",
            who: "Write-only. The console shows who set them and when",
          },
          { what: "Sending texts", who: "Coaches send through the families' chosen channels" },
          { what: "Safety messages", who: "Push and email first, and never counted" },
        ],
      },
    };
  if (slug === "store-app")
    return {
      ...needs,
      steps: {
        title: "What to have ready",
        items: [
          {
            title: "Store accounts",
            text: "An Apple Developer membership as an organisation and a Google Play developer account, both in your academy's name and paid by your academy",
          },
          {
            title: "Your crest",
            text: "A square picture, at least 1024 px, and the right to use it",
          },
          {
            title: "Names and texts",
            text: "The app name, the short name under the icon and the store texts, in English and Arabic",
          },
          { title: "A privacy page", text: "And a support address, on your own domain" },
        ],
      },
      third: {
        title: "Who can do what",
        rows: [
          { what: "Order and cancel", who: "Owners only" },
          { what: "Edit the listing and answer reviews", who: "Owners and admins" },
          { what: "Choose the release day", who: "Once both stores approve" },
          { what: "Families", who: "Install it and sign in with the same account" },
        ],
      },
    };
  return needs;
}
