// linear-bridge roles: the eight Linear agent apps, their role files and the box lanes that work them.
// Source: /work/handover/linear/LANE-ROLES.md (Build Box, 19 Nov 2026, on the lead's word). Edit both together.
export const BOTS = {
  rawan: { label: "Rawan", role: "lead", roleFile: "lead.md", lanes: [] },
  rasim: {
    label: "Rasim",
    role: "console-builder",
    roleFile: "console-builder.md",
    lanes: [
      "console-revamp",
      "console-b",
      "frontend-shared",
      "landing-revamp",
      "website-a",
      "website-b",
      "sites-revamp",
      "sites-b",
    ],
  },
  kai: {
    label: "Kai",
    role: "mobile-builder",
    roleFile: "mobile-builder.md",
    lanes: ["mobile-revamp"],
  },
  salma: {
    label: "Salma",
    role: "service-builder",
    roleFile: "service-builder.md",
    lanes: [
      "encore-gen",
      "green-base",
      "member-standard",
      "platform-foundations",
      "venue-build",
      "video-day1",
      "ai-day1",
      "planner",
      "land-1",
      "land-2",
      "land-3",
      "land-4",
    ],
  },
  maya: { label: "Maya", role: "test-engineer", roleFile: "test-engineer.md", lanes: ["check-8"] },
  hadi: {
    label: "Hadi",
    role: "reviewer",
    roleFile: "reviewer.md",
    lanes: ["check-2", "check-3", "check-4", "check-5", "check-6", "check-7"],
  },
  tala: { label: "Tala", role: "designer", roleFile: "designer.md", lanes: [] },
  amin: { label: "Amin", role: "checker", roleFile: "checker.md", lanes: ["check-8"] },
};

/** The oversight lane works the Oversight project only, for the console and service roles. */
export const OVERSIGHT_LANE = "oversight";
export const OVERSIGHT_BOTS = new Set(["rasim", "salma"]);

/** Lanes that may take `issue` (an issue with an optional project name) for `bot`. */
export function lanesFor(bot, issue = {}) {
  const base = BOTS[bot]?.lanes ?? [];
  if (!OVERSIGHT_BOTS.has(bot)) return [...base];
  return issue.project === "Oversight" ? [OVERSIGHT_LANE] : [...base];
}
