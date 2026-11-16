/**
 * The words of three add-on pages drawn from their own boards: Showcase studio, Shop and Operations
 * (`landing-addons-canvas/project/LandAddOn{Showcase,Shop,Operations}P1/P2` and the phone parts; the
 * content files `showcase-studio.json`, `shop.json`, `operations.json`). Each page's own hero and own
 * signature sections, everything between the hero and "What you need". The shared sections (needs,
 * price by plan, questions, related, the closing band) are built by `./addons-build.ts` for all
 * sixteen pages, so no price of Academorix appears here: the capsule in `base` and the table come
 * from the price book. The prices in the Shop's shelf are the invented academy's own shop prices
 * (product data, not ours).
 *
 * Fictional cast only (first names for children); no real brand.
 */
import type {
  AoHeroBase,
  AoOpsHeroSection,
  AoRotaCell,
  AoShopProduct,
  Section,
} from "../../schema";

/** What `addons-build.ts` hands a page: the shared hero words, capsule and status. */
export type AoHeroWords = Omit<AoHeroBase, "_key">;

const hero = <T extends string>(type: T, base: AoHeroWords) => ({
  ...base,
  _type: type,
  _key: "hero",
});

/* ─── showcase-studio ─────────────────────────────────────────────────────────────────────── */

function showcase(base: AoHeroWords): Section[] {
  return [
    {
      ...hero("aoShowcaseHero", base),
      poster: { plate: "U10 Boys", ribbon: "Player of the week" },
      pills: [
        { label: "Vertical", ratio: "9:16" },
        { label: "Square", ratio: "1:1" },
        { label: "Landscape", ratio: "16:9" },
      ],
      alt: "A player poster that builds itself in layers: a drawn character cut-out, the name plate U10 Boys, an academy crest and a Player of the week ribbon. The poster then changes between vertical, square and landscape.",
    },
    {
      _type: "aoShowcaseFormats",
      _key: "formats",
      anchor: "formats",
      label: "Formats",
      title: "One piece, every shape",
      titleMark: "every shape",
      body: "Render each piece in the formats you need, in English and Arabic, then choose where it goes.",
      formats: [
        { kind: "vertical", name: "Vertical video", spec: "9:16 · 1080 x 1920" },
        {
          kind: "square",
          name: "Square video",
          spec: "1:1 · 1080 x 1080",
          lang: "ar",
          langChip: "العربية",
          plate: "تحت 10 سنوات",
          ribbon: "لاعب الأسبوع",
        },
        { kind: "landscape", name: "Landscape video", spec: "16:9 · 1920 x 1080" },
        { kind: "collage", name: "Collage", spec: "One big, three small · 1080 x 1080" },
        { kind: "set", name: "Photo set", spec: "Up to 10 slides to swipe" },
      ],
      destinations: [
        {
          icon: "persons",
          title: "Your academy community",
          text: "One of two places a piece can go.",
        },
        {
          icon: "globe",
          title: "Your website, News",
          text: "Left out, and you are told, if a consent changes.",
        },
        {
          icon: "lock",
          title: "Social channels: never",
          text: "Pictures and clips of children never go to social channels.",
          never: true,
        },
      ],
      alt: "A shelf of five formats: vertical video, square video shown in Arabic, landscape video, a collage and a photo set",
    },
    {
      _type: "aoShowcaseGate",
      _key: "consent",
      anchor: "consent",
      label: "Consent",
      title: "A yes opens the gate",
      titleMark: "the gate",
      body: "A picture is used only when a guardian has agreed to share it. With no yes on file, no figure is made and the drawn character stands in.",
      source: { title: "A photo of a child", text: "Used only with a guardian's yes" },
      lanes: [
        {
          chip: "A guardian has said yes",
          tone: "ok",
          title: "The stylised figure",
          text: "On the card, Coach Studio boards and the family app. Never on the website",
          outChip: "Photo consent given",
          outTone: "ok",
        },
        {
          chip: "No yes on file",
          tone: "warn",
          title: "The drawn character stands in",
          text: "The card shows a character avatar instead. Nothing is made from a photo.",
          outChip: "Character avatar",
          outTone: "plain",
        },
      ],
      rules: [
        {
          icon: "shield",
          title: "Checked again",
          text: "Consent is checked again when you publish, and on every view.",
        },
        {
          icon: "eyeOff",
          title: "A withdrawn yes",
          text: "The figure is deleted at once, with the provider's copy.",
        },
        {
          icon: "layers",
          title: "Props",
          text: "Kit, ball and cones are never made from a person's photo.",
        },
      ],
      alt: "A gate drawn in two lanes. The photo of a child reaches the gate. Where a guardian has said yes, the gate is open and a stylised figure is made. Where there is no yes, the gate stays shut and a drawn character stands in.",
    },
  ];
}

