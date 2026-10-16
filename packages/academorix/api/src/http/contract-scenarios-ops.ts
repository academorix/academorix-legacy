import type { Scenario } from "./contract-scenarios";

/*
 * Contract scenarios for the operations lane (BE-2): notifications, safety core, medical status,
 * documents. Spread into `SCENARIOS` (contract-scenarios.ts); recorded by
 * `smoke:http --record`, replayed by `contract.test.ts`. Reads only, ids from earlier reads.
 * Safeguarding case management and medical card / profile reads are in
 * `contract-scenarios-care.ts`.
 */

const DAY = 86_400_000;

export const OPS_SCENARIOS: readonly Scenario[] = [
  {
    name: "owner-notifications",
    persona: "owner",
    async run(api) {
      await api.me();
      return {
        notifications: await api.notifications({ limit: 10 }),
        notificationCounts: await api.notificationCounts(),
        notificationPreferences: await api.notificationPreferences(),
        adminNotificationSettings: await api.adminNotificationSettings(),
        adminAudienceOptions: await api.adminAudienceOptions(),
        previewAudience: await api.previewAudience({
          scopeIds: [],
          teamIds: [],
          personas: ["guardian"],
        }),
        adminDeliveryLog: await api.adminDeliveryLog({ limit: 10 }),
        announcements: await api.announcements(),
      };
    },
  },
  {
    name: "owner-announcement-translated",
    persona: "owner",
    async run(api) {
      await api.me();
      const r = await api.sendAnnouncement({
        idempotencyKey: "test-translated-announcement",
        audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
        channels: ["in_app"],
        title: "Training update",
        body: "Training is moved indoors.",
        translations: {
          ar: { title: "تحديث التدريب", body: "تم نقل التدريب إلى الداخل." },
          ru: { title: "Обновление тренировки", body: "Тренировка перенесена в помещение." },
        },
        sendAt: null,
      });
      return {
        sendAnnouncement: r,
        announcements: await api.announcements(),
      };
    },
  },
  {
    name: "owner-notification-templates",
    persona: "owner",
    async run(api) {
      await api.me();
      const templates = await api.adminNotificationTemplates({ limit: 10 });
      const first = templates.items[0];
      const overrides = first && (await api.templateOverrides(first.key));
      const preview =
        first &&
        (await api.previewTemplate({
          key: first.key,
          locale: "en",
        }));
      return {
        adminNotificationTemplates: templates,
        templateOverrides: overrides,
        previewTemplate: preview,
      };
    },
  },
  {
    name: "owner-safety",
    persona: "owner",
    async run(api) {
      await api.me();
      return {
        safetySettings: await api.safetySettings(),
        adminPickupEvents: (await api.adminPickupEvents()).events,
        consentReport: await api.consentReport(),
        adminIncidents: await api.adminIncidents(),
        adminAccessLog: await api.adminAccessLog({}),
        emergencyCandidates: await api.emergencyCandidates(),
        emergencyBroadcasts: await api.emergencyBroadcasts(),
      };
    },
  },
  {
    name: "owner-documents",
    persona: "owner",
    async run(api) {
      await api.me();
      return {
        documentQueue: await api.documentQueue({}),
        documentTemplates: await api.documentTemplates({}),
        signatureRequests: await api.signatureRequests({}),
      };
    },
  },
  {
    name: "coach-safety",
    persona: "coach",
    async run(api, clock) {
      const me = await api.me();
      const events = await api.events({
        view: "coach",
        from: new Date(clock.now - 7 * DAY).toISOString(),
        to: new Date(clock.now + 14 * DAY).toISOString(),
      });
      const teamId = events[0]!.event.teamId!;
      return {
        me,
        sessionSafety: await api.sessionSafety(events[0]!.event.id),
        incidents: await api.incidents({}),
        teamMedicalStatus: await api.teamMedicalStatus(teamId),
        myEmergencyAlerts: await api.myEmergencyAlerts(),
      };
    },
  },
  {
    name: "family-care",
    persona: "family",
    async run(api) {
      await api.me();
      const family = await api.familySafety();
      const athleteId = family.children[0]!.athleteId;
      return {
        familySafety: family,
        pickupOverview: await api.pickupOverview(athleteId),
        consentCenter: await api.consentCenter(athleteId),
        accessLog: await api.accessLog(athleteId),
        sessionTracker: await api.sessionTracker(athleteId),
        incidents: await api.incidents({ athleteId }),
        myDocuments: await api.myDocuments(),
        notifications: await api.notifications({ limit: 10 }),
        notificationPreferences: await api.notificationPreferences(),
        announcements: await api.announcements(),
      };
    },
  },
  {
    name: "owner-structure",
    persona: "owner",
    async run(api, clock) {
      await api.me();
      const seasons = await api.adminSeasons();
      const day = (d: number) => new Date(clock.now + d * DAY).toISOString().slice(0, 10);
      return {
        adminOverview: await api.adminOverview(),
        adminStructure: await api.adminStructure(),
        adminSeasons: seasons,
        adminSeason: await api.adminSeason(seasons.seasons[0]!.season.id),
        adminSports: await api.adminSports(),
        adminRegions: await api.adminRegions(),
        adminTeams: await api.adminTeams(),
        adminStaff: await api.adminStaff(),
        staffInvites: await api.staffInvites(),
        adminRosters: await api.adminRosters({}),
        facilities: await api.facilities({}),
        attendanceRegisters: await api.attendanceRegisters({ from: day(-7), to: day(0) }),
      };
    },
  },
  {
    name: "coach-teams",
    persona: "coach",
    async run(api) {
      await api.me();
      const mine = await api.myTeams();
      return {
        myTeams: mine,
        team: await api.team(mine[0]!.team.id),
        adminRosters: await api.adminRosters({}),
      };
    },
  },
];
