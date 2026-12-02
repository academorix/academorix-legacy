/**
 * Documents of the "modules" area in the 2026-11 redesign: the capability pages at
 * /product/<slug>, one `page` document each (slug `product-<slug>`, path `/product/<slug>`, served
 * by app/[locale]/product/[slug]). Boards: canvas-v21-4 (landing canvas v43, the frame pass)
 * LandModule<Name>P1..Pn (+ PhoneP1..Pn), anatomy on LandModuleTemplate and LandSectionCraft.
 *
 * GUIDE FOR PAGE AGENTS (content only; the section types are documented at the top of
 * schema/land/modules.ts):
 *
 * | On the board                                                   | Section type        |
 * | -------------------------------------------------------------- | ------------------- |
 * | the hero: label, h1, lead, actions, the scene under or beside   | `moduleHero`        |
 * | label + title (+ lede on the far side), 2 or 3 framed screens   | `moduleOverview`    |
 * |   with a caption under each (`hx-`/`lm-fr`/`me-mat`/`ms-mat`)    |                     |
 * | label + title, three cards of points (`hx-cards`)               | `moduleCards`       |
 * | words (a problem line, points, a link) beside a screen that     | `moduleSplit`       |
 * |   bleeds off the band (`lm-split`, `me-split`, `br-split`)       |                     |
 * | three big statements under hairlines                            | `moduleSays`        |
 * | plan cards + an add-on row                                      | `modulePlans`       |
 * | "Built for how you work": columns or rows of points             | `moduleChecklist`   |
 * | "Sample case" / "A sample day": story card beside a screen      | `moduleCase`        |
 * | questions beside their head                                     | `moduleFaq`         |
 * | "Related pages" link cards                                      | `moduleRelated`     |
 * | "Keep exploring <group>": previous / next                       | `moduleSiblings`    |
 * | the light closing band (`lk-cta`)                               | `moduleClosing`     |
 *
 * - `anchor` on a section (or a figure) = the topic id in canvas-v21-2/kit/pages.json; the product
 *   bar itself is drawn by the shell. Sections without a topic get no anchor (the `_key` is used).
 * - Shots: `public/shots/modules/<page>-<part>[-n].webp`, e.g. `schedule-hero`,
 *   `schedule-hero-phone` (the phone board's composition), `schedule-timetable-1`. Capture the
 *   tray as the board crops it, always from the lasting canvas folder (the shot tool's default):
 *   `land-shot.mjs grab LandModule<Name>P<n> --selector ".lm-fr" --nth 0 --frame stage
 *   modules/<name>`, from the part P<n> that holds the element (each part is the whole page
 *   cut at another height). The grab records the board, so the screen is drawn as live HTML
 *   once `land-live.mjs build` has run. Use the `shot()` helper below; the alt is the board's
 *   `aria-label` on the frame.
 * - Words: every word is here. Prices, allowances, plan names and counts come from the price book
 *   (`@academorix/domain`: `ACADEMY_PLANS`, `METERS`, `ADD_ONS`, `TRIAL_DAYS`) through
 *   `formatPrice` (two decimals); never typed. "Pro and up" is `PRO_AND_UP`.
 * - Siblings: previous / next / brief words come from pages.json (`siblings`, `brief`).
 * - Phone words: phones show every word and figure desktop shows (ACA-2291), so a phone board's
 *   shorter `phoneTitle` / `phoneLede` / `phoneBody` and `phoneHide` are not drawn; add no new ones.
 * - Look: a board drawn with 52 px titles and a head in halves (`me-` / `ms-` classes: Enrolment,
 *   Staff) is the `bold` look: wrap the page in `boldLook()` below; boards with `lm-` classes
 *   (Schedule, Front desk) are the standard look and need nothing.
 */
import { ACADEMY_PLANS, ADD_ONS } from "../../../../../functions/marketing/plan-facts.function";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../../../functions/marketing/site.function";
import { comingStatusOf } from "../../../../../functions/marketing/addon-coming.function";
import { price } from "../../../prices/tokens.constant";
import type { AnyDoc, Cta, PageDoc, ProductShot } from "../../schema";
import { TRIAL_DAYS_TOKEN, planValue } from "../../../prices/plan-tokens.constant";
import { DATA_LOCATION } from "@academorix/domain/company-facts";

const DL_EN = DATA_LOCATION.en;

/* ------------------------------------------------------------------------------------- shared */

const DEMO: Cta = { label: "Book a demo", href: DEMO_HREF, variant: "primary" };
const TRIAL: Cta = { label: `Start ${TRIAL_DAYS_TOKEN}-day free trial`, href: START_TRIAL_HREF };
const TRIAL_OUTLINE: Cta = { ...TRIAL, variant: "secondary" };
const FINE = "The trial needs no card. Prices exclude VAT; VAT is added where the law requires it.";
const PLATFORM = { label: "Platform overview", href: "/product" };
const PREVIOUS = "Previous";
const NEXT = "Next";

/** "Pro and up": the plan chip on parts sold from Pro. */
const PRO_AND_UP = `${ACADEMY_PLANS.pro.name} and up`;

/** A shot captured from the board (`scripts/land-shot.mjs grab … --frame stage modules/<name>`). */
function shot(name: string, width: number, height: number, alt: string): ProductShot {
  return { frame: "stage", src: `/shots/modules/${name}.webp`, width, height, alt };
}

/** The closing band of a capability page (kit LandCtaBand, pages.json `ctaDefaults.capability`). */
function closing(eyebrow: string, title: string, titleMark: string, lede?: string) {
  return {
    _type: "moduleClosing" as const,
    _key: "closing",
    eyebrow,
    title,
    titleMark,
    lede,
    primary: DEMO,
    secondary: TRIAL_OUTLINE,
    fine: FINE,
  };
}

/* ----------------------------------------------------------------------------------- schedule */

