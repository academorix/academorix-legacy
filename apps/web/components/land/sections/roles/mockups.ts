/**
 * The earlier solution pages drew one coded mockup per job (`jobs.items[].mockup`). In the 2026-11
 * design every picture is a captured screen in one of the site's frames, so each mockup was
 * captured once (light theme, without its hand-drawn device) into `public/shots/roles/mockup-*.webp`
 * and is shown here in the real frame: the phone ones in the phone frame, the console ones in the
 * browser frame. The words that describe it stay in the document (`mockupLabel`).
 */
import type { ProductShot, SolutionMockupKey } from "@/lib/marketing/content";

/** The phone captures carry an empty band at the top (68 px) where the frame draws its status line. */
const PHONE = [480, 1182] as const;

/** Pixel size of each captured mockup; a phone size means the phone frame. */
const SIZE: Record<SolutionMockupKey, readonly [number, number]> = {
  arrearsBoard: [1088, 530],
  branchCapacity: [1088, 690],
  staffAccess: [1088, 654],
  offlineRegister: PHONE,
  assessmentEntry: PHONE,
  sessionPlan: [1088, 650],
  familyWeek: PHONE,
  pickupCode: PHONE,
  familyWallet: PHONE,
  progressCard: PHONE,
  goals: PHONE,
  streaks: PHONE,
  multiBranch: [1088, 476],
  pathway: [1088, 374],
  trialsFunnel: [1088, 516],
  squadsFixtures: [1088, 598],
  clubMembership: [1088, 466],
  teamManagers: PHONE,
  termTimetable: [1088, 412],
  schoolInvoice: [1088, 510],
  coachCover: [1088, 650],
  laneSets: [1088, 642],
  pbTimes: PHONE,
  levelBadges: PHONE,
  sportProgrammes: [1088, 466],
  venueClash: [1088, 486],
  familyBundle: PHONE,
  classTimetable: PHONE,
  capacityWaitlist: [1088, 526],
  passes: PHONE,
};

const kebab = (key: string) => key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

/** The captured screen of an earlier coded mockup, in its frame, described by `alt`. */
export function mockupShot(key: SolutionMockupKey, alt: string): ProductShot {
  const [width, height] = SIZE[key];
  const phone = width === PHONE[0] && height === PHONE[1];
  return {
    frame: phone ? "phone" : "browser",
    theme: "light",
    src: `/shots/roles/mockup-${kebab(key)}.webp`,
    width,
    height,
    alt,
    url: phone ? undefined : "elitesports.academorix.com",
  };
}
