import type { ConsoleStory } from "./model";

/*
 * The console Story Catalogue (spec 053 stories.md): 18 section stories plus 6 role Variants.
 * Copy lives in the i18n catalogues as `story.<id>.s<n>.title|body` and `story.<id>.cta.<ctaId>`.
 * Bump a story's `version` to show it again to everyone who saw an older one.
 */
export const CONSOLE_STORY_DEFS: readonly ConsoleStory[] = [
  {
    id: "console.overview",
    surface: "overview",
    version: 1,
    module: null,
    audience: [],
    slides: [
      {
        title: "story.console.overview.s1.title",
        body: "story.console.overview.s1.body",
        illustration: "overview",
      },
      {
        title: "story.console.overview.s2.title",
        body: "story.console.overview.s2.body",
        illustration: "overview",
      },
      {
        title: "story.console.overview.s3.title",
        body: "story.console.overview.s3.body",
        illustration: "overview",
      },
      {
        title: "story.console.overview.s4.title",
        body: "story.console.overview.s4.body",
        illustration: "overview",
        cta: {
          id: "open-command-center",
          label: "story.console.overview.cta.open-command-center",
          kind: "action",
          action: "openCommandCenter",
        },
      },
    ],
  },
  {
    id: "console.overview.coach",
    surface: "overview",
    version: 1,
    module: null,
    audience: ["coach"],
    slides: [
      {
        title: "story.console.overview.coach.s1.title",
        body: "story.console.overview.coach.s1.body",
        illustration: "overview",
      },
      {
        title: "story.console.overview.coach.s2.title",
        body: "story.console.overview.coach.s2.body",
        illustration: "overview",
      },
      {
        title: "story.console.overview.coach.s3.title",
        body: "story.console.overview.coach.s3.body",
        illustration: "overview",
      },
      {
        title: "story.console.overview.coach.s4.title",
        body: "story.console.overview.coach.s4.body",
        illustration: "overview",
        cta: {
          id: "open-registers",
          label: "story.console.overview.coach.cta.open-registers",
          kind: "route",
          href: "/attendance/registers",
        },
      },
    ],
  },
  {
    id: "console.overview.front_desk",
    surface: "overview",
    version: 1,
    module: null,
    audience: ["front_desk"],
    slides: [
      {
        title: "story.console.overview.front_desk.s1.title",
        body: "story.console.overview.front_desk.s1.body",
        illustration: "overview",
      },
      {
        title: "story.console.overview.front_desk.s2.title",
        body: "story.console.overview.front_desk.s2.body",
        illustration: "overview",
      },
      {
        title: "story.console.overview.front_desk.s3.title",
        body: "story.console.overview.front_desk.s3.body",
        illustration: "overview",
        cta: {
          id: "open-reception",
          label: "story.console.overview.front_desk.cta.open-reception",
          kind: "route",
          href: "/front-desk",
        },
      },
    ],
  },
  {
    id: "console.overview.finance",
    surface: "overview",
    version: 1,
    module: null,
    audience: ["finance"],
    slides: [
      {
        title: "story.console.overview.finance.s1.title",
        body: "story.console.overview.finance.s1.body",
        illustration: "overview",
      },
      {
        title: "story.console.overview.finance.s2.title",
        body: "story.console.overview.finance.s2.body",
        illustration: "overview",
      },
      {
        title: "story.console.overview.finance.s3.title",
        body: "story.console.overview.finance.s3.body",
        illustration: "overview",
        cta: {
          id: "open-invoices",
          label: "story.console.overview.finance.cta.open-invoices",
          kind: "route",
          href: "/finance/invoices",
        },
      },
    ],
  },
  {
    id: "console.overview.medical",
    surface: "overview",
    version: 1,
    module: null,
    audience: ["medical"],
    slides: [
      {
        title: "story.console.overview.medical.s1.title",
        body: "story.console.overview.medical.s1.body",
        illustration: "overview",
      },
      {
        title: "story.console.overview.medical.s2.title",
        body: "story.console.overview.medical.s2.body",
        illustration: "overview",
      },
      {
        title: "story.console.overview.medical.s3.title",
        body: "story.console.overview.medical.s3.body",
        illustration: "overview",
        cta: {
          id: "open-medical",
          label: "story.console.overview.medical.cta.open-medical",
          kind: "route",
          href: "/health/medical",
        },
      },
    ],
  },
  {
    id: "console.academy",
    surface: "academy",
    version: 1,
    module: "structure",
    audience: ["owner", "admin", "branch_manager"],
    slides: [
      {
        title: "story.console.academy.s1.title",
        body: "story.console.academy.s1.body",
        illustration: "academy",
      },
      {
        title: "story.console.academy.s2.title",
        body: "story.console.academy.s2.body",
        illustration: "academy",
      },
      {
        title: "story.console.academy.s3.title",
        body: "story.console.academy.s3.body",
        illustration: "academy",
      },
      {
        title: "story.console.academy.s4.title",
        body: "story.console.academy.s4.body",
        illustration: "academy",
        cta: {
          id: "add-branch",
          label: "story.console.academy.cta.add-branch",
          kind: "route",
          href: "/academy/organizations",
        },
      },
    ],
  },
  {
    id: "console.people",
    surface: "people",
    version: 1,
    module: "athletes",
    audience: [],
    slides: [
      {
        title: "story.console.people.s1.title",
        body: "story.console.people.s1.body",
        illustration: "people",
      },
      {
        title: "story.console.people.s2.title",
        body: "story.console.people.s2.body",
        illustration: "people",
      },
      {
        title: "story.console.people.s3.title",
        body: "story.console.people.s3.body",
        illustration: "people",
      },
      {
        title: "story.console.people.s4.title",
        body: "story.console.people.s4.body",
        illustration: "people",
        cta: {
          id: "add-athlete",
          label: "story.console.people.cta.add-athlete",
          kind: "action",
          action: "openCreate:athletes",
        },
      },
    ],
  },
  {
    id: "console.teams",
    surface: "teams-group",
    version: 1,
    module: "teams",
    audience: [],
    slides: [
      {
        title: "story.console.teams.s1.title",
        body: "story.console.teams.s1.body",
        illustration: "teams-group",
      },
      {
        title: "story.console.teams.s2.title",
        body: "story.console.teams.s2.body",
        illustration: "teams-group",
      },
      {
        title: "story.console.teams.s3.title",
        body: "story.console.teams.s3.body",
        illustration: "teams-group",
      },
      {
        title: "story.console.teams.s4.title",
        body: "story.console.teams.s4.body",
        illustration: "teams-group",
        cta: {
          id: "create-team",
          label: "story.console.teams.cta.create-team",
          kind: "action",
          action: "openCreate:teams",
        },
      },
    ],
  },
  {
    id: "console.enrollment",
    surface: "enrollment",
    version: 1,
    module: "enrollment",
    audience: ["owner", "admin", "branch_manager", "front_desk"],
    slides: [
      {
        title: "story.console.enrollment.s1.title",
        body: "story.console.enrollment.s1.body",
        illustration: "enrollment",
      },
      {
        title: "story.console.enrollment.s2.title",
        body: "story.console.enrollment.s2.body",
        illustration: "enrollment",
      },
      {
        title: "story.console.enrollment.s3.title",
        body: "story.console.enrollment.s3.body",
        illustration: "enrollment",
      },
      {
        title: "story.console.enrollment.s4.title",
        body: "story.console.enrollment.s4.body",
        illustration: "enrollment",
        cta: {
          id: "open-registrations",
          label: "story.console.enrollment.cta.open-registrations",
          kind: "route",
          href: "/enrollment/registrations",
        },
      },
    ],
  },
  {
    id: "console.schedule",
    surface: "schedule",
    version: 1,
    module: "schedule",
    audience: [],
    slides: [
      {
        title: "story.console.schedule.s1.title",
        body: "story.console.schedule.s1.body",
        illustration: "schedule",
      },
      {
        title: "story.console.schedule.s2.title",
        body: "story.console.schedule.s2.body",
        illustration: "schedule",
      },
      {
        title: "story.console.schedule.s3.title",
        body: "story.console.schedule.s3.body",
        illustration: "schedule",
      },
      {
        title: "story.console.schedule.s4.title",
        body: "story.console.schedule.s4.body",
        illustration: "schedule",
        cta: {
          id: "new-session",
          label: "story.console.schedule.cta.new-session",
          kind: "action",
          action: "openCreate:calendar",
        },
      },
    ],
  },
  {
    id: "console.schedule.coach",
    surface: "schedule",
    version: 1,
    module: "schedule",
    audience: ["coach"],
    slides: [
      {
        title: "story.console.schedule.coach.s1.title",
        body: "story.console.schedule.coach.s1.body",
        illustration: "schedule",
      },
      {
        title: "story.console.schedule.coach.s2.title",
        body: "story.console.schedule.coach.s2.body",
        illustration: "schedule",
      },
      {
        title: "story.console.schedule.coach.s3.title",
        body: "story.console.schedule.coach.s3.body",
        illustration: "schedule",
        cta: {
          id: "open-calendar",
          label: "story.console.schedule.coach.cta.open-calendar",
          kind: "route",
          href: "/schedule/calendar",
        },
      },
    ],
  },
  {
    id: "console.attendance",
    surface: "attendance",
    version: 1,
    module: "attendance",
    audience: [],
    slides: [
      {
        title: "story.console.attendance.s1.title",
        body: "story.console.attendance.s1.body",
        illustration: "attendance",
      },
      {
        title: "story.console.attendance.s2.title",
        body: "story.console.attendance.s2.body",
        illustration: "attendance",
      },
      {
        title: "story.console.attendance.s3.title",
        body: "story.console.attendance.s3.body",
        illustration: "attendance",
        cta: {
          id: "open-registers",
          label: "story.console.attendance.cta.open-registers",
          kind: "route",
          href: "/attendance/registers",
        },
      },
    ],
  },
  {
    id: "console.coach-studio",
    surface: "coach-studio",
    version: 1,
    module: "studio",
    audience: [],
    slides: [
      {
        title: "story.console.coach-studio.s1.title",
        body: "story.console.coach-studio.s1.body",
        illustration: "coach-studio",
      },
      {
        title: "story.console.coach-studio.s2.title",
        body: "story.console.coach-studio.s2.body",
        illustration: "coach-studio",
      },
      {
        title: "story.console.coach-studio.s3.title",
        body: "story.console.coach-studio.s3.body",
        illustration: "coach-studio",
      },
      {
        title: "story.console.coach-studio.s4.title",
        body: "story.console.coach-studio.s4.body",
        illustration: "coach-studio",
        cta: {
          id: "open-studio",
          label: "story.console.coach-studio.cta.open-studio",
          kind: "route",
          href: "/studio",
        },
      },
    ],
  },
  {
    id: "console.development",
    surface: "development",
    version: 1,
    module: "performance",
    audience: [],
    slides: [
      {
        title: "story.console.development.s1.title",
        body: "story.console.development.s1.body",
        illustration: "development",
      },
      {
        title: "story.console.development.s2.title",
        body: "story.console.development.s2.body",
        illustration: "development",
      },
      {
        title: "story.console.development.s3.title",
        body: "story.console.development.s3.body",
        illustration: "development",
      },
      {
        title: "story.console.development.s4.title",
        body: "story.console.development.s4.body",
        illustration: "development",
        cta: {
          id: "open-progress",
          label: "story.console.development.cta.open-progress",
          kind: "route",
          href: "/people/athletes?tab=card",
        },
      },
    ],
  },
  {
    id: "console.health",
    surface: "health",
    version: 1,
    module: "incidents",
    audience: ["owner", "admin", "branch_manager", "medical"],
    slides: [
      {
        title: "story.console.health.s1.title",
        body: "story.console.health.s1.body",
        illustration: "health",
      },
      {
        title: "story.console.health.s2.title",
        body: "story.console.health.s2.body",
        illustration: "health",
      },
      {
        title: "story.console.health.s3.title",
        body: "story.console.health.s3.body",
        illustration: "health",
      },
      {
        title: "story.console.health.s4.title",
        body: "story.console.health.s4.body",
        illustration: "health",
        cta: {
          id: "open-incidents",
          label: "story.console.health.cta.open-incidents",
          kind: "route",
          href: "/health/incidents",
        },
      },
    ],
  },
  {
    id: "console.health.medical",
    surface: "health",
    version: 1,
    module: "incidents",
    audience: ["medical"],
    slides: [
      {
        title: "story.console.health.medical.s1.title",
        body: "story.console.health.medical.s1.body",
        illustration: "health",
      },
      {
        title: "story.console.health.medical.s2.title",
        body: "story.console.health.medical.s2.body",
        illustration: "health",
      },
      {
        title: "story.console.health.medical.s3.title",
        body: "story.console.health.medical.s3.body",
        illustration: "health",
        cta: {
          id: "open-medical",
          label: "story.console.health.medical.cta.open-medical",
          kind: "route",
          href: "/health/medical",
        },
      },
    ],
  },
  {
    id: "console.competition",
    surface: "competition",
    version: 1,
    module: "competition",
    audience: [],
    slides: [
      {
        title: "story.console.competition.s1.title",
        body: "story.console.competition.s1.body",
        illustration: "competition",
      },
      {
        title: "story.console.competition.s2.title",
        body: "story.console.competition.s2.body",
        illustration: "competition",
      },
      {
        title: "story.console.competition.s3.title",
        body: "story.console.competition.s3.body",
        illustration: "competition",
        cta: {
          id: "open-competitions",
          label: "story.console.competition.cta.open-competitions",
          kind: "route",
          href: "/competition/competitions",
        },
      },
    ],
  },
  {
    id: "console.finance",
    surface: "finance",
    version: 1,
    module: "invoices",
    audience: ["owner", "admin", "finance"],
    slides: [
      {
        title: "story.console.finance.s1.title",
        body: "story.console.finance.s1.body",
        illustration: "finance",
      },
      {
        title: "story.console.finance.s2.title",
        body: "story.console.finance.s2.body",
        illustration: "finance",
      },
      {
        title: "story.console.finance.s3.title",
        body: "story.console.finance.s3.body",
        illustration: "finance",
      },
      {
        title: "story.console.finance.s4.title",
        body: "story.console.finance.s4.body",
        illustration: "finance",
        cta: {
          id: "open-plans",
          label: "story.console.finance.cta.open-plans",
          kind: "route",
          href: "/finance/memberships/plans",
        },
      },
    ],
  },
  {
    id: "console.commerce",
    surface: "commerce",
    version: 1,
    module: "payments",
    audience: ["owner", "admin", "finance"],
    slides: [
      {
        title: "story.console.commerce.s1.title",
        body: "story.console.commerce.s1.body",
        illustration: "commerce",
      },
      {
        title: "story.console.commerce.s2.title",
        body: "story.console.commerce.s2.body",
        illustration: "commerce",
      },
      {
        title: "story.console.commerce.s3.title",
        body: "story.console.commerce.s3.body",
        illustration: "commerce",
        cta: {
          id: "open-orders",
          label: "story.console.commerce.cta.open-orders",
          kind: "route",
          href: "/commerce/orders",
        },
      },
    ],
  },
  {
    id: "console.front-desk",
    surface: "front-desk",
    version: 1,
    module: "frontDesk",
    audience: ["owner", "admin", "branch_manager", "front_desk"],
    slides: [
      {
        title: "story.console.front-desk.s1.title",
        body: "story.console.front-desk.s1.body",
        illustration: "front-desk",
      },
      {
        title: "story.console.front-desk.s2.title",
        body: "story.console.front-desk.s2.body",
        illustration: "front-desk",
      },
      {
        title: "story.console.front-desk.s3.title",
        body: "story.console.front-desk.s3.body",
        illustration: "front-desk",
      },
      {
        title: "story.console.front-desk.s4.title",
        body: "story.console.front-desk.s4.body",
        illustration: "front-desk",
        cta: {
          id: "open-reception",
          label: "story.console.front-desk.cta.open-reception",
          kind: "route",
          href: "/front-desk",
        },
      },
    ],
  },
  {
    id: "console.communication",
    surface: "communication",
    version: 1,
    module: "announcements",
    audience: [],
    slides: [
      {
        title: "story.console.communication.s1.title",
        body: "story.console.communication.s1.body",
        illustration: "communication",
      },
      {
        title: "story.console.communication.s2.title",
        body: "story.console.communication.s2.body",
        illustration: "communication",
      },
      {
        title: "story.console.communication.s3.title",
        body: "story.console.communication.s3.body",
        illustration: "communication",
        cta: {
          id: "new-announcement",
          label: "story.console.communication.cta.new-announcement",
          kind: "action",
          action: "openCreate:announcements",
        },
      },
    ],
  },
  {
    id: "console.marketing",
    surface: "marketing",
    version: 1,
    module: "marketing",
    audience: ["owner", "admin"],
    slides: [
      {
        title: "story.console.marketing.s1.title",
        body: "story.console.marketing.s1.body",
        illustration: "marketing",
      },
      {
        title: "story.console.marketing.s2.title",
        body: "story.console.marketing.s2.body",
        illustration: "marketing",
      },
      {
        title: "story.console.marketing.s3.title",
        body: "story.console.marketing.s3.body",
        illustration: "marketing",
        cta: {
          id: "new-campaign",
          label: "story.console.marketing.cta.new-campaign",
          kind: "route",
          href: "/marketing/campaigns",
        },
      },
    ],
  },
  {
    id: "console.reports",
    surface: "reports-group",
    version: 1,
    module: "reports",
    audience: [],
    slides: [
      {
        title: "story.console.reports.s1.title",
        body: "story.console.reports.s1.body",
        illustration: "reports-group",
      },
      {
        title: "story.console.reports.s2.title",
        body: "story.console.reports.s2.body",
        illustration: "reports-group",
      },
      {
        title: "story.console.reports.s3.title",
        body: "story.console.reports.s3.body",
        illustration: "reports-group",
        cta: {
          id: "open-reports",
          label: "story.console.reports.cta.open-reports",
          kind: "route",
          href: "/reports",
        },
      },
    ],
  },
  {
    id: "console.settings",
    surface: "settings",
    version: 1,
    module: null,
    audience: ["owner", "admin"],
    slides: [
      {
        title: "story.console.settings.s1.title",
        body: "story.console.settings.s1.body",
        illustration: "settings",
      },
      {
        title: "story.console.settings.s2.title",
        body: "story.console.settings.s2.body",
        illustration: "settings",
      },
      {
        title: "story.console.settings.s3.title",
        body: "story.console.settings.s3.body",
        illustration: "settings",
      },
      {
        title: "story.console.settings.s4.title",
        body: "story.console.settings.s4.body",
        illustration: "settings",
        cta: {
          id: "invite-staff",
          label: "story.console.settings.cta.invite-staff",
          kind: "route",
          href: "/settings/users",
        },
      },
    ],
  },
];