const SCHEDULE: PageDoc = {
  _type: "page",
  _id: "page.product-schedule",
  slug: "product-schedule",
  path: "/product/schedule",
  title: "Schedule and attendance",
  seo: {
    title: "Schedule and attendance",
    description:
      "Sessions, spaces, coaches and registers in one place: every clash checked before it happens, registers at the desk and in the coach's hand, and families told the moment something moves.",
  },
  sections: [
    {
      _type: "moduleHero",
      _key: "hero",
      eyebrow: "Schedule and attendance",
      title: "Stop finding clashes on the day",
      titleMark: "clashes on the day",
      markStyle: "ink",
      bleed: true,
      body: "The timetable lives in a spreadsheet, the same pitch gets booked twice, and Friday's register is a clipboard nobody can find. Academorix keeps sessions, spaces, coaches and registers in one place, checks every clash before it happens, and tells families the moment something moves.",
      ctas: [DEMO, TRIAL],
      shot: shot(
        "schedule-hero",
        1600,
        668,
        "The Schedule calendar for the sample Elite Sports Academy: a week of sessions on pitches, courts and the pool, one clash on Pitch 2 flagged with the free pitch offered, a register marked as taken and the clash resolved with families told",
      ),
      phoneShot: shot(
        "schedule-hero-phone",
        1050,
        1122,
        "A clash on Pitch 2 with the free pitch offered, and a register marked as taken",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "timetable",
      headLayout: "split",
      anchor: "timetable",
      eyebrow: "Timetable",
      title: "Build a term once, and see every date before you save it",
      titleMark: "before you save it",
      lede: "Pick the days, the team and the pitch, and the builder lists every session it will create. Holidays are skipped from your season calendar, clashes are named, and a blocked date can be fixed on the spot.",
      figures: [
        {
          title: "Every date, checked",
          body: "The builder lists each session it will create and flags a clash with the space, the coach or an athlete in two teams.",
          shot: shot(
            "schedule-timetable-1",
            1152,
            1173,
            "The schedule builder listing the dates it will create for U14 Girls volleyball, with a warning and a blocked date",
          ),
        },
        {
          title: "Clashes named, not hidden",
          body: "Two teams on one pitch show on the week, with the free pitch offered next to the clash.",
          shot: shot(
            "schedule-timetable-2",
            1152,
            1173,
            "The selected session panel showing a clash on Pitch 2 with Pitch 3 offered as free",
          ),
        },
        {
          title: "Move by scope",
          body: "Change this session, this and following, or all, and see what the change reaches before families are told.",
          shot: shot(
            "schedule-timetable-3",
            1152,
            1173,
            "The change dialog for U14 Girls volleyball with this session, this and following, and all sessions, and what the change reaches",
          ),
        },
      ],
    },
    {
      _type: "moduleCards",
      _key: "terms",
      headLayout: "duo",
      anchor: "terms-and-calendar",
      eyebrow: "Terms and calendar",
      title: "One season calendar, every break built in",
      titleMark: "every break built in",
      lede: "Set the term dates, the holidays and the booking windows once. Sessions skip the breaks, and next season starts from this one.",
      cards: [
        {
          title: "Season calendar",
          items: [
            { text: "Term dates, breaks and windows in one place" },
            { text: "Closures that move sessions for everyone it reaches" },
          ],
        },
        {
          title: "Rollover",
          items: [
            { text: "Season rollover keeps teams, venues and coaches" },
            { text: "Dates are checked again before you save" },
          ],
        },
        {
          title: "Term builder",
          items: [{ text: "Every date previewed, with the blocked ones named" }],
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "attendance",
      headLayout: "split",
      anchor: "attendance",
      eyebrow: "Attendance",
      title: "A register at the desk and in the coach's hand",
      lede: "Coaches mark present, late, absent or excused in a tap. Desk check-ins arrive on the register already, trial athletes are counted apart, and a register locks once the coach confirms it, with corrections logged.",
      layout: "two",
      figures: [
        {
          title: "One register, filled two ways",
          body: "Desk check-ins and the coach's marks meet on one list, and a trial athlete is counted on their own.",
          shot: shot(
            "schedule-attendance-1",
            1600,
            1005,
            "The Squad swim register with desk check-in times, a trial athlete not yet marked, and present, late, absent and excused buttons",
          ),
          phoneShot: shot(
            "schedule-attendance-1-phone",
            1050,
            993,
            "The Squad swim register with desk check-in times, a trial athlete not yet marked, and present, late, absent and excused buttons",
          ),
        },
        {
          title: "Every register has a state",
          body: "Open, submitted, needs correction or confirmed and locked, so Friday never ends with a loose register.",
          shot: shot(
            "schedule-attendance-2",
            1470,
            1293,
            "The list of registers for today and earlier this week with open, submitted, needs correction and confirmed states",
          ),
          phoneShot: shot(
            "schedule-attendance-2-phone",
            1050,
            993,
            "The list of registers for today and earlier this week with open, submitted, needs correction and confirmed states",
          ),
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "spaces",
      headLayout: "center",
      layout: "wideTwo",
      eyebrow: "Spaces, ratios and matches",
      title: "Pitches, cover and match days on one calendar",
      titleMark: "on one calendar",
      lede: "Facility bookings and hires sit beside your sessions, so a booking can't land on top of a lesson. A ratio rule watches how many coaches stand in front of how many athletes, and asks for cover when it slips. Matches carry their call-up and away details.",
      figures: [
        {
          title: "Hires and sessions on one board",
          body: "A weekly hire, a closure and a training session share the same pitch map, checked as they are made.",
          shot: shot(
            "schedule-spaces-1",
            1600,
            970,
            "The facility day board with Pitch 1, Pitch 2, Court 1 and Court 2 showing a hire, a closure for maintenance and a session",
          ),
        },
        {
          title: "Ratios with cover asked",
          body: "When the coaches on a session fall short of the rule, the guard says so and the cover request goes out.",
          shot: shot(
            "schedule-spaces-2",
            1332,
            1125,
            "The ratio guard for Karate Juniors showing one coach for 14 athletes and a cover request to Sara Nasser",
          ),
        },
        {
          title: "Call-up and away details",
          body: "Going, awaiting and not going for a match, with the venue, meeting time and when replies close.",
          shot: shot(
            "schedule-spaces-3",
            1572,
            1074,
            "The call-up for U14 Girls against Palm Coast Youth with nine going, three awaiting and two not going",
          ),
        },
      ],
    },
    {
      _type: "moduleCards",
      _key: "bookings",
      headLayout: "center",
      anchor: "bookings-and-waitlists",
      eyebrow: "Bookings and waitlists",
      title: "A full session offers the place to the next family",
      titleMark: "offers the place to the next family",
      lede: "Families book a place on a session, join the waitlist when it is full, and get a make-up after an excused absence. The coach sees who is coming before the whistle.",
      cards: [
        {
          title: "Bookings",
          items: [
            { text: "Session bookings with the places left" },
            { text: `Private sessions, on ${ACADEMY_PLANS.pro.name} and above` },
          ],
        },
        {
          title: "Waitlists",
          items: [
            { text: "The next family on the list is told when a place opens" },
            { text: "Replies come back to the register" },
          ],
        },
        {
          title: "Make-ups",
          items: [
            { text: "A make-up offered after an excused absence" },
            { text: "Every change is kept on the record" },
          ],
        },
      ],
    },
    {
      _type: "moduleSplit",
      _key: "families",
      eyebrow: "Families",
      title: "Tell families once. They see it before they ask",
      titleMark: "see it before they ask",
      quote:
        "Friday, 15:50. The hall is shut, three parents are already driving, and the only message is a text from a coach's own phone.",
      quoteStyle: "pain",
      body: "Cancel or move the session on the calendar. Every family on the team gets one notice, and their replies, absences and cover requests come back to the register.",
      checks: [
        "One notice per family, listing every date that moved",
        "Going and can't-make-it replies on the session",
        "Absence notices and streak alerts reach the coach",
      ],
      link: { label: "See messages and community", href: "/product/messaging" },
      scene: "plain",
      shot: shot(
        "schedule-families",
        1600,
        1691,
        "Notices on a guardian's phone that a session moved and another was cancelled, the coach's absence alerts, and the notice to U14 Girls volleyball sent to 14 of 14 families with their replies",
      ),
      phoneShot: shot(
        "schedule-families-phone",
        1050,
        1443,
        "A notice that a session moved, and the notice to U14 Girls volleyball sent to every family with their replies",
      ),
    },
    {
      _type: "moduleCards",
      _key: "calendar-sync",
      headLayout: "split",
      anchor: "calendar-sync",
      eyebrow: "Calendar sync",
      title: "The timetable in the calendars families already use",
      titleMark: "in the calendars families already use",
      lede: "Every team, coach and athlete gets a private calendar feed to subscribe to, and coaches can sync with their own Google Calendar. Microsoft 365 is next.",
      cards: [
        {
          title: "Calendar feeds",
          items: [
            { text: "Feeds for families, athletes, coaches and teams" },
            { text: "Moves and cancellations arrive in the feed" },
          ],
        },
        {
          title: "Google Calendar",
          items: [
            { text: "Works with", logos: ["Google Calendar"] },
            { text: "Two-way sync with a coach's own calendar" },
          ],
        },
        {
          title: "Microsoft 365",
          items: [
            { text: "Works with", logos: ["Microsoft 365"] },
            { text: "Planned after Google Calendar" },
          ],
        },
      ],
    },
    {
      _type: "moduleChecklist",
      _key: "checklist",
      eyebrow: "Built for how you work",
      title: "Everything the week needs",
      lede: "The detail that keeps a timetable honest, from the first draft to the locked register.",
      layout: "columns",
      groups: [
        {
          title: "Timetable",
          icon: "calendar",
          items: [
            { text: "Schedule builder with series, and move or cancel by scope" },
            { text: "Live clash checks for spaces, coaches and athletes" },
            { text: "Season calendar with breaks and windows, and season rollover" },
            { text: "Calendar feeds for families, athletes, coaches and teams" },
            { text: "Term builder, every date previewed" },
          ],
        },
        {
          title: "Attendance",
          icon: "checklist",
          items: [
            { text: "Registers at the desk and on the coach's phone" },
            { text: "Locked registers, with corrections kept on the record" },
            { text: "Absence notices from families, and absence streak alerts" },
            { text: "Session bookings, waitlists and make-ups" },
            { text: `Private sessions, on ${ACADEMY_PLANS.pro.name} and above` },
          ],
        },
        {
          title: "Spaces and matches",
          icon: "pin",
          items: [
            { text: "Facility and resource bookings, hires and deposits" },
            { text: "Ratio rules with cover found and asked" },
            { text: "Matches with call-up, away venue and meeting point" },
            {
              text: "Calendar sync",
              logos: ["Google Calendar", "Microsoft 365"],
            },
            { text: "Gate log and tap cards" },
            { text: "Maps for venue and directions" },
          ],
        },
      ],
    },
    {
      _type: "moduleCase",
      _key: "case",
      tone: "night",
      eyebrow: "Sample case",
      eyebrowNote: "An invented academy, sample data",
      title: "How a hired court is caught",
      sample: "Sample",
      kicker: "Elite Sports Academy · U14 Girls volleyball · Thursday 4 February",
      caseTitle: "A hired court, caught while the term is built",
      steps: [
        {
          lead: "The builder flags Thu 4 Feb.",
          text: "Court 1 is hired 16:00 to 18:00 by Gulf Corporate League.",
        },
        { lead: "Mariam moves the date to Court 2,", text: "which is free, in one tap." },
        {
          lead: "14 families get one notice,",
          text: "and Omar opens a register that is ready at 16:30.",
        },
      ],
      shot: shot(
        "schedule-case",
        1600,
        1465,
        "The schedule builder showing the blocked Thursday 4 February date with a button to use Court 2",
      ),
      phoneShot: shot(
        "schedule-case-phone",
        1050,
        1263,
        "The schedule builder showing the blocked Thursday 4 February date with a button to use Court 2",
      ),
      footnote:
        "Sample data: Elite Sports Academy is an invented academy. Names, times and pitches are made up for this page.",
    },
    {
      _type: "moduleSiblings",
      _key: "siblings",
      title: "Keep exploring Run the day",
      all: PLATFORM,
      prevLabel: PREVIOUS,
      nextLabel: NEXT,
      prev: {
        name: "Staff and workforce",
        href: "/product/staff",
        brief: "Roles, credentials, photos",
      },
      next: {
        name: "Front desk",
        href: "/product/front-desk",
        brief: "Check-in, visitors and till",
      },
    },
    closing(
      "Schedule and attendance",
      "See the clash before Thursday",
      "before Thursday",
      "Book a demo and we'll build one of your weeks with you, with your own pitches, coaches and teams.",
    ),
  ],
};

/* --------------------------------------------------------------------------------- front desk */

const FRONT_DESK: PageDoc = {
  _type: "page",
  _id: "page.product-front-desk",
  slug: "product-front-desk",
  path: "/product/front-desk",
  title: "Front desk",
  seo: {
    title: "Front desk",
    description:
      "A desk board that shows who is arriving, who is waiting and what needs a decision; a check-in station locked to a PIN; visitors with a badge and an escort; and a till that counts itself.",
  },
  sections: [
    {
      _type: "moduleHero",
      _key: "hero",
      eyebrow: "Front desk",
      title: "Stop running the door from a clipboard",
      titleMark: "from a clipboard",
      markStyle: "ink",
      bleed: true,
      body: "At 16:20 there is a queue, a guardian with the wrong pickup code, a trial family with a form, and cash in a drawer nobody has counted. The desk board shows who is arriving, who is waiting and what needs a decision, and the till counts itself.",
      ctas: [DEMO, TRIAL],
      shot: shot(
        "front-desk-hero",
        1600,
        668,
        "The desk board for the sample Elite Sports Academy: live figures, a check-in box, three things that need the front desk, the check-in station locked to a PIN and a printed receipt for day passes",
      ),
      phoneShot: shot(
        "front-desk-hero-phone",
        1050,
        1017,
        "A check-in tablet with arrivals ticking in, and the till receipt for a day pass",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "door",
      headLayout: "split",
      anchor: "check-in",
      eyebrow: "At the door",
      title: "Check in, sign in and hand over, without a paper list",
      titleMark: "without a paper list",
      lede: "Type a name or scan a pass and the athlete lands on the register. Visitors get a badge and an escort, and one who stays past their time is flagged. A check-in station in a browser tab locks to a PIN, so the tablet by the door can only check people in.",
      layout: "two",
      figures: [
        {
          title: "Everyone at the desk, in one list",
          body: "Guardians, trial families and visitors wait here with what each one needs, and a button to do it.",
          shot: shot(
            "front-desk-door-1",
            1560,
            948,
            "The At the desk list with four people: a guardian needing a pickup code, a trial family, a visitor needing a badge and a pickup with its code matched, each with its button",
          ),
          phoneShot: shot(
            "front-desk-door-1-phone",
            1380,
            1008,
            "The At the desk list with four people: a guardian needing a pickup code, a trial family, a visitor needing a badge and a pickup with its code matched, each with its button",
          ),
        },
        {
          title: "Visitors with an escort",
          body: "Badge numbers, who they are here to see, an escort where children are, and a flag for an overstay.",
          shot: shot(
            "front-desk-door-3",
            1600,
            660,
            "The visitor log with four visitors: badge, who they are here to see, escort, time in, status with an overstay flag, and the action for each",
          ),
          phoneShot: shot(
            "front-desk-door-3-phone",
            1320,
            1299,
            "The visitor log with four visitors: badge, escort and status with an overstay flag",
          ),
        },
      ],
    },
    {
      _type: "moduleSplit",
      _key: "kiosk",
      anchor: "kiosk",
      eyebrow: "Kiosk",
      title: "A check-in station that locks itself",
      titleMark: "that locks itself",
      lede: "Run check-in from a tablet by the door, in a browser tab. It locks to a PIN, locks again after a quiet spell, and can only check people in.",
      groups: [
        {
          title: "At the door",
          items: [
            { text: "Look up by name, phone number or pass code" },
            { text: "Scan a pass, and undo the last check-in" },
          ],
        },
        {
          title: "Locked down",
          items: [
            { text: "A PIN opens the station" },
            { text: "It locks again after an idle spell and after wrong PINs" },
          ],
        },
      ],
      scene: "tablet",
      shot: {
        frame: "tablet",
        src: "/shots/modules/front-desk-kiosk.webp",
        width: 1600,
        height: 1118,
        alt: "The check-in station locked behind a PIN, two digits entered and the next cell waiting, with a keypad",
      },
      phoneShot: {
        frame: "tablet",
        src: "/shots/modules/front-desk-kiosk-phone.webp",
        width: 972,
        height: 678,
        alt: "The check-in station locked behind a PIN, two digits entered and the next cell waiting, with a keypad",
      },
    },
    {
      _type: "moduleCards",
      _key: "visitors",
      headLayout: "center",
      anchor: "visitors",
      eyebrow: "Visitors",
      title: "Everyone on site has a badge and an escort",
      titleMark: "has a badge and an escort",
      lede: "Visitors sign in with a badge, the person they are here to see and an escort. One who stays past their time is flagged on the desk board.",
      cards: [
        {
          title: "Sign in",
          items: [{ text: "Name, badge, host and escort" }, { text: "The reason for the visit" }],
        },
        {
          title: "On site",
          items: [{ text: "A live visitor log for the desk" }, { text: "Overstays flagged" }],
        },
        {
          title: "Sign out",
          items: [{ text: "Time in and time out kept" }, { text: "The badge is handed back" }],
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "till",
      headLayout: "split",
      anchor: "till",
      eyebrow: "At the till",
      title: "Take payments, and close the day with a count",
      titleMark: "close the day with a count",
      lede: "Walk-ins and day passes are sold at the desk, by cash or card, with a numbered receipt. The till opens with a counted float and closes against what it should hold, and a second person reviews any difference.",
      layout: "two",
      figures: [
        {
          title: "A till that knows what it holds",
          body: "Float, cash, card and cash-outs add up to what the drawer should hold, before anyone counts it.",
          shot: shot(
            "front-desk-till-1",
            1600,
            982,
            "The till with float, cash taken, card terminal, cash out and expected in the drawer",
          ),
          phoneShot: shot(
            "front-desk-till-1-phone",
            1050,
            903,
            "The till with float, cash taken, card terminal, cash out and expected in the drawer",
          ),
        },
        {
          title: "Walk-ins and day passes",
          body: "Sell a pass at the desk, see how many are left, and let the person in.",
          shot: shot(
            "front-desk-till-2",
            1470,
            1263,
            "Day passes today with open swim and gym floor sold against what is left",
          ),
          phoneShot: shot(
            "front-desk-till-2-phone",
            1050,
            1023,
            "Day passes today with open swim and gym floor sold against what is left",
          ),
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "approvals",
      headLayout: "split",
      eyebrow: "Approvals and guests",
      title: "Decisions and walk-in families, in one inbox and one flow",
      titleMark: "in one inbox and one flow",
      lede: "Eight kinds of request wait in one approvals inbox, from refunds to transfers, oldest first. When a guest family walks in, the desk adds the guardian, the child's consent, the session and the price, then takes payment.",
      figures: [
        {
          title: "One inbox for the desk",
          body: "Refunds, transfers, documents, leave and extra sessions, each decided here or opened where it lives.",
          shot: shot(
            "front-desk-approvals-1",
            1440,
            1293,
            "The approvals inbox, oldest first, with refund, transfer, document, leave, extra session and coach clash requests, each with its priority and a Decide button",
          ),
        },
        {
          title: "Book a guest from the desk",
          body: "Guardian, child and consent, then the session and the price before any money is taken.",
          shot: shot(
            "front-desk-approvals-2",
            1320,
            1278,
            "The first step of booking a guest family at the desk: the child's name, date of birth, guest until, three consents and the button to the session step",
          ),
        },
        {
          title: "Tap to Pay and the desktop app",
          body: "Card payments on the phone, and a desktop app that prints badges and receipts, are included.",
          shot: shot(
            "front-desk-approvals-3",
            1320,
            735,
            "Tap to Pay on iPhone, the desktop app with printing and the reception display, each with its status",
          ),
        },
      ],
    },
    {
      _type: "moduleSplit",
      _key: "drawer",
      eyebrow: "The drawer",
      title: "Cash in a drawer, counted and checked",
      titleMark: "counted and checked",
      quote:
        "Saturday, 18:05. The drawer is short, the float was never counted, and the person who closed the till is the one who checked it.",
      quoteStyle: "pain",
      body: "A counted float opens the till. Closing compares cash, card and cash-outs with what the till should hold, and a second person reviews any difference before the Z-report is final.",
      checks: [
        "Receipts numbered in order across the academy",
        "Cash in and cash out with a reason",
        "Four-eyes review before a Z-report is final",
      ],
      link: { label: "See Academorix Pay", href: "/product/payments" },
      scene: "plain",
      shot: shot(
        "front-desk-drawer",
        1600,
        1557,
        "The Z-report for Saturday 14 November with two tills closed, and the close till dialog with a difference over the limit sent to a second person for review",
      ),
      phoneShot: shot(
        "front-desk-drawer-phone",
        1170,
        1623,
        "The Z-report for Saturday with two tills closed and the variance signed off",
      ),
    },
    {
      _type: "moduleChecklist",
      _key: "checklist",
      eyebrow: "Built for how you work",
      title: "Everything the door needs",
      lede: "From the first athlete through the gate to the last receipt of the day.",
      layout: "columns",
      groups: [
        {
          title: "At the door",
          icon: "qr",
          items: [
            { text: "Desk board and desk check-in" },
            { text: "Check-in station in the browser, PIN locked, with kiosk mode" },
            { text: "Visitors log with badges, escort and overstay flags" },
            { text: "Walk-ins and day passes" },
            { text: "Pickup release at the desk, see Guardian safety" },
            { text: "Desktop app for Mac, Windows and Linux, with printing" },
          ],
        },
        {
          title: "At the till",
          icon: "receipt",
          items: [
            { text: "Cashier till: open, close and Z-report" },
            { text: "Four-eyes review of the closing count" },
            { text: "Card terminal, pay link or QR, card on file" },
            { text: "Cash in and cash out against the drawer" },
            { text: "Tap to Pay on iPhone", logos: ["Stripe"] },
          ],
        },
        {
          title: "Decisions",
          icon: "check",
          items: [
            { text: "Desk approvals inbox with eight request kinds" },
            { text: "Front desk books a guest: guardian, consent, session, pay" },
            { text: "A needs-you list for unpaid invoices and missing signatures" },
            { text: "Reception display and wall dashboard" },
          ],
        },
      ],
    },
    {
      _type: "moduleCase",
      _key: "case",
      tone: "night",
      eyebrow: "Sample case",
      eyebrowNote: "An invented academy, sample data",
      title: "A busy Saturday at the desk",
      sample: "Sample",
      kicker: "Elite Sports Academy · Downtown Sports Park · 16:20",
      caseTitle: "A pickup code and a trial family, at the same time",
      steps: [
        {
          lead: "Fatima is at the desk",
          text: "to collect Zayd and needs a code, so Noor enters it.",
        },
        {
          lead: "The Clarke family arrives for Adam's trial.",
          text: "Noor checks him in to the 16:30 session.",
        },
        {
          lead: "A visitor for Mariam gets a badge,",
          text: "and the till is counted when the doors close.",
        },
      ],
      shot: shot(
        "front-desk-case",
        1600,
        962,
        "The At the desk list with a guardian needing a code, a trial family and a visitor needing a badge",
      ),
      phoneShot: shot(
        "front-desk-case-phone",
        1050,
        1263,
        "The At the desk list with a guardian needing a code, a trial family and a visitor needing a badge",
      ),
      footnote:
        "Sample data: Elite Sports Academy is an invented academy. Names, times and amounts are made up for this page.",
    },
    {
      _type: "moduleSiblings",
      _key: "siblings",
      title: "Keep exploring Run the day",
      all: PLATFORM,
      prevLabel: PREVIOUS,
      nextLabel: NEXT,
      prev: {
        name: "Schedule and attendance",
        href: "/product/schedule",
        brief: "Timetables and registers",
      },
      next: {
        name: "Enrolment and people",
        href: "/product/enrolment",
        brief: "Leads, trials, registration",
      },
    },
    closing(
      "Front desk",
      "Count the till before you leave",
      "before you leave",
      "Book a demo and we'll set up a desk board on your own sessions, with your door and your till.",
    ),
  ],
};

/* ---------------------------------------------------------------------------------- enrolment */

const ENROLMENT: PageDoc = {
  _type: "page",
  _id: "page.product-enrolment",
  slug: "product-enrolment",
  path: "/product/enrolment",
  title: "Enrolment and people",
  seo: {
    title: "Enrolment and people",
    description:
      "Every enquiry gets a card, an owner and a next step; trials end in a verdict, a waitlist keeps its order, and registration arrives as answers to your own form, ready to accept.",
  },
  sections: [
    {
      _type: "moduleHero",
      _key: "hero",
      eyebrow: "Enrolment and people",
      title: "From first enquiry to enrolled, nothing gets lost",
      titleMark: "nothing gets lost",
      markStyle: "slab",
      body: "Enquiries die in DMs and registration is a paper form. Academorix gives every enquiry a card, an owner and a next step, then carries the family from a trial to a registered athlete, with their guardians, documents and signatures.",
      ctas: [DEMO, { label: "See how registration works", href: "#registration-forms" }],
      sceneHeight: 650,
      shot: shot(
        "enrolment-hero",
        1600,
        1015,
        "The Leads board in the console: seven stages from New to Lost, each lead with its child, source, next step, owner and due date, beside a completed registration and a lead that went from enquiry to trial to registered",
      ),
      board: {
        label:
          "The enrolment pipeline in the console: five stages from New enquiry to Registered, each card with the child, the owner, the date and one status chip; a card moves from Trial done to Offer sent",
        heading: "Enrolment",
        subheading:
          "Enquiries, trials and registrations in one pipeline, by stage. 22 open, 3 follow-ups due, 7 registrations waiting for review.",
        columns: [
          {
            title: "New enquiry",
            tone: "neutral",
            count: 6,
            more: "Add enquiry",
            cards: [
              {
                title: "Yousef",
                meta: "Age 9 · Football",
                date: "13 Nov",
                chip: { label: "Unassigned 2 h", tone: "warn" },
              },
              {
                title: "Noura",
                meta: "Age 6 · Swimming",
                owner: "Noor Kareem",
                date: "11 Nov",
                chip: { label: "Overdue 2 d", tone: "bad" },
              },
              {
                title: "Grace Mensah",
                meta: "Adult · Tennis",
                date: "12 Nov",
                chip: { label: "Unassigned 1 d", tone: "warn" },
              },
              {
                title: "Anaya",
                meta: "Age 8 · Tennis",
                owner: "Noor Kareem",
                date: "13 Nov",
                chip: { label: "Contacted", tone: "neutral" },
              },
            ],
          },
          {
            title: "Trial booked",
            tone: "warn",
            count: 4,
            more: "Book a trial",
            cards: [
              {
                title: "Leen Odeh",
                meta: "Age 10 · U12 Girls",
                owner: "Noor Kareem",
                date: "14 Nov",
                chip: { label: "Tomorrow 10:00", tone: "warn" },
              },
              {
                title: "Lana Barakat",
                meta: "Age 11 · U12 Girls",
                owner: "Noor Kareem",
                date: "14 Nov",
                chip: { label: "Tomorrow 10:00", tone: "warn" },
              },
              {
                title: "Luka",
                meta: "Age 9 · Football",
                owner: "Noor Kareem",
                date: "14 Nov",
                chip: { label: "Confirm time", tone: "warn" },
              },
              {
                title: "Ayaan",
                meta: "Age 8 · Swimming",
                owner: "Noor Kareem",
                date: "10 Nov",
                chip: { label: "Did not attend", tone: "bad" },
              },
            ],
          },
          {
            title: "Trial done",
            tone: "info",
            count: 2,
            cards: [
              {
                title: "Hamad",
                meta: "Age 9 · Football",
                owner: "Omar Haddad",
                date: "7 Nov",
                chip: { label: "Waiting 6 d", tone: "warn" },
              },
              {
                title: "Reem Taha",
                meta: "Age 11 · U12 Girls",
                owner: "Omar Haddad",
                date: "7 Nov",
                chip: { label: "Outcome due", tone: "warn" },
              },
            ],
          },
          {
            title: "Offer sent",
            tone: "accent",
            count: 2,
            cards: [
              {
                title: "Zara Khan",
                meta: "Age 11 · U12 Girls",
                owner: "Omar Haddad",
                date: "7 Nov",
                chip: { label: "Offer open", tone: "ok" },
                moveFrom: 2,
              },
              {
                title: "Mira Saad",
                meta: "Age 11 · U12 Girls",
                owner: "Noor Kareem",
                date: "15 Nov",
                chip: { label: "2 d 4 h left", tone: "warn" },
              },
            ],
          },
          {
            title: "Registered",
            tone: "ok",
            count: 7,
            more: "Enrolled this term: 7",
            cards: [
              {
                title: "Rania Saeed",
                meta: "Age 11 · U12 Girls",
                owner: "Noor Kareem",
                date: "10 Nov",
                chip: { label: "In review 3 d", tone: "warn" },
              },
              {
                title: "Ziad Hamdi",
                meta: "Age 9 · U10 Boys",
                owner: "Noor Kareem",
                date: "13 Nov",
                chip: { label: "Duplicate?", tone: "warn" },
              },
              {
                title: "Jana Khoury",
                meta: "Age 12 · Swimming",
                owner: "Noor Kareem",
                date: "12 Nov",
                chip: { label: "To review", tone: "neutral" },
              },
            ],
          },
        ],
      },
      phoneShot: shot(
        "enrolment-hero-phone",
        1050,
        966,
        "A lead moving from enquiry to trial to registered, with the registration form complete and signed",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "leads",
      headLayout: "center",
      layout: "wideTwo",
      anchor: "leads-and-trials",
      eyebrow: "Overview",
      title: "One board for everyone who asked",
      lede: "A lead keeps its source, the family's consent and every call, so the next person never starts from zero. Trials, verdicts and the waitlist sit on the same board, in the same order your front desk already thinks in.",
      phoneLede:
        "A lead keeps its source, the family's consent and every call, so the next person never starts from zero.",
      figures: [
        {
          title: "A trial ends in a verdict",
          plan: PRO_AND_UP,
          body: "The team's coach marks who came and gives the outcome. An offer or a waitlist place follows.",
          shot: shot(
            "enrolment-leads-2",
            1152,
            993,
            "The trial board for U12 Girls with invited, attended and offer columns",
          ),
          board: {
            label:
              "The U12 Girls trial on Saturday 14 November: the session with its places and coach, then the trial board with Trial booked, Trial done, Offer sent and Registered; Zara Khan moves from Trial done to Offer sent",
            session: {
              team: "U12 Girls",
              detail: "Football · age 10 to 12",
              when: "Sat 14 Nov · 10:00 to 11:00",
              chip: { label: "Tomorrow", tone: "warn" },
              place: "Pitch 2 · Downtown Sports Park · 2 of 12 invited · 1 booked from Leads",
              placesLabel: "Places left",
              placesValue: "1 place left",
              fill: 94,
              fillLabel: "16 of 18 places enrolled, 1 held by an open offer, 1 free",
              placesNote:
                "18 places · 16 enrolled · 1 held by an open offer · 4 waiting on the waitlist",
              coach: "Omar Haddad",
              coachNote: "Coach · marks who came",
            },
            columns: [
              {
                title: "Trial booked",
                note: "Coming tomorrow",
                tone: "warn",
                count: 2,
                cards: [
                  {
                    title: "Leen Odeh",
                    meta: "Age 10 · U12 Girls",
                    owner: "Noor Kareem",
                    date: "14 Nov",
                    chip: { label: "Tomorrow 10:00", tone: "warn" },
                  },
                  {
                    title: "Lana Barakat",
                    meta: "Age 11 · U12 Girls",
                    owner: "Noor Kareem",
                    date: "14 Nov",
                    chip: { label: "Tomorrow 10:00", tone: "warn" },
                  },
                ],
              },
              {
                title: "Trial done",
                note: "Came, outcome not given",
                tone: "info",
                count: 2,
                cards: [
                  {
                    title: "Reem Taha",
                    meta: "Age 11 · U12 Girls",
                    owner: "Omar Haddad",
                    date: "7 Nov",
                    chip: { label: "Outcome due", tone: "warn" },
                  },
                  {
                    title: "Tala Yousef",
                    meta: "Age 12 · U12 Girls",
                    owner: "Omar Haddad",
                    date: "7 Nov",
                    chip: { label: "Did not attend", tone: "bad" },
                  },
                ],
              },
              {
                title: "Offer sent",
                note: "Holds a place",
                tone: "accent",
                count: 2,
                cards: [
                  {
                    title: "Zara Khan",
                    meta: "Age 11 · U12 Girls",
                    owner: "Omar Haddad",
                    date: "7 Nov",
                    chip: { label: "Offer open", tone: "ok" },
                    moveFrom: 1,
                  },
                  {
                    title: "Nadia Karim",
                    meta: "Age 10 · U12 Girls",
                    owner: "Noor Kareem",
                    date: "16 Nov",
                    chip: { label: "2 d 4 h left", tone: "warn" },
                  },
                ],
              },
              {
                title: "Registered",
                note: "Guardian completed the registration",
                tone: "ok",
                count: 1,
                cards: [
                  {
                    title: "Mira Saad",
                    meta: "Age 11 · U12 Girls",
                    owner: "Noor Kareem",
                    date: "15 Nov",
                    chip: { label: "Registered", tone: "ok" },
                  },
                ],
              },
            ],
          },
        },
        {
          title: "Every enquiry has an owner",
          phoneHide: true,
          plan: PRO_AND_UP,
          body: "Source, consent and every call stay on the lead. Follow-ups show who is due today.",
          shot: shot(
            "enrolment-leads-1",
            1152,
            993,
            "A lead card showing the child, the owner, marketing consent and the call history",
          ),
        },
        {
          title: "A waitlist that keeps its order",
          plan: PRO_AND_UP,
          body: "Siblings first, then returning athletes, then the order they joined. A free place is offered within minutes.",
          shot: shot(
            "enrolment-leads-3",
            1152,
            993,
            "The U12 Girls waitlist with the next child in line",
          ),
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "registration",
      headLayout: "split",
      anchor: "registration-forms",
      eyebrow: "Registration",
      panel: true,
      title: "Registration you review, not retype",
      lede: "Requests arrive from the family app and your public link with the answers to your own form. You see duplicates and age problems before you decide, and accepting creates the athlete, the membership and the first invoice in one step.",
      phoneLede:
        "Duplicates and age problems show before you decide. Accepting creates the athlete, the membership and the first invoice.",
      layout: "two",
      figures: [
        {
          title: "Six states, five decisions",
          body: "Accept, add to the waitlist, ask for more, decline or mark in review. The family reads exactly what you wrote.",
          shot: shot(
            "enrolment-registration-1",
            1600,
            959,
            "The registration queue with a request open: answers, a duplicate warning and the decision buttons",
          ),
        },
        {
          title: "Your own registration form",
          body: "Add your questions, show them by programme and keep every version. Each answer remembers the form version it was given on.",
          shot: shot(
            "enrolment-registration-2",
            1470,
            1233,
            "The academy registration form at version 3 with its questions",
          ),
        },
      ],
    },
    {
      _type: "moduleSplit",
      _key: "waitlist",
      anchor: "waitlist-and-offers",
      eyebrow: "When a place frees up",
      title: "The next child in line is told, not forgotten",
      quote: "“A place frees up and nobody remembers who was next.”",
      quoteStyle: "quote",
      body: "Spreadsheets forget, and a message that never gets answered keeps a place empty. Academorix keeps the order, makes the offer and watches the clock for you.",
      phoneBody: "Academorix keeps the order, makes the offer and watches the clock for you.",
      points: [
        {
          icon: "persons",
          title: "Offers go out in order",
          body: "Sibling, returning, then join day. Out of turn needs a reason on record.",
        },
        {
          icon: "clock",
          title: "A 72-hour hold",
          body: "The place is held while the family decides, then it passes to the next child.",
        },
        {
          icon: "card",
          title: "Payment follows the yes",
          body: "The payment link goes out after acceptance, and the offer shows paid or awaiting payment.",
        },
      ],
      scene: "bleed",
      shot: shot(
        "enrolment-waitlist",
        1600,
        1154,
        "The offers list: each offer with its status, time left, deadline and payment state",
      ),
      phoneShot: shot(
        "enrolment-waitlist-phone",
        1110,
        1263,
        "The offers list with each offer's status, time left and deadline",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "families",
      headLayout: "center",
      anchor: "documents-and-e-signatures",
      eyebrow: "People and paperwork",
      title: "Families, documents and signatures",
      lede: "Guardians, households and the paperwork around a child live on one record. Staff see what they need to enrol, and nothing about another family's children.",
      phoneLede: "Guardians, households and paperwork live on one record.",
      figures: [
        {
          title: "One household, every guardian",
          // WhatsApp invites are Coming: production has no WhatsApp number yet (ACA-2971).
          body: "Parents, co-guardians and children on one family account. Invite by SMS and the app does the rest. WhatsApp invites are coming.",
          shot: shot(
            "enrolment-families-1",
            1152,
            1023,
            "A household with two guardians, a grandparent invited by WhatsApp and two children",
          ),
        },
        {
          title: "Documents checked, not chased",
          body: "File slots per programme, reasoned rejection and reminders before anything expires.",
          shot: shot(
            "enrolment-families-2",
            1152,
            1023,
            "The document check table with verified, missing and expired documents per athlete",
          ),
        },
        {
          title: "Signatures that stay signed",
          body: `E-signatures on waivers and consents, ${ADD_ONS.e_signatures.fairUse} on every plan. Immutable once signed.`,
          shot: shot(
            "enrolment-families-3",
            1152,
            1023,
            "A signed participation waiver with the signature, the time and the co-guardian who can view it",
          ),
        },
      ],
    },
    {
      _type: "moduleChecklist",
      _key: "checklist",
      eyebrow: "Built for how you work",
      title: "Everything enrolment needs, nothing it does not",
      phoneTitle: "Everything enrolment needs",
      layout: "rows",
      groups: [
        {
          title: "Leads and trials",
          icon: "target",
          note: "From the first message to a verdict.",
          items: [
            { text: "Leads board, seven stages", plan: PRO_AND_UP },
            { text: "Source and marketing consent on every lead" },
            { text: "Follow-ups with an owner and a date" },
            { text: "Trial booking and the coach's verdict", plan: PRO_AND_UP },
            { text: "Trial candidates invited from Leads" },
            { text: "Convert a trial to a registration" },
          ],
        },
        {
          title: "Registration",
          icon: "file",
          note: "Requests from the app and your public link.",
          items: [
            { text: "Six states, five decisions" },
            { text: "Your own questions, kept by version" },
            { text: "Duplicate and age checks before you accept" },
            { text: "Accepting creates the athlete, membership and first invoice" },
            { text: "Register an athlete yourself, in six steps" },
            { text: "Decline reason delivered to the guardian" },
          ],
        },
        {
          title: "Waitlist and offers",
          icon: "clock",
          note: "Places that fill themselves.",
          items: [
            { text: "Queue order: siblings, returning, join day", plan: PRO_AND_UP },
            { text: "72-hour holds and automatic offers", plan: PRO_AND_UP },
            { text: "Offer out of turn, with a reason" },
            { text: "Payment link after acceptance" },
            { text: "Season windows, breaks and rollover" },
            { text: "Extend or withdraw an open offer" },
          ],
        },
        {
          title: "Families and people",
          icon: "persons",
          note: "One record for each family.",
          items: [
            { text: "Guardians, households and family links" },
            { text: "Family invites by SMS" },
            // Listed with the Coming chip until production has a WhatsApp number (ACA-2971).
            { text: "Family invites by WhatsApp", status: "coming" },
            { text: "Athlete status and team transfers" },
            { text: "Append-only history of every change" },
            { text: "Document check with file slots and reasoned rejection" },
            { text: "E-signatures and document expiry reminders" },
            { text: "Academorix ID, one person across academies" },
            { text: "People 360 records" },
            { text: "Bulk import of athletes, guardians, staff and teams" },
          ],
        },
      ],
    },
    {
      _type: "moduleCase",
      _key: "case",
      eyebrow: "A sample day",
      title: "What it looks like at an academy",
      sample: "Sample",
      kicker: "Elite Sports Academy",
      kickerNote: "a fictional academy for illustration",
      caseTitle: "A place frees up on Saturday and is filled by Sunday",
      caseStyle: "display",
      body: "U12 Girls had one free place and four children waiting. Nobody opened a spreadsheet.",
      steps: [
        {
          time: "15:45",
          lead: "An offer expires unanswered",
          text: "The place goes back to the queue, and the queue is checked within minutes.",
        },
        {
          time: "15:49",
          lead: "The next child is offered it",
          text: "Salma is a sibling of a current athlete, so she is first. Her family has a 72-hour hold.",
        },
        {
          time: "Sun",
          lead: "The family accepts in the app",
          text: "The payment link follows, and the registration is complete.",
        },
      ],
      shot: shot(
        "enrolment-case",
        1600,
        1664,
        "The U12 Girls waitlist with an offer sent to the next child in line",
      ),
    },
    {
      _type: "moduleSiblings",
      _key: "siblings",
      title: "Keep exploring Run the day",
      all: PLATFORM,
      prevLabel: PREVIOUS,
      nextLabel: NEXT,
      prev: {
        name: "Front desk",
        href: "/product/front-desk",
        brief: "Check-in, visitors and till",
      },
      next: { name: "Guardian safety", href: "/safety", brief: "Pickup codes, medical cards" },
    },
    closing(
      "Enrolment and people",
      "Give every enquiry a next step",
      "a next step",
      "Book a demo and we will put your real enquiries on the board, from the website form to the front desk, with you.",
    ),
  ],
};

/* -------------------------------------------------------------------------------------- staff */

const STAFF: PageDoc = {
  _type: "page",
  _id: "page.product-staff",
  slug: "product-staff",
  path: "/product/staff",
  title: "Staff and workforce",
  seo: {
    title: "Staff and workforce",
    description:
      "Every staff record, role, credential and official photo in one place. A coach whose certificate has run out is never assigned; tasks, checklists and the duty rota are coming in the Workforce add-on, and inventory comes with each plan.",
  },
  sections: [
    {
      _type: "moduleHero",
      _key: "hero",
      eyebrow: "Staff and workforce",
      title: "Is this coach cleared today?",
      titleMark: "cleared today",
      markStyle: "slab",
      body: "An expired first aid should never reach the pool deck. Academorix keeps every staff record, role, credential and official photo in one place, and will not assign a coach whose certificate has run out. Tasks, checklists and the duty rota are coming in the Workforce add-on, and inventory comes with each plan.",
      ctas: [DEMO, { label: "See credentials and photos", href: "#credentials-and-verification" }],
      shot: shot(
        "staff-hero",
        1600,
        880,
        "The credentials list in the console: each staff member with background check, coaching licence, first aid and safeguarding training, an official photo with the verified mark, and a Can't be assigned status where one has expired; beside it Omar Haddad's card, cleared today, and the opening checklist for Downtown Sports Park",
      ),
      phoneShot: shot(
        "staff-hero-phone",
        1050,
        2280,
        "Omar Haddad, head coach: official photo with the verified mark, cleared today, with his credentials, and today's opening checklist",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "roles",
      headLayout: "center",
      anchor: "staff-and-roles",
      eyebrow: "Overview",
      title: "Everyone who works with your children, on one record",
      lede: "Invite staff, give each role exactly the reach it needs, and move people between branches with the history kept. Each person arrives through a short first run that ends with their official photo and their credentials.",
      phoneLede:
        "Invite staff, give each role the reach it needs, and move people between branches with the history kept.",
      figures: [
        {
          title: "Roles with a reach",
          body: "Owner, admin, coach, front desk and your own custom roles, each limited to the branches you choose. Medical staff stay restricted.",
          shot: shot(
            "staff-roles-1",
            1152,
            1083,
            "The roles list with the Front desk role open: permissions as switches and the two branches it reaches",
          ),
        },
        {
          title: "Invitations and a first run",
          body: "Invite by email. A new coach confirms their phone, takes an official photo and adds credentials before their first session.",
          shot: shot(
            "staff-roles-2",
            1152,
            1083,
            "The people list with active staff, an invitation not yet opened and the first-run steps",
          ),
        },
        {
          title: "Transfers that keep the history",
          body: "Whoever manages the new branch approves. Access moves on the day, and every assignment stays on the record.",
          shot: shot(
            "staff-roles-3",
            1152,
            1083,
            "A staff transfer waiting for approval with the assignment history underneath",
          ),
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "credentials",
      headLayout: "split",
      anchor: "credentials-and-verification",
      eyebrow: "Credentials and photos",
      title: "Cleared to work with children, shown not assumed",
      lede: "Background check, coaching licence, first aid and safeguarding training are recorded with their dates, and only the last four of a reference are kept. Expiry shows on the list and blocks assignment, and every approved official photo carries the verified mark.",
      phoneLede:
        "Expiry shows on the list and blocks assignment. Every approved official photo carries the verified mark.",
      layout: "two",
      figures: [
        {
          title: "Credentials at a glance",
          body: "Valid, expiring and expired in one table. Renew or add from the row, and see who cannot be assigned today.",
          shot: shot(
            "staff-credentials-1",
            1600,
            1169,
            "The credentials table with five staff, their four credentials and who cannot be assigned",
          ),
        },
        {
          title: "One approved photo, reviewed",
          body: "Choose whether a missing photo only warns or also blocks new assignments. Nobody already assigned is removed.",
          shot: shot(
            "staff-credentials-2",
            1470,
            1572,
            "The staff photo review queue with approve and reject, a rejection reason and the warn or block setting",
          ),
        },
      ],
    },
    {
      _type: "moduleSplit",
      _key: "expiry",
      eyebrow: "When a credential expires",
      title: "An expired first aid never reaches the pool deck",
      quote: "“Is this coach cleared today, and did anyone check the AED?”",
      quoteStyle: "quote",
      body: "A certificate in a drawer cannot warn you that it ran out on Monday. Academorix checks the dates on the server every time someone is assigned, so the answer does not depend on who remembered.",
      phoneBody: "Academorix checks the dates on the server every time someone is assigned.",
      points: [
        {
          icon: "shield",
          title: "Blocked at the moment of assigning",
          body: "An expired or missing credential keeps a coach off teams, sessions and private sessions.",
        },
        {
          icon: "clock",
          title: "Renewals shown before they bite",
          body: "Expiring credentials are flagged on the list, with Renew on the row.",
        },
        {
          icon: "persons",
          title: "History stays put",
          body: "Her branch, teams and past sessions do not change. Only new assignments stop.",
        },
      ],
      scene: "tray",
      shot: shot(
        "staff-expiry",
        1600,
        1050,
        "Sara Nasser's record with a notice that she can't be assigned because her first aid expired, and her four credentials",
      ),
      phoneShot: shot(
        "staff-expiry-phone",
        1170,
        1671,
        "Sara Nasser's record: she can't be assigned because her first aid expired",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "photos",
      headLayout: "stack",
      anchor: "official-photos",
      eyebrow: "Official photos",
      title: "The face that matches the name, everywhere",
      lede: "Staff get one approved official photo, with the verified mark, on the schedule, at check-in and in the family app. Families and athletes keep their drawn avatars, so nobody's child appears as a photo.",
      phoneLede:
        "Staff get one approved official photo with the verified mark. Families and athletes keep their drawn avatars.",
      figures: [
        {
          title: "On the schedule and the desk",
          body: "The coach and the duty manager show with their official photo. Athletes appear as drawn avatars.",
          shot: shot(
            "staff-photos-1",
            1152,
            1023,
            "A session with the coach and duty manager shown with official photos and the verified mark, and three athletes as drawn avatars",
          ),
        },
        {
          title: "In the family app",
          body: "A guardian sees tonight's coach by name and approved photo, so the person at the gate is the one they expected.",
          shot: shot(
            "staff-photos-2",
            1152,
            1023,
            "The family app showing tonight's coach with the official photo and the verified mark",
          ),
        },
        {
          title: "Verification marks",
          body: "Verified staff is live. Identity checks, verified academy and verified coach marks follow.",
          shot: shot(
            "staff-photos-3",
            1152,
            1023,
            "The verification marks: verified staff, identity checked, verified academy and verified coach",
          ),
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "workforce",
      headLayout: "center",
      anchor: "tasks-and-checklists",
      eyebrow: "Workforce",
      title: "Tasks, checklists, rota and stock, signed off",
      lede: "The same staff records run the working day: opening and closing checklists with evidence, a duty rota that respects credentials, and an inventory that knows what is out of use.",
      figures: [
        {
          title: "Tasks with evidence",
          ...comingStatusOf("operations"),
          body: "Opening and closing checklists with photos and readings, sign-off by a named person and a late alert.",
          shot: shot(
            "staff-workforce-1",
            1152,
            1143,
            "The opening checklist for Downtown with tasks, evidence counts and sign-off states",
          ),
        },
        {
          anchor: "rota",
          title: "A duty rota that knows credentials",
          ...comingStatusOf("operations"),
          body: "Publish a week, cover open shifts and approve swaps. Nobody who cannot be assigned is offered a shift.",
          shot: shot(
            "staff-workforce-2",
            1152,
            1143,
            "The duty rota for four days with open shifts, a credential warning and a swap request",
          ),
        },
        {
          anchor: "inventory",
          title: "Inventory and stocktake",
          body: "Kit by location with condition, loans and next checks. Low stock and failed checks surface on their own.",
          shot: shot(
            "staff-workforce-3",
            1152,
            1143,
            "The inventory list with condition, low stock and a failed first-aid check",
          ),
        },
      ],
    },
    {
      _type: "moduleChecklist",
      _key: "checklist",
      eyebrow: "Built for how you work",
      title: "Everything staff records need, nothing they do not",
      phoneTitle: "Everything staff records need",
      layout: "rows",
      groups: [
        {
          title: "Records and roles",
          icon: "persons",
          note: "Who works here and what they can do.",
          items: [
            { text: "Staff records, invitations and first run" },
            { text: "Roles and permissions with branch reach" },
            { text: "Custom roles" },
            { text: "Assignment history and transfers between branches" },
            { text: "Sign-in by email, passkey or Google" },
            { text: "Bulk import of staff" },
          ],
        },
        {
          title: "Credentials and photos",
          icon: "shield",
          note: "Cleared today, shown plainly.",
          items: [
            { text: "Background check, licence, first aid, safeguarding" },
            { text: "Expiry flags and a block on assignment" },
            { text: "Only the last four of a reference kept" },
            { text: "One approved official photo, warn or block" },
            { text: "Photo review queue with a reason on rejection" },
            { text: "Verified staff mark on every approved photo" },
          ],
        },
        {
          title: "Verification",
          icon: "fingerprint",
          note: "Beyond a certificate in a drawer.",
          items: [
            {
              text: `Identity checks for adults, ${price("meter.checks.identity")} a check`,
            },
            {
              text: `Background checks in the UAE, ${price("meter.checks.background")} a check`,
            },
            { text: "Verified coach mark on your academy website" },
            { text: "Verified academy mark" },
          ],
        },
        {
          title: "Workforce",
          icon: "checklist",
          note: "The working day, signed off.",
          items: [
            { text: "Workforce tasks with evidence and sign-off", ...comingStatusOf("operations") },
            { text: "Opening and closing checklists", ...comingStatusOf("operations") },
            { text: "Duty rota with swaps and open shifts", ...comingStatusOf("operations") },
            { text: "Inventory, equipment issue and stocktake" },
            { text: "Staff offline queue on the phone" },
            { text: "Payroll and payslips, see Finance" },
          ],
        },
      ],
    },
    {
      _type: "moduleCase",
      _key: "case",
      eyebrow: "A sample day",
      title: "What it looks like at an academy",
      sample: "Sample",
      kicker: "Elite Sports Academy",
      kickerNote: "a fictional academy for illustration",
      caseTitle: "Saturday needs a pool coach, and one is not cleared",
      caseStyle: "display",
      body: "Level 2 swimming at 16:00 had no coach yet. The desk looked for someone who could take it.",
      steps: [
        {
          time: "Mon 9",
          lead: "Sara's first aid expires",
          text: "Her record shows Expired and the credentials list says Can't be assigned.",
        },
        {
          time: "Sat 14",
          lead: "Mariam opens the coach picker",
          text: "Sara is greyed out with the reason. Omar is cleared today and takes the session.",
        },
        {
          time: "Later",
          lead: "Sara renews and uploads the new date",
          text: "The block lifts the moment the new certificate is recorded.",
        },
      ],
      shot: shot(
        "staff-case",
        1600,
        1661,
        "The coach picker for Saturday 16:00: Omar Haddad and Mariam Saleh cleared today, Sara Nasser and Hamdan Nasser can't be assigned, Noor Kareem not a coach, and why Sara is greyed out",
      ),
      phoneShot: shot(
        "staff-case-phone",
        1320,
        2118,
        "The coach picker for Saturday 16:00: Omar Haddad and Mariam Saleh cleared today, Sara Nasser and Hamdan Nasser can't be assigned, Noor Kareem not a coach, and why Sara is greyed out",
      ),
    },
    {
      _type: "moduleSiblings",
      _key: "siblings",
      title: "Keep exploring Run the day",
      all: PLATFORM,
      prevLabel: PREVIOUS,
      nextLabel: NEXT,
      prev: { name: "Guardian safety", href: "/safety", brief: "Pickup codes, medical cards" },
      next: {
        name: "Schedule and attendance",
        href: "/product/schedule",
        brief: "Timetables and registers",
      },
    },
    closing(
      "Staff and workforce",
      "Be sure before the session starts",
      "the session starts",
      "Book a demo and we will load your staff, roles and credentials with you, and show you who is cleared today.",
    ),
  ],
};

/* ----------------------------------------------------------------------------------- branches */

const { starter, pro, business, enterprise } = ACADEMY_PLANS;
/** "{{plan:pro.branches}} branches": the token, and the noun the plan tables' figure takes. */
const branchWord = (plan: "starter" | "pro" | "business", n: number) =>
  `${planValue(`${plan}.branches`)} ${n === 1 ? "branch" : "branches"}`;
const BRANCHES_OF = (plan: "pro" | "business") => planValue(`${plan}.branches`);
const perMonth = (plan: "starter" | "pro" | "business" | "enterprise") =>
  `${price(`plan.${plan}.month`)} a month · excluding VAT`;
/** The extra-branch add-on's price on Pro and on Business: price tokens. */
const PRO_BRANCH_ADD_ON = price("addon.extra_branch.pro");
const BUSINESS_BRANCH_ADD_ON = price("addon.extra_branch.business");

const BRANCHES: PageDoc = {
  _type: "page",
  _id: "page.product-branches",
  slug: "product-branches",
  path: "/product/branches",
  title: "Branches",
  seo: {
    title: "Branches",
    description:
      "One academy with each branch's own timetable, settings and prices, shown side by side, and each person given only the branches they work in.",
  },
  sections: [
    {
      _type: "moduleHero",
      _key: "hero",
      layout: "split",
      eyebrow: "Branches",
      eyebrowNote: `${pro.name} and ${business.name}`,
      title: "Stop adding up your branches by hand",
      titleMark: "by hand",
      markStyle: "ink",
      body: "Three sites should not mean three spreadsheets. One academy keeps each branch's own timetable, settings and prices, shows them side by side, and gives each person only the branches they are given.",
      ctas: [DEMO, TRIAL],
      note: `${pro.name} includes ${BRANCHES_OF("pro")} branches and ${business.name} includes ${BRANCHES_OF("business")}. The trial needs no card.`,
      shot: shot(
        "branches-hero",
        1600,
        900,
        "A tree of the sample Elite Sports Academy: three branches, Downtown, Marina and Al Ain, each with athletes, attendance and money collected, adding up to an all-branches roll-up, with a branch switch",
      ),
      phoneShot: shot(
        "branches-hero-phone",
        1050,
        1998,
        "A tree of the sample Elite Sports Academy: three branches, Downtown, Marina and Al Ain, each with athletes, attendance and money collected, adding up to an all-branches roll-up, with a branch switch",
      ),
    },
    {
      _type: "moduleSays",
      _key: "says",
      note: "Sample data: Elite Sports Academy, with three branches in Dubai and Al Ain.",
      items: [
        {
          title: "One academy",
          body: "One roster, one brand and one set of rules, across every site you run.",
        },
        {
          title: "Branch by branch",
          body: "Timetables, settings, venues and prices that suit each place.",
        },
        {
          title: "Reach you set",
          body: "A role can be given for one branch only, and out of reach means not there.",
        },
      ],
    },
    {
      _type: "moduleSplit",
      _key: "structure",
      anchor: "scopes",
      tone: "muted",
      eyebrow: "Structure",
      title: "A tree, in your own words",
      lede: `The academy sits at the top, branches below it and teams at the bottom. On ${business.name} you can group branches into areas, by city or region, for managers and reports.`,
      checks: [
        "Call the levels what you call them: branch, centre, site or school",
        "Settings below a level inherit from the one above it",
        "A pitch or a pool is a facility, not a level",
        `Areas group branches inside one academy, on ${business.name}`,
      ],
      link: { label: "Branding and white label", href: "/white-label" },
      scene: "tray",
      shot: shot(
        "branches-structure",
        1600,
        1839,
        "A tree: Elite Sports Academy, with the area Dubai holding Downtown Sports Park and Marina Aquatics Centre, and the area Al Ain holding Al Ain Football Centre, above the structure settings with the words the academy uses for each level",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "switch",
      headLayout: "stack",
      eyebrow: "Switch and reach",
      title: "All branches, or just this one",
      lede: "Branch managers run their own place without seeing the others. Owners and admins switch between them, or look at them all at once.",
      figures: [
        {
          title: "Work across them all",
          body: "The branch switch sits on the overview. All branches adds up the numbers; nothing is converted or hidden.",
          shot: shot(
            "branches-switch-1",
            1080,
            738,
            "The overview with all branches chosen: 412 athletes and attendance of 93%",
          ),
        },
        {
          title: "Or narrow to one",
          body: "Pick a branch and the dashboard narrows to it. The switch only filters what you may already see, and the server checks it again.",
          shot: shot(
            "branches-switch-2",
            1080,
            738,
            "The same overview narrowed to Marina: 131 athletes and attendance of 92%",
          ),
        },
        {
          title: "Give people their branch",
          body: "A role can be given for one branch only. A branch manager sees their place; the owner sees all of them.",
          shot: shot(
            "branches-switch-3",
            1080,
            846,
            "Four staff with their role and their reach: two coaches and a front desk each tied to a branch, and an admin with all branches",
          ),
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "settings",
      anchor: "per-branch-settings",
      tone: "muted",
      headLayout: "stack",
      eyebrow: "Settings, venues and prices",
      title: "Each branch its own way",
      lede: "One academy, but not one timetable. Venues, opening and prices follow the branch, while the rules that should be the same everywhere stay the same.",
      link: { label: "Money and payments, for family prices", href: "/product/payments" },
      figures: [
        {
          title: "Settings per branch",
          body: "Each branch has its country, venues, teams and status. Level words, seasons and age cut-offs are set once for the academy and inherited.",
          shot: shot(
            "branches-settings-1",
            1152,
            1203,
            "Branches in academy settings: Downtown Sports Park, Marina Aquatics Centre and Al Ain Football Centre with teams, athletes and status",
          ),
        },
        {
          title: "Venues on the map",
          body: "Pitches, pools, courts and halls under each branch, with a pin that shows families the way and puts the venue on the schedule.",
          shot: shot(
            "branches-settings-2",
            1152,
            1203,
            "Venues and the map: each branch with its pitches, courts or halls and a pin that shows families the way",
          ),
        },
        {
          title: "Prices that suit the place",
          body: "Membership plans are priced per programme and branch, with a new price taking effect on a date and a registration fee for every branch.",
          shot: shot(
            "branches-settings-3",
            1152,
            1203,
            "Membership plans by branch: football at Downtown Sports Park, swimming at Marina Aquatics Centre with a new price from 1 January, and a registration fee for all branches",
          ),
        },
      ],
      footnote:
        "Sample data. Family prices are the academy's own and follow its VAT status; Academorix prices exclude VAT.",
    },
    {
      _type: "moduleOverview",
      _key: "rollups",
      anchor: "roll-ups",
      tone: "night",
      headLayout: "stack",
      layout: "wideTwo",
      eyebrow: "Roll-ups",
      title: "The numbers add up. The names never do.",
      lede: "Athletes, attendance, collected against billed, overdue and cover gaps for every branch in one table, with the academy total underneath. Safety shows as counts for owners and admins; a concern opens nothing here.",
      link: { label: "Reports and dashboards", href: "/product/reports" },
      figures: [
        {
          shot: {
            ...shot(
              "branches-rollups-1",
              1600,
              372,
              "Branches side by side: athletes, attendance, collected this term, overdue, new registrations and cover gaps for three branches, with the academy total",
            ),
            theme: "dark",
          },
        },
        {
          shot: {
            ...shot(
              "branches-rollups-2",
              1600,
              710,
              "Safety, as numbers: open incidents, concerns raised this month, clearances and staff checks ending, as counts only",
            ),
            theme: "dark",
          },
        },
        {
          shot: {
            ...shot(
              "branches-rollups-3",
              1600,
              710,
              "Staff cover gaps: sessions in the next 7 days with no coach",
            ),
            theme: "dark",
          },
        },
      ],
    },
    {
      _type: "moduleSplit",
      _key: "staff",
      eyebrow: "Staff between branches",
      title: "People move, and their access follows",
      lede: "A coach can work at one branch or several. A transfer is requested, approved by someone who manages the branch they move to, and happens on its date. The assignment history keeps the record.",
      checks: [
        "Roles given per branch, so a manager sees only theirs",
        "Checks such as first aid dates travel with the person",
        "Payroll shows the split by branch",
        "Admins add branches inside the plan; a paid branch goes to the owner",
      ],
      link: { label: "Staff and workforce", href: "/product/staff" },
      scene: "tray",
      sceneWidth: 473,
      shot: shot(
        "branches-staff",
        1422,
        1563,
        "Staff transfers between branches: Sara Nasser, Noor Kareem and Omar Haddad with from, to, the date it takes effect and the status, and a transfer being approved",
      ),
    },
    {
      _type: "modulePlans",
      _key: "plans",
      tone: "muted",
      eyebrow: "Plans and growth",
      title: "Branches by plan",
      lede: `Multi-branch is self-serve: pick ${pro.name} for ${planValue("pro.branches", "word")} sites or ${business.name} for ${planValue("business.branches", "word")}, and add branches as you open them. Talk to us when it is a group of academies.`,
      plans: [
        {
          name: starter.name,
          count: branchWord("starter", starter.limits.branches ?? 1),
          body: `${planValue("starter.branches", "Word")} site, ${planValue("starter.academies", "word")} academy`,
          price: perMonth("starter"),
        },
        {
          name: pro.name,
          count: branchWord("pro", pro.limits.branches ?? 2),
          body: `${planValue("pro.branches", "Word")} sites, self-serve`,
          price: perMonth("pro"),
          highlight: true,
        },
        {
          name: business.name,
          count: branchWord("business", business.limits.branches ?? 5),
          body: `${planValue("business.branches", "Word")} sites, with areas, and ${planValue("business.academies")} academies`,
          price: perMonth("business"),
          highlight: true,
        },
        {
          name: enterprise.name,
          count: "Unlimited branches",
          body: "Groups and federations, through sales",
          price: `from ${perMonth("enterprise")}`,
        },
      ],
      extra: {
        title: "Extra branch",
        body: `An extra-branch add-on is next: ${PRO_BRANCH_ADD_ON} a month on ${pro.name} and ${BUSINESS_BRANCH_ADD_ON} on ${business.name}, charged for the days left in the month. Until it ships, a branch past your plan is declined, so choose the plan that fits.`,
        link: { label: "Plans, add-ons and the estimator", href: "/pricing" },
        shot: shot(
          "branches-extra",
          1600,
          929,
          `Adding a branch beyond the plan: ${pro.name} includes ${BRANCHES_OF("pro")} branches and each one more is ${PRO_BRANCH_ADD_ON} a month, with the price for the days left in the month`,
        ),
      },
    },
    {
      _type: "moduleChecklist",
      _key: "checklist",
      eyebrow: "Everything in multi-branch",
      title: "What you get when you run more than one place",
      layout: "rows",
      marker: "check",
      groups: [
        {
          title: "Structure",
          icon: "branches",
          note: "How the academy is laid out",
          items: [
            { text: "Academy, areas, branches and teams as a scope tree" },
            { text: "Level words in your language and your own terms" },
            { text: `Areas that group branches by city or region, on ${business.name}` },
            { text: "Settings that inherit from the level above" },
            { text: "Venues and facilities under each branch" },
            { text: "Region fixed per academy at sign-up" },
          ],
        },
        {
          title: "Each branch",
          icon: "pin",
          note: "Its own way of running",
          items: [
            { text: "Branch settings and venues on the map" },
            { text: "Membership plans priced per branch" },
            { text: "A timetable and registers per branch" },
            { text: "Branch pages on your website, generated from your branches" },
            { text: "Extra branch beyond your plan" },
            { text: "Branch split on payslips" },
          ],
        },
        {
          title: "Look across",
          icon: "eye",
          note: "One view of all of it",
          items: [
            { text: "Owner overview with a branch switch" },
            { text: "Branches side by side in one table" },
            { text: "Safety shown as counts, never as cases" },
            { text: "Cover gaps found in the next seven days" },
            { text: "Money added up per currency, never converted" },
            { text: "Reports and exports narrowed to a branch" },
          ],
        },
        {
          title: "People",
          icon: "persons",
          note: "Who sees what",
          items: [
            { text: "Roles given for one branch only" },
            { text: "Staff transfers between branches, with approval" },
            { text: "Assignment history kept for every move" },
            { text: "Official photos with the verified mark" },
            { text: "Admins add branches inside the plan" },
            { text: "Out of reach means not there: no row, no total" },
          ],
        },
      ],
    },
    {
      _type: "moduleSplit",
      _key: "organizations",
      tone: "muted",
      eyebrow: "More than one academy?",
      title: "Groups sit above the academy",
      lede: `Branches are sites inside one academy. Separate academies, countries or currencies sit under an organization on ${enterprise.name}, each with its own records and its own money, added up per currency.`,
      card: {
        icon: "layers",
        title: "Organization level",
        body: `One switcher for the organization and its academies, roll-ups per currency and roles with reach. ${enterprise.name} includes ${planValue("enterprise.academies")} academies.`,
        link: { label: "Enterprise and organizations", href: "/enterprise" },
      },
    },
    {
      _type: "moduleFaq",
      _key: "faq",
      eyebrow: "Before you open a second site",
      title: "The questions owners ask",
      lede: "The short answers, in the product's own words.",
      items: [
        {
          q: "Is a branch the same as an academy?",
          a: `No. A branch is a site inside one academy and shares its roster, brand and rules. An academy is the wall: its own records, money and settings. Several academies sit under an organization on ${enterprise.name}.`,
        },
        {
          q: "Can a coach work at two branches?",
          a: "Yes. A role can be given for one branch or for several. A move between branches is a transfer, approved by someone who manages the branch they move to, and the assignment history keeps the record.",
        },
        {
          q: "Can each branch have its own prices?",
          a: "Yes. Membership plans are priced per programme and branch, and a new price can take effect on a date. Family prices are the academy's own and follow its VAT status.",
        },
        {
          q: "Can a branch bill in another currency?",
          a: `No. Branches share their academy's currency. A site that bills in another currency is its own academy under an organization on ${enterprise.name}, and money is added up per currency, never converted.`,
        },
        {
          q: "What happens at my plan's branch limit?",
          a: `${pro.name} includes ${BRANCHES_OF("pro")} branches and ${business.name} includes ${BRANCHES_OF("business")}. Until the extra-branch add-on ships, a branch past your plan is declined, so choose the plan that fits.`,
        },
        {
          q: "What do families see?",
          a: "Families see their own children's sessions, venues and prices at the branch they train at. Nothing about another branch's people reaches them.",
        },
      ],
    },
    {
      _type: "moduleRelated",
      _key: "related",
      tone: "muted",
      title: "Related pages",
      linkLabel: "Open",
      previousLabel: "Previous pages",
      nextLabel: "Next pages",
      items: [
        {
          title: "Reports and dashboards",
          body: "Dashboards per role, narrowed to a branch",
          href: "/product/reports",
        },
        {
          title: "Staff and workforce",
          body: "Roles, checks and transfers",
          href: "/product/staff",
        },
        {
          title: "Set up and switch",
          body: "Copy the set-up to a new branch",
          href: "/product/setup",
        },
        { title: "Enterprise", body: "Groups of academies", href: "/enterprise" },
        {
          title: "Pricing",
          body: `Plans, add-ons and the ${TRIAL_DAYS_TOKEN}-day trial`,
          href: "/pricing",
        },
      ],
    },
    {
      _type: "moduleSiblings",
      _key: "siblings",
      title: "Keep exploring Platform and scale",
      all: PLATFORM,
      prevLabel: PREVIOUS,
      nextLabel: NEXT,
      prev: {
        name: "Data residency",
        href: "/trust/data-residency",
        brief: `Your data, stored ${DL_EN.short}`,
      },
      next: { name: "Enterprise", href: "/enterprise", brief: "Academy groups, federations" },
    },
    closing("Branches", "Open the next site on the same academy", "on the same academy"),
  ],
};

/** The body types that take a `look`. */
const LOOK_TYPES = new Set([
  "moduleOverview",
  "moduleCards",
  "moduleSplit",
  "moduleChecklist",
  "moduleCase",
]);

/** The page as its board draws it in the bold look (Enrolment, Staff): every body section bold. */
function boldLook(doc: PageDoc): PageDoc {
  return {
    ...doc,
    sections: doc.sections.map((s) => (LOOK_TYPES.has(s._type) ? { ...s, look: "bold" } : s)),
  } as PageDoc;
}

export const DOCS: AnyDoc[] = [
  SCHEDULE,
  FRONT_DESK,
  boldLook(ENROLMENT),
  boldLook(STAFF),
  BRANCHES,
];