/* ─── shop ────────────────────────────────────────────────────────────────────────────────── */

const SHOP_PRODUCTS: AoShopProduct[] = [
  {
    art: "top",
    name: "Training top",
    price: "AED 120.00",
    member: "Members AED 95.00",
    sizes: ["6-7", "8-9", "10-11", "12-13"],
  },
  {
    art: "bag",
    name: "Kit bag",
    price: "AED 140.00",
    member: "Members AED 120.00",
    oneSize: "One size",
  },
  {
    art: "bottle",
    name: "Water bottle, 750 ml",
    price: "AED 35.00",
    member: "Same price for everyone",
    oneSize: "One size",
  },
];

function shop(base: AoHeroWords): Section[] {
  return [
    {
      ...hero("aoShopHero", base),
      academy: { name: "Elite Sports Academy", area: "Shop", basket: "Basket" },
      products: SHOP_PRODUCTS,
      pick: { from: 0, to: 2 },
      add: { idle: "Add to basket", done: "In basket" },
      paid: {
        title: "Paid in the app.",
        mark: "in the app.",
        text: "Families pay by card. Families of the academy can also use wallet credit or add the order to their next invoice.",
      },
      alt: "A shop shelf in an academy's own green and gold. A training top at AED 120.00 has a size picker that moves from 6-7 to 10-11. A kit bag costs AED 140.00 and a water bottle AED 35.00. Each is added to the basket in turn and the basket count rises from 0 to 3.",
    },
    {
      _type: "aoShopOrders",
      _key: "orders",
      anchor: "orders",
      label: "Orders",
      title: "Paid, packed, collected at the desk",
      titleMark: "collected at the desk",
      body: "Families pay in the app. The order is packed and the family is told. It is collected at a branch desk or at the child's training, with a one-time code.",
      steps: [
        {
          icon: "card",
          step: "Paid",
          time: "9 Nov, 20:15",
          text: "Paid in the app, by card or wallet credit.",
        },
        {
          icon: "layers",
          step: "Packed",
          time: "10 Nov, 10:02",
          text: "Ready for pick-up. The family is told in the app.",
        },
        {
          icon: "check",
          step: "Collected",
          time: "11 Nov, 17:42",
          text: "At the Downtown Sports Park front desk. The order code is scanned.",
        },
      ],
      order: "Order KO-0109",
      handout: {
        title: "Kit to hand out",
        chip: "2 of 4 handed over",
        meta: "U10 Boys · today, 16:30 · Pitch 1 · from the Downtown desk",
        items: [
          { who: "Zayd", what: "Shirt, shorts, socks · 10-11 · handed over 16:22", done: true },
          { who: "Musa", what: "Kit bag · handed over 16:25", done: true },
          { who: "Adam", what: "Shirt and shorts · 8-9 · waiting", done: false },
          { who: "Idris", what: "Water bottle · waiting", done: false },
        ],
        note: "Anything not handed out goes back to the Downtown desk after the session.",
        button: "Hand over 2 items",
      },
      trackAlt:
        "An order travelling in three steps: paid in the app on 9 Nov at 20:15, packed and ready for pick-up on 10 Nov at 10:02, and collected at the Downtown Sports Park front desk on 11 Nov at 17:42. Order KO-0109 sits at the last step.",
      handoutAlt:
        "The coach's kit hand-out list for the U10 Boys: two of four orders handed over, two still waiting.",
    },
    {
      _type: "aoShopSizes",
      _key: "sizes",
      anchor: "sizes",
      label: "Sizes and stock",
      title: "A size that has run out says so",
      titleMark: "says so",
      body: "Each item lists its sizes and shows what is left at each collection desk.",
      product: { name: "Training top", price: "AED 120.00 · Members AED 95.00" },
      sizesTitle: "Size",
      sizes: [
        { size: "6-7", age: "Ages 6 to 7", word: "In stock", tone: "ok" },
        { size: "8-9", age: "Ages 8 to 9", word: "In stock", tone: "ok" },
        { size: "10-11", age: "Ages 10 to 11", word: "Low", tone: "warn" },
        { size: "12-13", age: "Ages 12 to 13", word: "None left", tone: "out" },
      ],
      notes: [
        "Each item shows In stock or Low, by size. A size that has run out says None left.",
        "Pick-up is at a branch desk or at the child's training. There is no delivery.",
      ],
      desks: {
        title: "Collect from",
        items: [
          {
            name: "Downtown Sports Park desk",
            hours: "From Mon 16 Nov, 09:00 to 21:00",
            chip: "6 in 10-11",
            tone: "ok",
          },
          {
            name: "Al Ain branch desk",
            hours: "From Tue 17 Nov, 15:00 to 21:00",
            chip: "2 in 10-11",
            tone: "warn",
          },
          {
            name: "At your child's training",
            hours: "For families of the academy. Sign in to choose it.",
            chip: "Coach hands it out",
            tone: "plain",
          },
        ],
        flag: "A desk without the size is flagged before anyone pays. The family sees which desk has their size.",
      },
      sizesAlt:
        "Sizes of the training top: 6-7 in stock, 8-9 in stock, 10-11 low, 12-13 none left.",
      desksAlt:
        "Collection desks and what each has: Downtown Sports Park desk, 6 in size 10-11; Al Ain branch desk, 2 in size 10-11; and at the child's training for families of the academy. A desk without the size is flagged before anyone pays.",
    },
  ];
}

