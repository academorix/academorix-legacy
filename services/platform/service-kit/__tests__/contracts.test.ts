import type {
  EventMapView,
  MapEventView,
  MyRoleCard,
  MyRoleView,
  SessionStudio,
  StudioBoardSummary,
  StudioAiProposal,
  StudioBoardView,
  StudioDrillView,
  StudioLineupSummary,
  StudioLineupView,
  StudioFormation,
  StudioProp,
  StudioPlanSummary,
  StudioPlanView,
  StudioSquad,
  StudioTeam,
  ApprovalInbox,
  DayPassSale,
  DayPassVenueView,
  DayPassView,
  DecideApprovalResult,
  ReceptionBoard,
  VisitorLog,
  VisitorView,
  WalkInMatch,
  AuditChainStatus,
  AuditLogPage,
  RecordHistory,
  ScopeLevelsResult,
  TenancySnapshot,
} from "@academorix/api";
import type {
  Account,
  BusinessEntity,
  ScopeNode,
  Athlete,
  Enrollment,
  TimelineEntry,
} from "@academorix/domain";
import type { LookupResult } from "@academorix/identity";
import { describe, expect, it } from "vitest";

import type {
  AuditChainStatusWire,
  AuditLogPageWire,
  RecordHistoryWire,
} from "../../audit/src/modules/audit/functions/wire.function";
import type {
  ApprovalInboxWire,
  DayPassSaleWire,
  DayPassVenueViewWire,
  DayPassViewWire,
  DecideApprovalResultWire,
  ReceptionBoardWire,
  VisitorLogWire,
  VisitorViewWire,
  WalkInMatchWire,
} from "../../../academorix/academy/reception/src/modules/front_desk/functions/wire.function";
import type {
  MyRoleCardWire,
  MyRoleViewWire,
  SessionStudioWire,
  StudioBoardSummaryWire,
  StudioBoardViewWire,
  StudioDrillViewWire,
  StudioLineupSummaryWire,
  StudioLineupViewWire,
  StudioFormationWire,
  StudioPropWire,
  StudioPlanSummaryWire,
  StudioPlanViewWire,
  StudioSquadWire,
  StudioTeamWire,
} from "../../../academorix/coaching/studio/src/modules/studio/functions/wire.function";
import type { StudioAiProposalWire } from "../../../academorix/coaching/studio/src/modules/ai/actions/ai.action";
import type {
  EventMapWire,
  MapEventWire,
} from "../../../academorix/coaching/studio/src/modules/event_maps/actions/event-map.action";
import type {
  AccountWire,
  BusinessEntityWire,
  ScopeLevelsResultWire,
  ScopeNodeWire,
  TenancySnapshotWire,
} from "../contracts/tenancy";

/*
 * Contract drift check (type level). Every value of the client contract (@academorix/api,
 * @academorix/domain, @academorix/identity) must fit the wire type the backend serves, field
 * for field — the wire only widens branded ids and literal unions to strings. A renamed or
 * missing field fails `pnpm typecheck` here.
 */

type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends (...args: never[]) => unknown
    ? T
    : T extends readonly (infer U)[]
      ? Writable<U>[]
      : T extends object
        ? { -readonly [K in keyof T]: Writable<T[K]> }
        : T;

type Fits<Contract, Wire> = [Writable<Contract>] extends [Wire] ? true : false;
const fits = <T extends true>(v: T) => v;