/* ─── operations ──────────────────────────────────────────────────────────────────────────── */

const sh = (title: string, time: string, place: string, filled?: boolean): AoRotaCell => ({
  kind: "shift",
  title,
  time,
  place,
  ...(filled ? { filled } : {}),
});
const OFF: AoRotaCell = { kind: "off" };
const LEAVE: AoRotaCell = { kind: "leave" };

const ROTA: AoOpsHeroSection["rota"] = {
  title: "Duty rota",
  sub: "Sat 14 to Fri 20 Nov 2026 · both branches",
  placed: { value: "21", label: "shifts placed" },
  open: { from: "1", to: "0", label: "open shifts" },
  staffLabel: "Staff",
  days: [
    { short: "Sat", date: "14" },
    { short: "Sun", date: "15" },
    { short: "Mon", date: "16" },
    { short: "Tue", date: "17" },
    { short: "Wed", date: "18" },
    { short: "Thu", date: "19" },
    { short: "Fri", date: "20" },
  ],
  staff: [
    {
      initials: "MS",
      name: "Mariam Saleh",
      role: "Admin",
      cells: [
        sh("Sign-offs", "07:00–15:00", "Downtown"),
        sh("Sign-offs", "07:00–15:00", "Downtown"),
        sh("Sign-offs", "07:00–15:00", "Downtown"),
        sh("Sign-offs", "07:00–15:00", "Al Ain"),
        sh("Sign-offs", "07:00–15:00", "Al Ain"),
        OFF,
        OFF,
      ],
    },
    {
      initials: "NK",
      name: "Noor Kareem",
      role: "Front desk",
      cells: [
        sh("Opening", "05:45–13:45", "Downtown"),
        sh("Opening", "05:45–13:45", "Downtown"),
        sh("Closing", "13:30–21:30", "Downtown"),
        sh("Closing", "13:30–21:30", "Downtown"),
        sh("Opening", "05:45–13:45", "Downtown"),
        LEAVE,
        LEAVE,
      ],
    },
    {
      initials: "OH",
      name: "Omar Haddad",
      role: "Coach",
      cells: [
        sh("Pitches", "06:45–12:00", "Al Ain"),
        sh("Pitches", "06:45–12:00", "Al Ain"),
        OFF,
        sh("Pitches", "15:00–21:00", "Al Ain"),
        sh("Opening", "06:45–12:00", "Al Ain"),
        sh("Pitches", "15:00–21:00", "Downtown"),
        sh("Closing", "15:00–21:00", "Al Ain", true),
      ],
    },
    {
      initials: "SN",
      name: "Sara Nasser",
      role: "Coach",
      cells: [
        sh("Pool", "06:30–12:00", "Downtown"),
        sh("Pool", "06:30–12:00", "Downtown"),
        sh("Pool", "06:30–12:00", "Downtown"),
        sh("Pool", "15:00–19:00", "Downtown"),
        OFF,
        sh("Opening", "06:30–12:00", "Downtown"),
        OFF,
      ],
    },
  ],
  lane: {
    title: "Open shifts",
    none: "None open",
    leaveWord: "Annual leave",
    offWord: "Off",
    openWord: "Open",
  },
  openShift: {
    title: "Closing",
    time: "15:00–21:00",
    place: "Al Ain",
    free: "Free: Omar Haddad",
    day: 6,
  },
  legend: { shift: "Shift", open: "Open shift", leave: "Annual leave" },
};