describe("wire types cover the client contract", () => {
  it("compiles", () => {
    expect([
      fits<Fits<TenancySnapshot, TenancySnapshotWire>>(true),
      fits<Fits<ScopeNode, ScopeNodeWire>>(true),
      fits<Fits<ScopeLevelsResult, ScopeLevelsResultWire>>(true),
      fits<Fits<Account, AccountWire>>(true),
      fits<Fits<BusinessEntity, BusinessEntityWire>>(true),
      fits<Fits<AuditChainStatus, AuditChainStatusWire>>(true),
      fits<Fits<AuditLogPage, AuditLogPageWire>>(true),
      fits<Fits<RecordHistory, RecordHistoryWire>>(true),
      fits<Fits<LookupResult, LookupResultWire>>(true),
      // front desk (M9)
      fits<Fits<ReceptionBoard, ReceptionBoardWire>>(true),
      fits<Fits<WalkInMatch, WalkInMatchWire>>(true),
      fits<Fits<VisitorView, VisitorViewWire>>(true),
      fits<Fits<VisitorLog, VisitorLogWire>>(true),
      fits<Fits<DayPassVenueView, DayPassVenueViewWire>>(true),
      fits<Fits<DayPassView, DayPassViewWire>>(true),
      fits<Fits<DayPassSale, DayPassSaleWire>>(true),
      fits<Fits<ApprovalInbox, ApprovalInboxWire>>(true),
      fits<Fits<DecideApprovalResult, DecideApprovalResultWire>>(true),
      // coach studio
      fits<Fits<StudioTeam, StudioTeamWire>>(true),
      fits<Fits<StudioSquad, StudioSquadWire>>(true),
      fits<Fits<StudioBoardSummary, StudioBoardSummaryWire>>(true),
      fits<Fits<StudioBoardView, StudioBoardViewWire>>(true),
      fits<Fits<StudioAiProposal, StudioAiProposalWire>>(true),
      fits<Fits<StudioDrillView, StudioDrillViewWire>>(true),
      fits<Fits<StudioPlanSummary, StudioPlanSummaryWire>>(true),
      fits<Fits<StudioPlanView, StudioPlanViewWire>>(true),
      fits<Fits<StudioLineupSummary, StudioLineupSummaryWire>>(true),
      fits<Fits<StudioLineupView, StudioLineupViewWire>>(true),
      fits<Fits<StudioFormation, StudioFormationWire>>(true),
      fits<Fits<StudioProp, StudioPropWire>>(true),
      fits<Fits<SessionStudio, SessionStudioWire>>(true),
      fits<Fits<MyRoleCard, MyRoleCardWire>>(true),
      fits<Fits<MyRoleView, MyRoleViewWire>>(true),
      fits<Fits<MapEventView, MapEventWire>>(true),
      fits<Fits<EventMapView, EventMapWire>>(true),
    ]).toHaveLength(35);
  });
});

interface LookupResultWire {
  email: string;
  methods: string[];
  socialProviders: string[];
  workspaces: {
    tenantId: string;
    slug: string;
    name: string;
    logoUrl: string | null;
    brandColor: string;
    role: string | null;
    lastActiveAt: string | null;
    available: boolean;
  }[];
  audience: string;
  firstName: string | null;
}

// --- people (agent-be-people) ---------------------------------------------------------------
import type {
  AdminAthleteDetail,
  AdminAthleteRow,
  AdminHouseholdRow,
  BulkResult,
  DocumentView,
  EligibilityPreview,
  FamilyEnrollment,
  GuardianView,
  HouseholdGuardian,
  ImportResult,
  LeadBoard,
  LeadDetail,
  MessageLeadsResult,
  OfferView,
  RegistrationDetail,
  RegistrationOptions,
  RegistrationView,
  TransferPreview,
  TransferView,
  TrialSessionView,
  WaitlistBoard,
  WaitlistEntryView,
  WaitlistRunResult,
} from "@academorix/api";

import type * as P from "../../../academorix/academy/people/src/modules/people/functions/wire.function";

describe("people wire types cover the client contract", () => {
  it("compiles", () => {
    expect([
      fits<Fits<Athlete, P.AthleteWire>>(true),
      fits<Fits<Enrollment, P.EnrollmentWire>>(true),
      fits<Fits<GuardianView, P.GuardianViewWire>>(true),
      fits<Fits<DocumentView, P.DocumentViewWire>>(true),
      fits<Fits<TransferView, P.TransferViewWire>>(true),
      fits<Fits<TimelineEntry, P.TimelineEntryWire>>(true),
      fits<Fits<AdminAthleteRow, P.AdminAthleteRowWire>>(true),
      fits<Fits<AdminAthleteDetail, P.AdminAthleteDetailWire>>(true),
      fits<Fits<EligibilityPreview, P.EligibilityPreviewWire>>(true),
      fits<Fits<TransferPreview, P.TransferPreviewWire>>(true),
      fits<Fits<BulkResult, P.BulkResultWire>>(true),
      fits<Fits<ImportResult, P.ImportResultWire>>(true),
      fits<Fits<HouseholdGuardian, P.HouseholdGuardianWire>>(true),
      fits<Fits<TrialSessionView, P.TrialSessionViewWire>>(true),
      fits<Fits<LeadBoard, P.LeadBoardWire>>(true),
      fits<Fits<LeadDetail, P.LeadDetailWire>>(true),
      fits<Fits<MessageLeadsResult, P.MessageLeadsResultWire>>(true),
      fits<Fits<RegistrationView, P.RegistrationViewWire>>(true),
      fits<Fits<RegistrationDetail, P.RegistrationDetailWire>>(true),
      fits<Fits<RegistrationOptions, P.RegistrationOptionsWire>>(true),
      fits<Fits<OfferView, P.OfferViewWire>>(true),
      fits<Fits<WaitlistEntryView, P.WaitlistEntryViewWire>>(true),
      fits<Fits<WaitlistBoard, P.WaitlistBoardWire>>(true),
      fits<Fits<WaitlistRunResult, P.WaitlistRunResultWire>>(true),
      fits<Fits<FamilyEnrollment, P.FamilyEnrollmentWire>>(true),
      fits<Fits<AdminHouseholdRow, P.AdminHouseholdRowWire>>(true),
    ]).toHaveLength(26);
  });
});