function operations(base: AoHeroWords): Section[] {
  return [
    {
      ...hero("aoOpsHero", base),
      rota: ROTA,
      alt: "The duty rota for the week of Saturday 14 to Friday 20 November 2026: four staff with their shifts and branches, 21 shifts placed, and one open shift on Friday 20 November, Closing 15:00 to 21:00 at Al Ain, that Omar Haddad is free to take and is filled, leaving no open shifts",
    },
    {
      _type: "aoOpsDesk",
      _key: "desk",
      anchor: "how",
      label: "Tasks and kit",
      title: "Tick the list. Count the kit.",
      titleMark: "Count the kit.",
      body: "Give each task a checklist, a person and a time. Count kit and equipment by location, set a minimum, and see what is low.",
      tasks: {
        title: "My tasks",
        sub: "Saturday 14 Nov",
        progress: "2 of 6 done",
        done: 33,
        items: [
          {
            title: "Open the pitches",
            meta: "Signed off by Mariam Saleh 07:20",
            done: true,
            time: "07:00",
          },
          {
            title: "AED defibrillator check",
            meta: "Done 07:48 · 08:00",
            done: true,
            chip: "Waiting for sign-off",
            tone: "warn",
          },
          {
            title: "Changing rooms: clean and restock",
            meta: "Downtown · Front desk · 08:30",
            chip: "Overdue 1 h 50",
            tone: "bad",
          },
          {
            title: "Check the goal posts and crossbars",
            meta: "Issue opened 09:31 · 09:15",
            chip: "Failed check",
            tone: "bad",
          },
          { title: "Count balls and cones", meta: "Al Ain · Kit room", time: "16:00" },
          { title: "Close the pitches", meta: "Al Ain · 4 items, 1 photo", time: "20:30" },
        ],
        foot: "Staff tick items and add photos on their phone, even with no signal.",
      },
      kit: {
        title: "Kit room count",
        sub: "Count kit by location, set a minimum",
        items: [
          {
            label: "Training bibs, sets of 10",
            count: "14",
            min: "min 8",
            fill: 100,
            word: "Good",
          },
          {
            label: "Training cones, sets of 20",
            count: "3",
            min: "min 4",
            fill: 75,
            word: "Low",
            low: true,
            reorder: "Reorder · AED 96.00 each",
          },
          { label: "Match footballs, size 4", count: "18", min: "min 12", fill: 100, word: "Good" },
        ],
      },
      signoff: {
        title: "Sign-off",
        sub: "Someone else signs the task off, or sends it back with a reason",
        rows: [
          {
            title: "AED defibrillator check",
            meta: "Done 07:48 by Noor Kareem",
            actions: { sign: "Sign off", back: "Send back" },
          },
          {
            title: "Check the goal posts and crossbars",
            meta: "A failed check opens an issue · opened 09:31",
            chip: "Failed check",
          },
        ],
      },
      tasksAlt:
        "My tasks for Saturday 14 November: two of six done. Open the pitches is signed off by Mariam Saleh. The defibrillator check is waiting for sign-off. Changing rooms are overdue by 1 hour 50. The goal post check failed and an issue is open. Count balls and cones is due at 16:00 and close the pitches at 20:30",
      kitAlt:
        "Kit room count: training bibs 14 against a minimum of 8, good; training cones 3 against a minimum of 4, low, with a reorder at AED 96.00 each; match footballs 18 against a minimum of 12, good",
      signoffAlt:
        "Sign-off: the defibrillator check done at 07:48 by Noor Kareem waits for another person to sign it off or send it back with a reason; a failed check on the goal crossbar has opened an issue",
    },
  ];
}

/** Page converters by slug: the hero and the page's own sections (see `addons-build.ts`). */
export const OWN_PAGES_STUDIO: Partial<Record<string, (base: AoHeroWords) => Section[]>> = {
  "showcase-studio": showcase,
  shop,
  operations,
};

/* ─── prices the price book does not hold ─────────────────────────────────────────────────── */

/**
 * The content files of Shop and Operations quote "AED 99.00 / AED 79.00 a month on Starter and Pro".
 * The price book does not price either add-on (the capsule and the table say "Price shown at
 * checkout"), so those sentences are not shown: the same fact is said without the figure. The
 * difference is in `scripts/land-addons-price-report.json` for the design lane.
 */
const UNPRICED: Record<string, [string, string][]> = {
  shop: [
    [
      "On Starter and Pro, Shop is AED 99.00 a month. On Business and Enterprise it is included.",
      "On Business and Enterprise it is included. On Starter and Pro its price is shown at checkout.",
    ],
    [
      "It is AED 99.00 a month on Starter and Pro, and included on Business and Enterprise.",
      "It is included on Business and Enterprise, and on Starter and Pro its price is shown at checkout.",
    ],
  ],
  operations: [
    [
      "On Starter and Pro, Operations is AED 79.00 a month. On Business and Enterprise it is included.",
      "On Business and Enterprise it is included. On Starter and Pro its price is shown at checkout.",
    ],
    [
      "It is AED 79.00 a month on Starter and Pro, and included on Business and Enterprise.",
      "It is included on Business and Enterprise, and on Starter and Pro its price is shown at checkout.",
    ],
  ],
};

/** A sentence of a content file without the price the price book does not hold. */
export function unpriced(slug: string, text: string): string {
  return (UNPRICED[slug] ?? []).reduce((t, [from, to]) => t.replace(from, to), text);
}