// --- care services (agent-be-care): safety, medical, messaging, documents --------------------
import type {
  AccessLogView,
  ConsentCenterView,
  ConsentReport,
  CredentialBoard,
  EmergencyAlertView,
  FamilyConsentReport,
  FamilyConsentStatus,
  EmergencyBroadcastView,
  FamilySafetyOverview,
  IncidentView,
  MedicalCardView,
  MedicalProfileView,
  MedicalRoster,
  MessageContact,
  PickupOverview,
  SafeguardingCaseDetail,
  SafeguardingQueue,
  SafetySettings,
  SessionSafetyView,
  SignableDocument,
  SignatureRequestView,
  TeamMedicalStatus,
  TemplateView,
  ThreadDetail,
  VerifyPickupResult,
} from "@academorix/api";

import type * as CareDocs from "../../../academorix/care/documents/src/modules/documents/functions/wire.function";
import type * as CareMed from "../../../academorix/care/medical/src/modules/medical/functions/wire.function";
import type * as CareMsg from "../../../academorix/comms/messaging/src/modules/messaging/actions/api.action";
import type * as CareSafety from "../../../academorix/care/safety/src/modules/safety/functions/wire.function";

describe("care wire types cover the client contract", () => {
  it("compiles", () => {
    expect([
      fits<Fits<FamilySafetyOverview, CareSafety.FamilySafetyWire>>(true),
      fits<Fits<PickupOverview, CareSafety.PickupOverviewWire>>(true),
      fits<Fits<ConsentCenterView, CareSafety.ConsentCenterWire>>(true),
      fits<Fits<AccessLogView, CareSafety.AccessLogWire>>(true),
      fits<Fits<IncidentView, CareSafety.IncidentWire>>(true),
      fits<Fits<EmergencyAlertView, CareSafety.EmergencyAlertWire>>(true),
      fits<Fits<SessionSafetyView, CareSafety.SessionSafetyWire>>(true),
      fits<Fits<VerifyPickupResult, CareSafety.VerifyPickupResultWire>>(true),
      fits<Fits<SafeguardingQueue, CareSafety.SafeguardingQueueWire>>(true),
      fits<Fits<SafeguardingCaseDetail, CareSafety.SafeguardingCaseDetailWire>>(true),
      fits<Fits<CredentialBoard, CareSafety.CredentialBoardWire>>(true),
      fits<Fits<SafetySettings, CareSafety.SafetySettingsWire>>(true),
      fits<Fits<ConsentReport, CareSafety.ConsentReportWire>>(true),
      fits<Fits<FamilyConsentStatus, CareSafety.FamilyConsentStatusWire>>(true),
      fits<Fits<FamilyConsentReport, CareSafety.FamilyConsentReportWire>>(true),
      fits<Fits<EmergencyBroadcastView, CareSafety.EmergencyBroadcastWire>>(true),
      fits<Fits<MedicalCardView, CareMed.MedicalCardViewWire>>(true),
      fits<Fits<MedicalProfileView, CareMed.MedicalProfileViewWire>>(true),
      fits<Fits<MedicalRoster, CareMed.MedicalRosterWire>>(true),
      fits<Fits<TeamMedicalStatus, CareMed.TeamMedicalStatusWire>>(true),
      fits<Fits<ThreadDetail, CareMsg.ThreadDetailWire>>(true),
      fits<Fits<MessageContact, CareMsg.ContactWire>>(true),
      fits<Fits<SignatureRequestView, CareDocs.SignatureRequestWire>>(true),
      fits<Fits<SignableDocument, CareDocs.SignableDocumentWire>>(true),
      fits<Fits<TemplateView, CareDocs.TemplateWire>>(true),
    ]).toHaveLength(25);
  });
});
