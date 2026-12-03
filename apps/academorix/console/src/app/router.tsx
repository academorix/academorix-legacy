/**
 * @file router.tsx
 * @description Purpose: The console's route table: every page, drawer and redirect, lazily loaded, behind the shell and RouteGate.
 * Boundary: routes only; a page decides its own reads and writes, and the server decides access (RouteGate mirrors it).
 * Runtime: console (React Router, browser and desktop).
 * Governing contract: apps/academorix/docs/src/internal/standards/ui.md; console-conventions.md; ACA-2881 adds /me/safeguarding-lead.
 */
import type { ConsoleMessageKey } from "@/components/i18n/message-key";
import { useFlag } from "@academorix/api/react";
import { appsStoreOpen } from "@academorix/domain";
import {
  Component,
  isValidElement,
  lazy,
  Suspense,
  useMemo,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from "react";
import {
  createBrowserRouter,
  matchRoutes,
  Navigate,
  UNSAFE_RouteContext,
  useLocation,
  useParams,
  useRoutes,
  type RouteObject,
} from "react-router";

import { lastRoute } from "@/components/dashboard/settings/last-route";
import { SettingsBackdropFrame } from "@/components/platform/settings-window/backdrop";
import { closeTarget } from "@/components/platform/settings-window/model";
import { APP_ENV } from "@/functions/config.function";
import { canonicalPath, LEGACY_ROUTE_PATHS } from "@/functions/legacy-routes.function";
import { watchNavigatedCredentials } from "@/functions/link-credentials";

import {
  AppRoot,
  ConsoleGate,
  KioskGate,
  OnboardingGate,
  PageSkeleton,
  RouteError,
  RoutePage,
} from "./root";

/*
 * The console's routes (React Router 7, data mode). Every page is lazy — one chunk per
 * module — behind a Suspense skeleton. Overlays are child routes rendered over their
 * page (Medusa-style): the page renders <Outlet /> (RoutePage does it), so a refresh or
 * a shared link rebuilds page + drawer.
 */

type Preloadable = ComponentType<any> & { preload?: () => Promise<unknown> }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** `lazy()` for a named export — each import() is its own chunk; `.preload()` fetches it early. */
function named<M, K extends keyof M>(load: () => Promise<M>, key: K): Preloadable {
  const component: Preloadable = lazy(async () => ({
    default: (await load())[key] as ComponentType<any>, // eslint-disable-line @typescript-eslint/no-explicit-any
  }));
  component.preload = load;
  return component;
}

const Overview = named(() => import("@/components/dashboard/overview-view"), "OverviewView");
const Structure = named(() => import("@/components/dashboard/structure-view"), "StructureView");
const Seasons = named(() => import("@/components/dashboard/seasons-view"), "SeasonsView");
const SeasonDetail = named(
  () => import("@/components/dashboard/season-detail-view"),
  "SeasonDetailPage",
);
const Athletes = named(() => import("@/components/dashboard/athletes-view"), "AthletesView");
const familiesPage = () => import("@/components/dashboard/families/families-view");
const Families = named(familiesPage, "FamiliesView");
const Household = named(familiesPage, "HouseholdRoute");
const LinkGuardian = named(familiesPage, "LinkGuardianRoute");
const GuardianImport = named(
  () => import("@/components/dashboard/families/guardian-import"),
  "ImportGuardiansRoute",
);
const Staff = named(() => import("@/components/dashboard/staff-view"), "StaffView");
const StaffInvite = named(
  () => import("@/components/dashboard/staff/staff-invite-flow"),
  "StaffInviteRoute",
);
const staffProfile = () => import("@/components/dashboard/staff/staff-profile");
const StaffProfile = named(staffProfile, "StaffProfileRoute");
const StaffFileEntry = named(
  () => import("@/components/dashboard/staff/staff-file-forms"),
  "StaffFileEntryRoute",
);
const StaffAssign = named(
  () => import("@/components/dashboard/staff/staff-assignment-flows"),
  "StaffAssignRoute",
);
const StaffTransfer = named(
  () => import("@/components/dashboard/staff/staff-assignment-flows"),
  "StaffTransferRoute",
);
const StaffTransfers = named(
  () => import("@/components/dashboard/staff/staff-transfers-view"),
  "StaffTransfersView",
);
const StaffEdit = named(
  () => import("@/components/dashboard/staff/staff-edit-flow"),
  "StaffEditRoute",
);
const StaffCredential = named(
  () => import("@/components/dashboard/safety/credentials-view"),
  "StaffCredentialRoute",
);
const Teams = named(() => import("@/components/dashboard/teams-view"), "TeamsView");
const TeamCreate = named(
  () => import("@/components/dashboard/teams/team-create-flow"),
  "TeamCreateRoute",
);
const StaffImport = named(
  () => import("@/components/dashboard/staff/staff-import"),
  "ImportStaffRoute",
);
const TeamImport = named(
  () => import("@/components/dashboard/teams/team-import"),
  "ImportTeamsRoute",
);
const TeamEdit = named(
  () => import("@/components/dashboard/teams/team-create-flow"),
  "TeamEditRoute",
);
// Console pages that left "planned" (regions, rosters, trials, private sessions, registers,
// memberships) — one chunk per page.
const regionsPage = () => import("@/components/dashboard/regions/regions-view");
const Regions = named(regionsPage, "RegionsView");
const RegionCreate = named(regionsPage, "RegionCreateRoute");
const RegionDetail = named(regionsPage, "RegionRoute");
const RegionEdit = named(
  () => import("@/components/dashboard/regions/region-edit-drawer"),
  "RegionEditRoute",
);
const rostersPage = () => import("@/components/dashboard/rosters/rosters-view");
const Rosters = named(rostersPage, "RostersView");
const RosterAdd = named(rostersPage, "RosterAddRoute");
const trialsPage = () => import("@/components/dashboard/trials/trials-view");
const Trials = named(trialsPage, "TrialsView");
const TrialInviteFlow = named(trialsPage, "TrialInviteRoute");
const TrialSlotCreate = named(trialsPage, "TrialSlotCreateRoute");
const TrialCandidate = named(trialsPage, "TrialCandidateRoute");
const TrialVideo = named(
  () => import("@/components/dashboard/trials/trial-video"),
  "TrialVideoRoute",
);
const privateSessionsPage = () =>
  import("@/components/dashboard/private-sessions/private-sessions-view");
const PrivateSessions = named(privateSessionsPage, "PrivateSessionsView");
const PrivateBookingCreate = named(privateSessionsPage, "PrivateBookingCreateRoute");
const PrivateBooking = named(privateSessionsPage, "PrivateBookingRoute");
const PrivateCoach = named(privateSessionsPage, "PrivateCoachRoute");
const Registers = named(
  () => import("@/components/dashboard/registers/registers-view"),
  "RegistersView",
);
const CheckIn = named(
  () => import("@/components/dashboard/attendance/check-in-view"),
  "CheckInView",
);
const membershipsPage = () => import("@/components/dashboard/memberships/memberships-view");
const Memberships = named(membershipsPage, "MembershipsView");
const MembershipDetail = named(membershipsPage, "MembershipRoute");
const Schedule = named(() => import("@/components/dashboard/schedule-view"), "ScheduleView");
const EventLink = named(
  () => import("@/components/dashboard/schedule/event-link"),
  "EventLinkRoute",
);
const historyImportPage = () => import("@/components/dashboard/schedule/history-import");
const ImportSessionHistory = named(historyImportPage, "ImportSessionHistoryRoute");
const ImportAttendanceHistory = named(historyImportPage, "ImportAttendanceHistoryRoute");
const ImportPastMatches = named(historyImportPage, "ImportPastMatchesRoute");
const Matches = named(() => import("@/components/dashboard/schedule/matches-view"), "MatchesView");
const NewSession = named(
  () => import("@/components/dashboard/schedule/new-session-flow"),
  "NewSessionRoute",
);
const CalendarSync = named(
  () => import("@/components/dashboard/schedule/calendar-sync-page"),
  "CalendarSyncSettingsPage",
);
const Finance = named(() => import("@/components/dashboard/finance-view"), "FinanceView");
const Payments = named(() => import("@/components/dashboard/finance-view"), "PaymentsView");
const payoutsPage = () => import("@/components/dashboard/finance-ops/payouts-view");
const BalancePayouts = named(payoutsPage, "BalancePayoutsView");
const PayoutDetail = named(payoutsPage, "PayoutDetailRoute");
const InvoiceCreate = named(
  () => import("@/components/dashboard/commerce/invoice-actions"),
  "InvoiceCreateRoute",
);
const ImportOpeningBalances = named(
  () => import("@/components/dashboard/commerce/opening-balances-import"),
  "ImportOpeningBalancesRoute",
);
// Finance ops (expenses, payroll, P&L overview).
const expensesPage = () => import("@/components/dashboard/finance-ops/expenses-view");
const Expenses = named(expensesPage, "ExpensesView");
const ExpenseCreate = named(expensesPage, "ExpenseCreateRoute");
const ExpenseDetail = named(expensesPage, "ExpenseDetailRoute");
const RecurringCreate = named(expensesPage, "RecurringCreateRoute");
const VendorCreate = named(expensesPage, "VendorCreateRoute");
const CategoryCreate = named(expensesPage, "CategoryCreateRoute");
const payrollPage = () => import("@/components/dashboard/finance-ops/payroll-view");
const Payroll = named(payrollPage, "PayrollView");
const PrepareRun = named(payrollPage, "PrepareRunRoute");
const PayRunDetail = named(payrollPage, "PayRunRoute");
const PayProfileCreate = named(payrollPage, "PayProfileCreateRoute");
const PayProfileEdit = named(payrollPage, "PayProfileEditRoute");
// Reports & analytics (attendance analytics, reports, saved + scheduled reports).
const reportsHome = () => import("@/components/dashboard/reports/reports-home-view");
const attendanceAnalytics = () =>
  import("@/components/dashboard/reports/attendance-analytics-view");
const ReportsHome = named(reportsHome, "ReportsHomeView");
const ReportSchedule = named(reportsHome, "ScheduleRoute");
const ReportView = named(() => import("@/components/dashboard/reports/report-view"), "ReportView");
const TermReview = named(
  () => import("@/components/dashboard/reports/term-review-view"),
  "TermReviewView",
);
const OnboardingAnalytics = named(
  () => import("@/components/dashboard/reports/onboarding-analytics-view"),
  "OnboardingAnalyticsView",
);
const FinanceReports = named(
  () => import("@/components/dashboard/reports/finance-reports-view"),
  "FinanceReportsView",
);
const AttendanceAnalytics = named(attendanceAnalytics, "AttendanceAnalyticsView");
const AthleteAttendance = named(attendanceAnalytics, "AthleteAttendanceRoute");
const financeOverview = () => import("@/components/dashboard/finance-ops/overview-view");
const FinanceOverview = named(financeOverview, "FinanceOverviewView");
const FinanceBudget = named(financeOverview, "FinanceBudgetRoute");
const Announcements = named(
  () => import("@/components/dashboard/announcements-view"),
  "AnnouncementsView",
);
const MyProfile = named(() => import("@/components/dashboard/my-profile-view"), "MyProfileView");
const MyNotifications = named(
  () => import("@/components/dashboard/my-notifications-view"),
  "MyNotificationsView",
);
const NotFound = named(() => import("@/routes/planned"), "NotFoundRoute");
const Facilities = named(
  () => import("@/components/dashboard/facilities/facilities-view"),
  "FacilitiesView",
);
// Venue is its own app on `/venue/*` (ADR 0079): the console keeps only the stub that hands those addresses over.
const ProductStub = named(() => import("@/routes/product-stub"), "ProductStub");
const VenueCameras = named(
  () => import("@/components/dashboard/vision/cameras/venue-cameras-view"),
  "VenueCamerasView",
);
// The Vision home's camera part (ACA-2830, board VisionAddStream): behind venue.cameras.available + venue.cameras.
const VisionHome = named(
  () => import("@/components/dashboard/vision/vision-home-view"),
  "VisionHomeView",
);
const FacilityBookings = named(
  () => import("@/components/dashboard/facilities/bookings-view"),
  "BookingsView",
);
const hiresPage = () => import("@/components/dashboard/facilities/hires-view");
const HireSettings = named(
  () => import("@/components/dashboard/facilities/hire-settings-view"),
  "HireSettingsView",
);
const HireSeries = named(hiresPage, "HireSeriesView");
const HireSeriesCreate = named(hiresPage, "HireSeriesCreateRoute");
const HireSeriesDetail = named(hiresPage, "HireSeriesDetailRoute");
const GlobalIdLinks = named(
  () => import("@/components/dashboard/facilities/global-id-links-view"),
  "GlobalIdLinksView",
);

// M4 Enrollment & CRM (leads kanban, registrations review, waitlists, offers).
const leadsPage = () => import("@/components/dashboard/enrollment/leads-view");
const leadDrawer = () => import("@/components/dashboard/enrollment/lead-drawer");
const registrationsPage = () => import("@/components/dashboard/enrollment/registrations-view");
const Leads = named(leadsPage, "LeadsView");
const LeadCreate = named(leadDrawer, "LeadCreateRoute");
const LeadDetail = named(leadDrawer, "LeadDetailRoute");
const Registrations = named(registrationsPage, "RegistrationsView");
const RegistrationDetail = named(registrationsPage, "RegistrationDetailRoute");
const Waitlist = named(
  () => import("@/components/dashboard/enrollment/waitlist-view"),
  "WaitlistView",
);
const Offers = named(() => import("@/components/dashboard/enrollment/offers-view"), "OffersView");

const structure = () => import("@/routes/structure");
const BranchCreate = named(structure, "BranchCreateRoute");
const BranchEdit = named(structure, "BranchEditRoute");
const BranchPage = named(() => import("@/components/dashboard/branch/branch-page"), "BranchPage");

const seasons = () => import("@/routes/seasons");
const SeasonCreate = named(seasons, "SeasonCreateRoute");
const WindowForm = named(seasons, "WindowRoute");
const AgeRuleForm = named(seasons, "AgeRuleRoute");

const SportTerms = named(() => import("@/routes/settings"), "SportTermsRoute");
const CustomField = named(() => import("@/components/dashboard/custom-fields"), "CustomFieldRoute");

const settings = () => import("@/components/dashboard/settings");
// Under the new shell (console.shell.v2) Settings is one window over the page (R1-06).
const settingsWindow = () => import("@/components/platform/settings-window");
const SettingsWindowLayout = named(settingsWindow, "SettingsWindowLayout");
const SettingsLayout = named(settings, "SettingsLayout");
const OrganizationSettings = named(settings, "OrganizationSettingsPage");
const OrganizationBilling = named(settings, "OrganizationBillingPage");
const OrganizationMap = named(settings, "OrganizationMapPage");
const EntityCreate = named(settings, "EntityCreateRoute");
const EntityEdit = named(settings, "EntityEditRoute");
const AcademyCreate = named(settings, "AcademyCreateRoute");
const GeneralSettings = named(settings, "GeneralSettingsPage");
const UsersSettings = named(settings, "UsersSettingsPage");
const NumberingDrawer = named(settings, "NumberingDrawerRoute");
const PlanSettings = named(settings, "PlanSettingsPage");
const PaySettings = named(() => import("@/components/dashboard/settings/pay-page"), "PayPage");
// R1-19: `/settings/payments` is the Payments tab of Money under `console.shell.v2`.
const PaymentsTabGate = named(
  () => import("@/components/dashboard/settings/pay-page"),
  "PaymentsTabGate",
);
const GoLive = named(() => import("@/components/dashboard/setup/go-live-page"), "GoLivePage");
const RequirementsSettings = named(
  () => import("@/components/dashboard/setup/requirements-page"),
  "RequirementsPage",
);
// ACA-2881: the person asked to be the safeguarding lead answers here (the notice links to it).
const SafeguardingLeadOffer = named(
  () => import("@/components/dashboard/setup/safeguarding-lead-offer-page"),
  "SafeguardingLeadOfferPage",
);
const RequirementDocument = named(
  () => import("@/components/dashboard/setup/requirement-documents"),
  "RequirementDocumentRoute",
);
const AiSettings = named(settings, "AiSettingsPage");
// K3 (ACA-1202): Settings, one page per module.
const ModulesSettings = named(
  () => import("@/components/dashboard/settings/modules/modules-page"),
  "ModulesSettingsPage",
);
const BrandingSettings = named(settings, "BrandingSettingsPage");
const StructureSettings = named(settings, "StructureSettingsPage");
const SportsSettings = named(settings, "SportsInSettings");
const SpecSettings = named(settings, "SpecSettingsPage");
const FrameworkSettings = named(settings, "FrameworkSettingsPage");
const MemberDefaults = named(settings, "MemberDefaultsPage");
const LayoutOverviewSettings = named(settings, "LayoutOverviewPage");
const LayoutArrange = named(settings, "LayoutArrangeRoute");
const SalesBilling = named(settings, "SalesBillingPage");
const PoliciesSettings = named(settings, "PoliciesPage");
const SpecRow = named(settings, "SpecRowDrawer");
const AuditSettings = named(() => import("@/components/dashboard/audit"), "AuditLogSettingsPage");
// Background processes (BL 14.15): stuck workflow runs, their steps, cancel.
const WorkflowRunsSettings = named(
  () => import("@/components/dashboard/workflows"),
  "WorkflowRunsSettingsPage",
);
const footbar = () => import("@/components/dashboard/footbar");
const FootbarSettings = named(footbar, "FootbarSettingsPage");
const Connectors = named(settings, "ConnectorsPage");
const ConnectorDetail = named(settings, "ConnectorDetailPage");
const WebhooksSettings = named(settings, "WebhooksSettingsPage");
const SmsProviderSettings = named(settings, "SmsProviderSettingsPage");
const FormsSettings = named(settings, "FormsSettingsPage");
const FormEditor = named(settings, "FormEditorPage");
const TeamLoad = named(footbar, "TeamLoadView");
const FootbarSuggestions = named(footbar, "SuggestionsView");
const athletes = () => import("@/routes/athletes");
const RegisterAthlete = named(athletes, "RegisterAthleteRoute");
const ImportAthletes = named(athletes, "ImportAthletesRoute");
const QuickAddAthlete = named(athletes, "QuickAddAthleteRoute");
const AthleteProfile = named(athletes, "AthleteProfileRoute");
const AthleteTransfer = named(athletes, "TransferRoute");
const SignIn = named(() => import("@/routes/sign-in"), "default");
const SignUp = named(() => import("@/routes/sign-up"), "default");
const ForgotPassword = named(() => import("@/routes/forgot-password"), "default");
const PersonalJourney = named(
  () => import("@/components/onboarding/personal-journey"),
  "PersonalJourneyPage",
);
const AcademyJourney = named(
  () => import("@/components/onboarding/academy-journey"),
  "AcademyJourneyPage",
);
const ResetPassword = named(() => import("@/routes/reset-password"), "default");
const authStatus = () => import("@/routes/auth-status");
const SessionExpired = named(authStatus, "SessionExpiredPage");
const InviteAccept = named(authStatus, "InviteAcceptPage");
const InviteLink = named(authStatus, "InviteLinkPage");
const Handoff = named(authStatus, "HandoffPage");
const CustomHost = named(authStatus, "CustomHostPage");
const AuthReturn = named(authStatus, "AuthReturnPage");
const SsoComplete = named(() => import("@/routes/sso-complete"), "default");
const ChooseRealm = named(() => import("@/routes/choose-realm"), "default");
const AccountPage = named(() => import("@/routes/account"), "default");
const DesktopAuthorize = named(() => import("@/routes/desktop-authorize"), "default");
const OAuthAuthorize = named(() => import("@/routes/oauth-authorize"), "default");
const AiApprove = named(() => import("@/routes/ai-approve"), "default");
const AiBriefStop = named(() => import("@/routes/ai-brief-stop"), "default");
const LinkChat = named(() => import("@/routes/link-chat"), "default");
// "This wasn't me" on an email-unlock notice (ACA-2901 f4).
const WasntMe = named(() => import("@/routes/wasnt-me"), "default");
// The undo link of an address change, mailed to the previous address (ACA-2977).
const EmailUndo = named(() => import("@/routes/email-undo"), "default");
const AuthorityInvite = named(() => import("@/routes/authority-invite"), "default");
const SearchResults = named(() => import("@/routes/search"), "default");
const MySecurity = named(() => import("@/routes/me-security"), "MySecurityPage");
// "Get the apps" (X19): a sub-page reached from the account menu and the help panel.
const AppsPage = named(() => import("@/components/dashboard/apps/apps-page"), "AppsPage");
// The Apps store's install hand-off (ACA-2606): /apps/<appId> opens the app's install drawer. Not a
// route in a production build while the store is closed there (the same switch as the store's
// pages and tenancy's install endpoints, `APPS_STORE_IN_PRODUCTION` in @academorix/domain).
const APPS_STORE_OPEN = appsStoreOpen(APP_ENV === "production");
const AppInstallPage = named(
  () => import("@/components/dashboard/apps/install-drawer"),
  "AppInstallPage",
);
const StreamingAppPage = named(
  () => import("@/components/dashboard/apps/streaming-app-page"),
  "StreamingAppPage",
);
// Commerce (orders, refunds, returns, disputes, cases, wallets, discounts, payment plans).
const Orders = named(() => import("@/components/dashboard/commerce/orders-view"), "OrdersView");
const OrderCreate = named(
  () => import("@/components/dashboard/commerce/order-create"),
  "OrderCreateRoute",
);
const OrderDetail = named(
  () => import("@/components/dashboard/commerce/order-detail"),
  "OrderDetailRoute",
);
const Shop = named(() => import("@/components/dashboard/shop/shop-view"), "ShopView");
const ShopProduct = named(
  () => import("@/components/dashboard/shop/shop-view"),
  "ProductDetailRoute",
);
const refundsPage = () => import("@/components/dashboard/commerce/refunds-view");
const Refunds = named(refundsPage, "RefundsView");
const RefundCreate = named(refundsPage, "RefundCreateRoute");
const Returns = named(() => import("@/components/dashboard/commerce/returns-view"), "ReturnsView");
const disputesPage = () => import("@/components/dashboard/commerce/disputes-view");
const Disputes = named(disputesPage, "DisputesView");
const DisputeDetail = named(disputesPage, "DisputeDetailRoute");
const casesPage = () => import("@/components/dashboard/commerce/cases-view");
const Cases = named(casesPage, "CasesView");
const CaseCreate = named(casesPage, "CaseCreateRoute");
const CaseDetail = named(casesPage, "CaseDetailRoute");
const walletsPage = () => import("@/components/dashboard/commerce/wallets-view");
const Wallets = named(walletsPage, "WalletsView");
const WalletAdjust = named(walletsPage, "WalletAdjustRoute");
const discountsPage = () => import("@/components/dashboard/commerce/discounts-view");
const feePlansPage = () => import("@/components/dashboard/commerce/fee-plans-view");
const FeePlans = named(feePlansPage, "FeePlansView");
const FeePlanCreate = named(feePlansPage, "FeePlanCreateRoute");
const FeePlanEdit = named(feePlansPage, "FeePlanEditRoute");
const Discounts = named(discountsPage, "DiscountsView");
const DiscountCreate = named(discountsPage, "DiscountCreateRoute");
const DiscountEdit = named(discountsPage, "DiscountEditRoute");
const schoolsPage = () => import("@/components/dashboard/commerce/schools-view");
const Schools = named(schoolsPage, "SchoolsView");
const SchoolCreate = named(schoolsPage, "SchoolCreateRoute");
const SchoolEdit = named(schoolsPage, "SchoolEditRoute");
const SchoolRecord = named(schoolsPage, "SchoolRecordRoute");
const SchoolAthleteAdd = named(schoolsPage, "SchoolAthleteAddRoute");
const SchoolPurchaseOrderNew = named(schoolsPage, "SchoolPurchaseOrderNewRoute");
const SchoolPurchaseOrderEdit = named(schoolsPage, "SchoolPurchaseOrderEditRoute");
const SchoolInvoiceNew = named(schoolsPage, "SchoolInvoiceNewRoute");
const SchoolSplit = named(schoolsPage, "SchoolSplitRoute");
const plansPage = () => import("@/components/dashboard/commerce/payment-plans-view");
const PaymentPlans = named(plansPage, "PaymentPlansView");
const PaymentPlanCreate = named(plansPage, "PaymentPlanCreateRoute");
const InvoicingSettings = named(
  () => import("@/components/dashboard/commerce/settings-invoicing"),
  "InvoicingSettingsPage",
);
const MembershipsSettings = named(
  () => import("@/components/dashboard/commerce/settings-memberships"),
  "MembershipsSettingsPage",
);
// Spec 058 Phase 1c: the price book, booking policies, per-player units and the exceptions queue.
const pricingPage = () => import("@/components/dashboard/commerce/pricing-settings");
const PricingSettings = named(pricingPage, "PricingSettingsPage");
const BookingPolicies = named(pricingPage, "BookingPoliciesPage");
const Entitlements = named(
  () => import("@/components/dashboard/commerce/entitlements-view"),
  "EntitlementsView",
);
const Exceptions = named(
  () => import("@/components/dashboard/commerce/exceptions-view"),
  "ExceptionsView",
);
const notifications = () => import("@/components/dashboard/notifications");
const SendAnnouncement = named(notifications, "SendAnnouncementRoute");
const DeliveryLog = named(notifications, "DeliveryLogView");
const NotificationSettings = named(notifications, "NotificationSettingsPage");
const EmailBranding = named(notifications, "EmailBrandingSettingsPage");
const NotificationTemplates = named(notifications, "NotificationTemplatesView");
const safety = () => import("@/routes/safety");
const Safeguarding = named(safety, "SafeguardingView");
const SafeguardingCase = named(safety, "SafeguardingCaseRoute");
const Incidents = named(safety, "IncidentsView");
const IncidentDetail = named(safety, "IncidentDetailRoute");
const RtpClearance = named(safety, "RtpClearanceRoute");
const Credentials = named(safety, "CredentialsView");
const CredentialCreate = named(safety, "CredentialCreateRoute");
const ConsentReport = named(safety, "ConsentReportView");
const AccessLog = named(safety, "AccessLogView");
const Emergency = named(safety, "EmergencyView");
const EmergencyCreate = named(safety, "EmergencyCreateRoute");
const EmergencyRollCall = named(safety, "EmergencyRollCallRoute");
const SafeguardingSettings = named(safety, "SafeguardingSettingsPage");

// Coach Studio — the board editor is its own chunk (the only one that loads Konva).
const StudioHome = named(() => import("@/components/studio/studio-home"), "StudioHome");
const StudioBoard = named(() => import("@/components/studio/board-editor"), "BoardEditorRoute");
const StudioPlan = named(() => import("@/components/studio/plan-builder"), "PlanBuilderRoute");
const StudioDrills = named(() => import("@/components/studio/drill-library"), "DrillLibraryRoute");
const Curricula = named(() => import("@/components/studio/curricula"), "CurriculaRoute");

// Development (tests, pathways & scouting, awards) + Competition (competitions, fixtures, standings).
const development = () => import("@/components/dashboard/development");
const Performance = named(development, "PerformanceView");
const RecordResults = named(development, "RecordResultsRoute");
const TestSessionDrawer = named(development, "TestSessionRoute");
const AthletePerformance = named(development, "AthletePerformanceRoute");
const Pathways = named(development, "PathwaysView");
const Promote = named(development, "PromoteRoute");
const ProspectCreate = named(development, "ProspectCreateRoute");
const ScoutingNote = named(development, "ScoutingNoteRoute");
const ScoutingSubject = named(development, "ScoutingSubjectRoute");
const TrialInvite = named(development, "TrialInviteRoute");
const Awards = named(development, "AwardsView");
const AwardDetail = named(development, "AwardDetailRoute");
const IssueAward = named(development, "IssueAwardRoute");
const AwardTemplateCreate = named(development, "AwardTemplateCreateRoute");
const Goals = named(development, "GoalsView");
const Progress = named(development, "ProgressView");
const AthleteProgress = named(development, "AthleteProgressRoute");
const Assessments = named(development, "AssessmentsView");
const CoachNotes = named(development, "CoachNotesView");
const DevelopmentOverview = named(development, "DevelopmentOverviewView");
const AthleteAssessments = named(development, "AthleteAssessmentsRoute");
const AssessmentDetail = named(development, "AssessmentDetailRoute");
const Gradings = named(development, "GradingsView");
const GradingCreate = named(development, "GradingCreateRoute");
const GradingDetail = named(development, "GradingDetailRoute");
const competition = () => import("@/components/dashboard/competition");
const Competitions = named(competition, "CompetitionsView");
const CompetitionCreate = named(competition, "CompetitionCreateRoute");
const CompetitionDetail = named(competition, "CompetitionDetailRoute");
const Fixtures = named(competition, "FixturesView");
const FixtureDetail = named(competition, "FixtureDetailRoute");
const Standings = named(competition, "StandingsView");
const CompetitionHistory = named(competition, "CompetitionHistoryView");
const MatchLive = named(competition, "MatchLiveView");
const MatchReports = named(competition, "MatchReportsView");
// Approvals for writes an outside assistant asked for (ACA-2723, behind `ai.approvals.outside`).
const OutsideApprovals = named(
  () => import("@/components/dashboard/assistant/outside-approvals"),
  "OutsideApprovalsView",
);
// Auto stories (plan ai-full-scope §17): the story draft approval queue.
const StoryDrafts = named(() => import("@/components/dashboard/community"), "StoryDraftsView");
// Video analysis (phase 5a, behind `video.analysis`): the coach's match review.
const MatchVideoReview = named(() => import("@/components/dashboard/video"), "MatchReviewRoute");
const Ladders = named(competition, "LaddersView");
const LadderCreate = named(competition, "LadderCreateRoute");
const LadderDetail = named(competition, "LadderDetailRoute");
// Player highlight reels (behind `video.highlights`): the coach's approval queue.
const HighlightQueue = named(() => import("@/components/dashboard/video"), "HighlightQueueRoute");
// Skills challenges (AI scope wave 2, behind `video.skillsChallenges`): the coach's view.
const SkillsChallenges = named(
  () => import("@/components/dashboard/video"),
  "SkillsChallengesView",
);
const SkillChallenge = named(() => import("@/components/dashboard/video"), "SkillChallengeRoute");
const StudioLineup = named(
  () => import("@/components/studio/lineup-builder"),
  "LineupBuilderRoute",
);
const StudioEventMap = named(() => import("@/components/studio/event-map"), "EventMapRoute");
// R1-89: the season plan (weeks, phases, load).
const StudioSeason = named(() => import("@/components/studio/season-plan"), "SeasonPlanRoute");
const StudioFormations = named(
  () => import("@/components/studio/formations-page"),
  "FormationsRoute",
);
const StudioEditorFrame = named(
  () => import("@/components/studio/studio-page"),
  "StudioEditorFrame",
);
// The academy Website editor (sites-builder §3): full screen, behind `sites.builder` inside.
const WebsiteEditor = named(
  () => import("@/components/website/website-route"),
  "WebsiteEditorRoute",
);
// Website widgets (study 03-embed-widgets §12, behind `sites.widgets` inside): the Widgets page
// and the "Add a widget to your site" route drawer over it.
// The approval page a WordPress plugin or Shopify app sends an admin to (boards EmbedWordPress /
// EmbedShopify, "Connect: an admin says yes"): a console route, never a page on a public site host.
const ConnectApproval = named(
  () => import("@/components/website/widgets/connect-page"),
  "ConnectApprovalRoute",
);
const widgetsPage = () => import("@/components/website/widgets/widgets-page");
const WebsiteWidgets = named(widgetsPage, "WidgetsRoute");
// Who sees the academy website (Website → Visibility): coming soon, password, live, maintenance.
const WebsiteVisibility = named(
  () => import("@/components/website/visibility-page"),
  "WebsiteVisibilityRoute",
);
// An organisation's website hub (board SiteOrgHub): the hub page's settings.
const WebsiteOrgHub = named(() => import("@/components/website/org-hub"), "OrgHubRoute");
// Which teams the website shows (board TeamWebsiteSwitches): the Teams page's Website view.
const TeamsWebsite = named(
  () => import("@/components/website/teams-website-page"),
  "TeamsWebsiteRoute",
);
const WebsiteWidgetSetup = named(
  () => import("@/components/website/widgets/setup-drawer"),
  "WidgetSetupRoute",
);

// Front desk (M9): reception board, visitor log + day passes, approvals inbox.
const Reception = named(
  () => import("@/components/dashboard/front-desk/reception-view"),
  "ReceptionView",
);
const Kiosk = named(
  () => import("@/components/dashboard/front-desk/kiosk/kiosk-view"),
  "KioskView",
);
const visitorsPage = () => import("@/components/dashboard/front-desk/visitors-view");
const Visitors = named(visitorsPage, "VisitorsView");
const VisitorCreate = named(visitorsPage, "VisitorCreateRoute");
const DayPassSale = named(visitorsPage, "DayPassSaleRoute");
const Approvals = named(
  () => import("@/components/dashboard/front-desk/approvals-view"),
  "ApprovalsView",
);

// Messages (M10), documents & e-signature, medical (M11) — agent-care.
const Messages = named(() => import("@/components/dashboard/care/messages-view"), "MessagesView");
// The media library (ACA-893): consented photos, owners and admins only.
const MediaLibrary = named(
  () => import("@/components/dashboard/media/media-library-view"),
  "MediaLibraryView",
);
// Showcase (spec 059): the academy's studio, behind the `showcase` module flag.
const ShowcaseHome = named(() => import("@/components/dashboard/showcase"), "ShowcaseHomeView");
const ShowcaseQueue = named(() => import("@/components/dashboard/showcase"), "ShowcaseQueueView");
const ShowcaseEditor = named(() => import("@/components/dashboard/showcase"), "ShowcaseEditorView");
const ShowcaseOutput = named(() => import("@/components/dashboard/showcase"), "ShowcaseOutputView");
// Academy community (spec 055), behind the `community` module flag.
const Community = named(
  () => import("@/components/dashboard/community/community-view"),
  "CommunityView",
);
// One community space's page (ACA-881): a scope node the member can already see.
const CommunitySpace = named(() => import("@/components/dashboard/community/spaces"), "SpaceView");
const Documents = named(
  () => import("@/components/dashboard/care/documents-view"),
  "DocumentsView",
);
const Medical = named(() => import("@/components/dashboard/care/medical-view"), "MedicalView");

// Support access + the operator console (spec 046).
const SupportAccess = named(() => import("@/components/help/grants-list"), "SupportAccessView");
const Operator = named(() => import("@/components/operator/operator-view"), "OperatorView");
// Workforce (ACA-937, R1-113): the overview with hours to pay, tasks today, opening and closing,
// task templates; the duty rota planner, open shifts and shift templates (ACA-2485).
const workforcePages = () => import("@/components/dashboard/workforce");
const WorkforceOverview = named(workforcePages, "WorkforceOverviewView");
const WorkforceTasks = named(workforcePages, "WorkforceTasksView");
const WorkforceChecklists = named(workforcePages, "WorkforceChecklistsView");
const WorkforceTemplates = named(workforcePages, "WorkforceTemplatesView");
const WorkforceRota = named(workforcePages, "WorkforceRotaView");
const WorkforceOpenShifts = named(workforcePages, "WorkforceOpenShiftsView");
const WorkforceRotaTemplates = named(workforcePages, "WorkforceRotaTemplatesView");
// Marketing (spec 048 Phase 1): campaigns + wizard, audiences, templates, reports, settings.
const Campaigns = named(
  () => import("@/components/dashboard/marketing/campaigns-view"),
  "CampaignsView",
);
// R1-95: the Marketing overview, /marketing itself.
const MarketingOverview = named(
  () => import("@/components/dashboard/marketing/overview-view"),
  "MarketingOverviewView",
);
const campaignWizard = () => import("@/components/dashboard/marketing/campaign-wizard");
const NewCampaign = named(campaignWizard, "NewCampaignRoute");
const EditCampaign = named(campaignWizard, "EditCampaignRoute");
const CampaignDetail = named(
  () => import("@/components/dashboard/marketing/campaign-detail"),
  "CampaignDetailRoute",
);
const MarketingAutomations = named(
  () => import("@/components/dashboard/marketing/automations-view"),
  "AutomationsView",
);
const AutomationEditor = named(
  () => import("@/components/dashboard/marketing/automation-editor"),
  "AutomationEditorRoute",
);
const Audiences = named(
  () => import("@/components/dashboard/marketing/audiences-view"),
  "AudiencesView",
);
const AudienceBuilder = named(
  () => import("@/components/dashboard/marketing/audience-builder"),
  "AudienceBuilderRoute",
);
const ContactImport = named(
  () => import("@/components/dashboard/marketing/contact-import"),
  "ContactImportRoute",
);
const MarketingTemplates = named(
  () => import("@/components/dashboard/marketing/templates-view"),
  "TemplatesView",
);
const TemplateEditor = named(
  () => import("@/components/dashboard/marketing/template-editor"),
  "TemplateEditorRoute",
);
const MarketingReports = named(
  () => import("@/components/dashboard/marketing/reports-view"),
  "MarketingReportsView",
);
const MarketingReferrals = named(
  () => import("@/components/dashboard/marketing/referrals-view"),
  "MarketingReferralsView",
);
const ConsentLedger = named(
  () => import("@/components/dashboard/marketing/consent-ledger-view"),
  "ConsentLedgerView",
);
const ShortLinks = named(
  () => import("@/components/dashboard/marketing/short-links-view"),
  "ShortLinksView",
);
const NewShortLink = named(
  () => import("@/components/dashboard/marketing/short-links-view"),
  "NewShortLinkRoute",
);
// ACA-1521: Ads (Boosts | Channels) and the New boost drawer, each its own chunk.
const MarketingAds = named(
  () => import("@/components/dashboard/marketing/ads/ads-view"),
  "AdsView",
);
const NewBoost = named(
  () => import("@/components/dashboard/marketing/ads/boost-flow"),
  "NewBoostRoute",
);
// R1-100: in-app messages (formats, compose, results).
const inAppPage = () => import("@/components/dashboard/marketing/in-app-view");
const InAppMessages = named(inAppPage, "InAppMessagesView");
const InAppCompose = named(inAppPage, "InAppComposeRoute");
const EditInApp = named(inAppPage, "EditInAppRoute");
const InAppResults = named(inAppPage, "InAppResultsRoute");
const MarketingSettings = named(
  () => import("@/components/dashboard/marketing/settings-view"),
  "MarketingSettingsPage",
);

const RecordRedirect = named(() => import("@/routes/record-redirect"), "RecordRedirect");

const page = (title: ConsoleMessageKey, el: ReactNode, shape?: "list" | "kpi" | "form") => (
  <RoutePage shape={shape} title={title}>
    {el}
  </RoutePage>
);
/** A page outside the shell (auth, onboarding): loads behind a spinner, not a table skeleton. */
const fullPage = (title: ConsoleMessageKey | undefined, el: ReactNode) => (
  <RoutePage fullScreen title={title}>
    {el}
  </RoutePage>
);

/**
 * Old AI pages (/ai, /ai/:assistant) are gone — the assistant is a panel. Send the link back
 * to the console page it came from (same-origin referrer), else the dashboard, with the
 * assistant opened (`?assistant=` is read, then dropped, by the shell).
 */
function AiRedirect() {
  const { assistant } = useParams();
  let from = "/";
  try {
    const ref = document.referrer ? new URL(document.referrer) : null;
    if (ref && ref.origin === window.location.origin && !/^\/ai(\/|$)/.test(ref.pathname))
      from = ref.pathname;
  } catch {
    /* no referrer */
  }
  const kind =
    assistant && ["coach", "academy", "athlete", "parent"].includes(assistant) ? assistant : "open";
  return <Navigate replace to={`${from}?assistant=${kind}`} />;
}

/** A pre-§88 URL: replace it with its canonical one (`legacy-routes.ts`), keeping query + hash. */
function LegacyRedirect() {
  const { pathname, search, hash } = useLocation();
  return <Navigate replace to={(canonicalPath(pathname, search) ?? "/") + hash} />;
}

const legacyRedirectRoutes: RouteObject[] = LEGACY_ROUTE_PATHS.map((path) => ({
  path,
  element: <LegacyRedirect />,
}));

/*
 * Settings as a window over the page (R1-06, under `console.shell.v2`). The window is the route's
 * element; the page behind it is the last console page (or Home on a cold load), drawn here from the
 * console's own page routes at that address, so the window needs no copy of any page. Route drawers
 * are not drawn behind it (it would be a second modal), so a stored `/people/athletes/ath_1` shows
 * the list. With the flag off the old settings shell and the old pages are used as they were.
 */
const OVERLAY_PAGE = /^(settings|me|ai|r\/|\*)/;

function backdropPages(): RouteObject[] {
  const gate = routes[0]?.children?.find((r) => r.id === "console-pages");
  return (gate?.children ?? [])
    .filter((r) => r.path !== undefined || r.index)
    .filter((r) => !OVERLAY_PAGE.test(r.path ?? "") && !LEGACY_ROUTE_PATHS.includes(r.path ?? ""))
    .map((r) => ({ ...r, children: undefined }));
}

/** The longest address of the stored one that a page answers (a drawer's address gives its list). */
function backdropLocation(pages: RouteObject[], target: string) {
  const [path = "/", search = ""] = target.split("?");
  const segments = path.split("/").filter(Boolean);
  while (segments.length) {
    const candidate = `/${segments.join("/")}`;
    if (matchRoutes(pages, candidate))
      return { pathname: candidate, search: candidate === path && search ? `?${search}` : "" };
    segments.pop();
  }
  return { pathname: "/", search: "" };
}

function BackdropRoutes({ pages, location }: { pages: RouteObject[]; location: object }) {
  return useRoutes(pages, location);
}

/** A page behind the window that fails to draw leaves the scrim alone; the window still works. */
class BackdropBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(_error: Error, _info: ErrorInfo) {
    /* the window is the focus; nothing to report for the dimmed page */
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

function SettingsBackdrop() {
  const pages = useMemo(() => backdropPages(), []);
  const target = lastRoute();
  const location = useMemo(() => backdropLocation(pages, closeTarget(target)), [pages, target]);
  return (
    <BackdropBoundary>
      {/* A fresh route context: the settings route is not the parent of the page behind it. */}
      <UNSAFE_RouteContext.Provider value={{ outlet: null, matches: [], isDataRoute: false }}>
        <Suspense fallback={null}>
          <BackdropRoutes location={location} pages={pages} />
        </Suspense>
      </UNSAFE_RouteContext.Provider>
    </BackdropBoundary>
  );
}

/**
 * The settings window over the current page. While its code loads (a first open), the page behind is
 * drawn as it was, in the same frame, never a route skeleton (ui.md 5e Overlays, owner test 27 Nov
 * 2026); the window's code is also fetched at idle and on intent (`prefetchRoute("/settings")`).
 */
function SettingsWindowRoute() {
  return (
    <Suspense
      fallback={
        <SettingsBackdropFrame>
          <SettingsBackdrop />
        </SettingsBackdropFrame>
      }
    >
      <SettingsWindowLayout backdrop={<SettingsBackdrop />} />
    </Suspense>
  );
}

/** /settings/*: the window under the new shell, the old settings shell with the flag off. */
const SettingsFrame: Preloadable = Object.assign(
  function SettingsFrame() {
    const shellV2 = useFlag("console.shell.v2");
    return shellV2 ? (
      <SettingsWindowRoute />
    ) : (
      // The layout renders its own <Outlet /> (secondary sidebar + content column).
      <Suspense fallback={<PageSkeleton shape="form" />}>
        <SettingsLayout />
      </Suspense>
    );
  },
  // `prefetchRoute` walks elements for `.preload`: the window's chunk (the new shell's settings).
  { preload: settingsWindow },
);

/** /me, /me/security, /me/notifications: "Your settings" under the new shell, today's page otherwise. */
const ByShell: Preloadable = Object.assign(
  function ByShell({ old }: { old: ReactNode }) {
    const shellV2 = useFlag("console.shell.v2");
    return shellV2 ? <SettingsWindowRoute /> : old;
  },
  { preload: settingsWindow },
);

export const routes: RouteObject[] = [
  {
    element: <AppRoot />,
    errorElement: <RouteError />,
    children: [
      { path: "sign-in", element: fullPage("console.signup.signIn", <SignIn />) },
      // Self-serve sign-up (public, like sign-in): account → verify → academy → the console.
      { path: "sign-up", element: fullPage("console.signup.title", <SignUp />) },
      // Password reset (public): request a link, then set a new password from the emailed
      // link (`?token=`). Account-exists / new-sign-in emails link to /forgot-password.
      {
        path: "forgot-password",
        element: fullPage("console.routeTitle.forgotPassword", <ForgotPassword />),
      },
      {
        path: "reset-password",
        element: fullPage("console.routeTitle.resetPassword", <ResetPassword />),
      },
      // Spec 044 Requirement 9: where an expired session and a sign-out land (public).
      {
        path: "session-expired",
        element: fullPage("mobile.safety.stage.ended", <SessionExpired />),
      },
      // A sign-out lands on sign-in itself (no signed-out step, ui.md 5g.8); old links and the
      // station's exit still use this address.
      { path: "signed-out", element: <Navigate replace to="/sign-in" /> },
      // A staff invite link (public landing; accepting needs the session).
      { path: "invite/accept", element: fullPage("auth.invite.docTitle", <InviteAccept />) },
      // The emailed invite link (ACA-2144). Boot takes the code out of the address bar first;
      // this only catches one followed inside the app.
      { path: "i/:code", element: fullPage("auth.invite.docTitle", <InviteLink />) },
      // "Open in console" from the mobile app (public; the one-time token signs in, row 4.39).
      { path: "handoff", element: fullPage("auth.handoff.docTitle", <Handoff />) },
      // An academy's custom domain signing in by PKCE redirect (public; needs the session).
      { path: "custom-host", element: fullPage("auth.customHost.docTitle", <CustomHost />) },
      // A custom domain's return from the hand-off (board AuthRealmStates C; worker/custom-host.ts).
      { path: "auth/return", element: fullPage("auth.realm.return.docTitle", <AuthReturn />) },
      // A realm's single sign-on comes back here with a one-time code in the fragment (public;
      // ADR 0056, identity sso.ts `completePage`).
      { path: "sso/complete", element: fullPage("auth.realm.sso.docTitle", <SsoComplete />) },
      // After the platform's own sign-in: "Choose where to go" for a person with places of more
      // than one kind (board AuthRealmStates E); everyone else goes straight on to the console.
      { path: "realms", element: fullPage("auth.realm.choose.docTitle", <ChooseRealm />) },
      // The person's own account on the sign-in host, outside any academy (ACA-2852): linked sign-ins
      // and account deletion. Signed out goes to sign-in and back; the server decides every change.
      { path: "account", element: fullPage("auth.account.docTitle", <AccountPage />) },
      // The desktop app signing in through this browser (public; Continue needs the session).
      {
        path: "desktop/authorize",
        element: fullPage("auth.desktop.docTitle", <DesktopAuthorize />),
      },
      // An outside assistant asking to connect with OAuth (public; Allow needs the session, ACA-2714).
      {
        path: "oauth/authorize",
        element: fullPage("auth.oauth.docTitle", <OAuthAuthorize />),
      },
      // An email approval link: the change the assistant proposed and its one button (ACA-2724).
      {
        path: "ai/approve",
        element: fullPage("auth.aiApprove.docTitle", <AiApprove />),
      },
      // A morning brief's opt-out link: what the brief is and its one button (ACA-2736).
      {
        path: "ai/brief/stop",
        element: fullPage("auth.aiBriefStop.docTitle", <AiBriefStop />),
      },
      // A chat linking to the Academorix Assistant, or stepping up (public; the token is in the
      // fragment; confirming needs the session, ACA-2718).
      { path: "link/chat", element: fullPage("auth.chatLink.docTitle", <LinkChat />) },
      // "This wasn't me" from an email-unlock notice (public like sign-in; ending needs the
      // session and a fresh second factor, ACA-2901 f4). Outside the gate, so its confirmation
      // stays once every session has ended.
      {
        path: "security/wasnt-me",
        element: fullPage("auth.wasntMe.docTitle", <WasntMe />),
      },
      // "This wasn't me" from the previous address of an address change: public, no session; the
      // mailbox is the proof and the token is in the fragment (ACA-2977).
      {
        path: "email/undo",
        element: fullPage("auth.emailUndo.docTitle", <EmailUndo />),
      },
      // An Oversight invitation (ACA-2998 F22): the emailed link and the Oversight Worker's hand-off.
      // Public like sign-in, the token in the fragment; accepting needs the invited account's session.
      {
        path: "authority-invite",
        element: fullPage("auth.authorityInvite.docTitle", <AuthorityInvite />),
      },
      {
        path: "authority-invitation",
        element: fullPage("auth.authorityInvite.docTitle", <AuthorityInvite />),
      },
      // A plugin or app asking to connect a shop (public like sign-in; Allow needs the session).
      {
        path: "connect/:platform",
        element: fullPage(undefined, <ConnectApproval />),
      },
      // Onboarding (spec 045): signed in, full screen (outside the shell), resumable.
      {
        element: <OnboardingGate />,
        children: [
          { path: "onboarding/personal", element: fullPage(undefined, <PersonalJourney />) },
          { path: "onboarding/academy", element: fullPage(undefined, <AcademyJourney />) },
        ],
      },
      // The front-desk check-in station (backlog 3D.7): signed in, gated like the console, no shell.
      {
        element: <KioskGate />,
        children: [
          { path: "front-desk/kiosk", element: fullPage("console.kiosk.title", <Kiosk />) },
        ],
      },
      // Venue is its own app on `/venue/*` (ADR 0079, ui.md 5k). These routes only hand the address over with a
      // full-document load (the product is another build): `/venue` and everything under it, and the two addresses the
      // console used to serve (the developer bench and one venue's editor). Public like sign-in: Venue signs the
      // person in itself (`/sign-in?next=/venue/…`) and the server answers every call.
      { path: "venue/*", element: fullPage(undefined, <ProductStub />) },
      { path: "academy/facilities/venue-bench", element: fullPage(undefined, <ProductStub />) },
      {
        path: "academy/facilities/venues/:venueId/edit",
        element: fullPage(undefined, <ProductStub />),
      },
      {
        id: "console-pages",
        element: <ConsoleGate />,
        children: [
          { index: true, element: page("nav.item.overview", <Overview />, "kpi") },
          {
            path: "academy/organizations",
            element: page("settings.item.structure", <Structure />),
            children: [{ path: "branches/new", element: <BranchCreate /> }],
          },
          {
            path: "academy/organizations/branches/:id",
            element: page("settings.item.structure", <BranchPage />),
            children: [{ path: "edit", element: <BranchEdit /> }],
          },
          {
            path: "academy/seasons",
            element: page("nav.item.seasons", <Seasons />),
            children: [{ path: "new", element: <SeasonCreate /> }],
          },
          {
            path: "academy/seasons/:id",
            element: page("console.athletes.rosters.season", <SeasonDetail />),
            children: [
              { path: "windows/new", element: <WindowForm /> },
              { path: "windows/:windowId", element: <WindowForm /> },
              { path: "age-rules/new", element: <AgeRuleForm /> },
              { path: "age-rules/:ruleId", element: <AgeRuleForm /> },
            ],
          },
          {
            path: "settings",
            element: <SettingsFrame />,
            children: [
              // "Your settings" pages (R1-06) are drawn by the window itself; with the flag off the
              // old account view is the nearest page.
              { path: "you/:page?", element: <Navigate replace to="/me" /> },
              {
                path: "organization",
                element: <OrganizationSettings />,
                children: [
                  { path: "academies/new", element: <AcademyCreate /> },
                  // Entities moved to Invoicing & tax (spec 056); old links still land.
                  { path: "entities/*", element: <Navigate replace to="/settings/invoicing" /> },
                ],
              },
              // R1-107: the organization's billing and its map (registry hrefs under Organization).
              { path: "organization/billing", element: <OrganizationBilling /> },
              { path: "organization/map", element: <OrganizationMap /> },
              {
                path: "general",
                element: <GeneralSettings />,
                children: [{ path: "numbering", element: <NumberingDrawer /> }],
              },
              {
                path: "users",
                element: <UsersSettings />,
                children: [{ path: "invite", element: <StaffInvite returnTo="/settings/users" /> }],
              },
              { path: "plan", element: <PlanSettings /> },
              {
                path: "requirements",
                element: <RequirementsSettings />,
                // ACA-2444: send the document Academorix asked for (a route drawer).
                children: [{ path: "documents/:id", element: <RequirementDocument /> }],
              },
              { path: "billing", element: <Navigate replace to="/settings/plan" /> },
              { path: "pay", element: <PaySettings /> },
              { path: "ai", element: <AiSettings /> },
              { path: "modules", element: <ModulesSettings /> },
              { path: "modules/:module", element: <ModulesSettings /> },
              { path: "branding", element: <BrandingSettings /> },
              // One Branding area (backlog E14): console and app, email, website.
              { path: "branding/email", element: <EmailBranding /> },
              { path: "structure", element: <StructureSettings /> },
              { path: "forms", element: <FormsSettings /> },
              { path: "forms/:key", element: <FormEditor /> },
              {
                path: "sports",
                element: <SportsSettings />,
                children: [
                  { path: "fields/new", element: <CustomField /> },
                  { path: "fields/:fieldId", element: <CustomField /> },
                  { path: ":sportKey", element: <SportTerms /> },
                ],
              },
              { path: "notifications", element: <NotificationSettings /> },
              { path: "calendar", element: <CalendarSync /> },
              { path: "integrations", element: <Connectors /> },
              { path: "integrations/footbar/settings", element: <FootbarSettings /> },
              { path: "integrations/webhooks/settings", element: <WebhooksSettings /> },
              { path: "integrations/sms/settings", element: <SmsProviderSettings /> },
              { path: "integrations/:connectorId", element: <ConnectorDetail /> },
              {
                path: "invoicing",
                element: <InvoicingSettings />,
                children: [
                  { path: "entities/new", element: <EntityCreate /> },
                  { path: "entities/:entityId", element: <EntityEdit /> },
                ],
              },
              { path: "audit", element: <AuditSettings /> },
              { path: "workflows", element: <WorkflowRunsSettings /> },
              // Settings framework pages (spec 049): rendered from the generated Form Metadata.
              { path: "sales-billing", element: <SalesBilling /> },
              { path: "policies", element: <PoliciesSettings /> },
              { path: "security", element: <FrameworkSettings page="security" /> },
              { path: "appearance", element: <FrameworkSettings page="appearance" /> },
              { path: "referrals", element: <FrameworkSettings page="referrals" /> },
              { path: "member-defaults", element: <MemberDefaults /> },
              // G5 (ACA-1249): the layout overview; Arrange opens as a route drawer over it.
              {
                path: "layout",
                element: <LayoutOverviewSettings />,
                children: [
                  { path: "arrange", element: <LayoutArrange /> },
                  { path: "arrange/:role", element: <LayoutArrange /> },
                ],
              },
              {
                path: ":page",
                element: (
                  <PaymentsTabGate>
                    <SpecSettings />
                  </PaymentsTabGate>
                ),
                children: [{ path: ":row", element: <SpecRow /> }],
              },
            ],
          },
          { path: "setup/go-live", element: page("console.setup.page.title", <GoLive />, "form") },
          {
            path: "people/athletes",
            element: page("nav.item.athletes", <Athletes />),
            children: [
              { path: "new", element: <RegisterAthlete /> },
              { path: "quick-add", element: <QuickAddAthlete /> },
              { path: "import", element: <ImportAthletes /> },
              {
                path: ":id",
                element: <AthleteProfile />,
                children: [{ path: "transfer", element: <AthleteTransfer /> }],
              },
            ],
          },
          {
            path: "people/guardians",
            element: page("nav.item.families", <Families />),
            children: [
              { path: "link", element: <LinkGuardian /> },
              { path: "import", element: <GuardianImport /> },
              { path: ":householdId", element: <Household /> },
            ],
          },
          // Training is the schedule's list view, on its own URL.
          {
            path: "schedule/training",
            element: page("nav.item.training", <Schedule view="list" />),
          },
          // Notification deep links (`DEEP_LINKS` in @academorix/domain) → the day, drawer open.
          {
            path: "schedule/events/:eventId",
            element: page("console.route.openRecord", <EventLink />),
          },
          {
            path: "schedule/matches",
            element: page("nav.item.matches", <Matches />),
            children: [{ path: "new", element: <NewSession /> }],
          },
          {
            path: "people/staff",
            element: page("nav.item.staff", <Staff />),
            children: [
              { path: "invite", element: <StaffInvite /> },
              { path: "import", element: <StaffImport /> },
              {
                path: ":id",
                element: <StaffProfile />,
                children: [
                  { path: "edit", element: <StaffEdit /> },
                  { path: "assign", element: <StaffAssign /> },
                  { path: "transfer", element: <StaffTransfer /> },
                  { path: "certifications/new", element: <StaffCredential /> },
                  { path: ":section/:entryId", element: <StaffFileEntry /> },
                ],
              },
            ],
          },
          {
            path: "development/overview",
            element: page("nav.item.development-overview", <DevelopmentOverview />, "kpi"),
          },
          {
            path: "development/team-load",
            element: page("console.development.footbar.teamLoad.title", <TeamLoad />),
          },
          {
            path: "development/suggestions",
            element: page("nav.item.footbar-suggestions", <FootbarSuggestions />),
          },
          {
            path: "development/performance",
            element: page("nav.item.performance", <Performance />),
            children: [
              { path: "record", element: <RecordResults /> },
              { path: "sessions/:sessionId", element: <TestSessionDrawer /> },
              { path: "athletes/:athleteId", element: <AthletePerformance /> },
            ],
          },
          {
            path: "development/skills",
            element: page("console.skills.title", <SkillsChallenges />),
          },
          {
            path: "development/skills/:challengeId",
            element: page("console.skills.title", <SkillChallenge />),
          },
          {
            path: "development/pathways",
            element: page("nav.item.pathways", <Pathways />),
            children: [
              { path: ":pathwayId/promote/:athleteId", element: <Promote /> },
              { path: "prospects/new", element: <ProspectCreate /> },
              { path: "prospects/:prospectId/invite", element: <TrialInvite /> },
              { path: "notes/new", element: <ScoutingNote /> },
              { path: "subjects/:kind/:id", element: <ScoutingSubject /> },
            ],
          },
          {
            path: "development/awards",
            element: page("nav.item.awards", <Awards />),
            children: [
              { path: "issue", element: <IssueAward /> },
              { path: "templates/new", element: <AwardTemplateCreate /> },
              { path: ":awardId", element: <AwardDetail /> },
            ],
          },
          { path: "development/goals", element: page("mobile.tab.goals", <Goals />) },
          {
            path: "development/gradings",
            element: page("nav.item.gradings", <Gradings />),
            children: [
              { path: "new", element: <GradingCreate /> },
              { path: ":gradingId", element: <GradingDetail /> },
            ],
          },
          {
            path: "development/progress",
            element: page("nav.item.progress", <Progress />),
            children: [{ path: ":athleteId", element: <AthleteProgress /> }],
          },
          {
            path: "development/assessments",
            element: page("nav.item.assessments", <Assessments />),
            children: [
              { path: ":athleteId", element: <AthleteAssessments /> },
              { path: ":athleteId/:assessmentId", element: <AssessmentDetail /> },
            ],
          },
          { path: "development/notes", element: page("nav.item.coach-notes", <CoachNotes />) },
          {
            path: "competition/competitions",
            element: page("nav.item.competitions", <Competitions />),
            children: [
              { path: "new", element: <CompetitionCreate /> },
              { path: ":competitionId", element: <CompetitionDetail /> },
            ],
          },
          {
            path: "competition/fixtures",
            element: page("nav.item.fixtures", <Fixtures />),
            children: [{ path: ":fixtureId", element: <FixtureDetail /> }],
          },
          { path: "competition/standings", element: page("nav.item.standings", <Standings />) },
          {
            path: "competition/video/highlights",
            element: page("console.video.highlights.title", <HighlightQueue />),
          },
          {
            path: "competition/video/:fixtureId",
            element: page("console.video.title", <MatchVideoReview />),
          },
          {
            path: "competition/history",
            element: page("nav.item.competition-history", <CompetitionHistory />),
          },
          // Match Day (plan ai-full-scope §16): the match centre and the report approval queue.
          {
            path: "competition/match-live",
            element: page("console.match.live.title", <MatchLive />),
          },
          {
            path: "competition/match-reports",
            element: page("console.match.reports.title", <MatchReports />),
          },
          {
            path: "community/story-drafts",
            element: page("console.stories.title", <StoryDrafts />),
          },
          {
            path: "competition/ladders",
            element: page("nav.item.ladders", <Ladders />),
            children: [
              { path: "new", element: <LadderCreate /> },
              { path: ":ladderId", element: <LadderDetail /> },
            ],
          },
          {
            path: "people/staff-transfers",
            element: page("nav.item.staff-transfers", <StaffTransfers />),
          },
          {
            path: "people/coaches",
            element: page("nav.item.coaches", <Staff coaches />),
            children: [
              { path: "invite", element: <StaffInvite coaches /> },
              { path: "import", element: <StaffImport /> },
              {
                path: ":id",
                element: <StaffProfile coaches />,
                children: [
                  { path: "edit", element: <StaffEdit coaches /> },
                  { path: "assign", element: <StaffAssign coaches /> },
                  { path: "transfer", element: <StaffTransfer coaches /> },
                  { path: "certifications/new", element: <StaffCredential /> },
                  { path: ":section/:entryId", element: <StaffFileEntry /> },
                ],
              },
            ],
          },
          { path: "academy/facilities", element: page("nav.item.facilities", <Facilities />) },
          {
            path: "academy/facilities/hire",
            element: page("console.facilities.hire.title", <HireSettings />),
          },
          // Venue cameras and the venue recorder (ACA-2832): behind venue.cameras.available + venue.cameras. They are
          // Vision's (the product boundary, aca-2653-shared-parts.md section 6), so they live under `/vision`; the
          // old `/venue/cameras` falls under Venue's prefix, where Venue sends it here.
          {
            path: "vision/cameras",
            element: page("nav.item.venue-cameras", <VenueCameras />, "list"),
          },
          {
            path: "vision",
            element: page("console.visionHome.title", <VisionHome />, "list"),
          },
          {
            path: "schedule/facility-bookings",
            element: page("nav.item.bookings", <FacilityBookings />),
          },
          {
            path: "schedule/facility-hires",
            element: page("nav.item.facility-hires", <HireSeries />),
            children: [
              { path: "new", element: <HireSeriesCreate /> },
              { path: ":seriesId", element: <HireSeriesDetail /> },
            ],
          },
          { path: "people/global-id", element: page("nav.item.global-ids", <GlobalIdLinks />) },
          {
            path: "teams",
            element: page("scope.team.other", <Teams />),
            children: [
              { path: "new", element: <TeamCreate /> },
              { path: "import", element: <TeamImport /> },
              { path: ":teamId/edit", element: <TeamEdit /> },
            ],
          },
          {
            path: "teams/website",
            element: page("scope.team.other", <TeamsWebsite />),
          },
          {
            path: "teams/rosters",
            element: page("nav.item.rosters", <Rosters />),
            children: [{ path: "add", element: <RosterAdd /> }],
          },
          {
            path: "teams/trials",
            element: page("nav.item.trials", <Trials />),
            children: [
              { path: "invite", element: <TrialInviteFlow /> },
              { path: "sessions/new", element: <TrialSlotCreate /> },
              // Trial-day video (video.trialDay): the session's footage, reviewers only.
              { path: "sessions/:slotId/video", element: <TrialVideo /> },
              { path: ":candidateId", element: <TrialCandidate /> },
            ],
          },
          {
            path: "schedule/private-sessions",
            element: page("nav.item.private-sessions", <PrivateSessions />),
            children: [
              { path: "new", element: <PrivateBookingCreate /> },
              { path: "coaches/:staffId", element: <PrivateCoach /> },
              { path: ":bookingId", element: <PrivateBooking /> },
            ],
          },
          { path: "attendance/registers", element: page("nav.item.registers", <Registers />) },
          { path: "attendance/check-in", element: page("nav.item.check-in", <CheckIn />) },
          {
            path: "finance/memberships/plans",
            element: page("nav.item.plans", <MembershipsSettings />),
          },
          {
            path: "finance/memberships/fee-plans",
            element: page("nav.item.plans", <FeePlans />),
            children: [
              { path: "new", element: <FeePlanCreate /> },
              { path: ":id", element: <FeePlanEdit /> },
            ],
          },
          {
            path: "finance/pricing",
            element: page("nav.item.pricing", <PricingSettings />, "form"),
          },
          {
            path: "finance/booking-policies",
            element: page("nav.item.booking-policies", <BookingPolicies />, "form"),
          },
          {
            path: "finance/entitlements",
            element: page("nav.item.entitlements", <Entitlements />),
          },
          { path: "finance/exceptions", element: page("nav.item.exceptions", <Exceptions />) },
          {
            path: "health/pickup",
            element: page("nav.item.safety-settings", <SafeguardingSettings />),
          },
          {
            path: "finance/memberships",
            element: page("nav.item.memberships", <Memberships />),
            children: [{ path: ":membershipId", element: <MembershipDetail /> }],
          },
          {
            path: "academy/regions",
            element: page("scope.region.other", <Regions />),
            children: [
              { path: "new", element: <RegionCreate /> },
              { path: ":regionId", element: <RegionDetail /> },
              { path: ":regionId/edit", element: <RegionEdit /> },
            ],
          },
          {
            path: "schedule/calendar",
            element: page("nav.group.schedule", <Schedule />),
            children: [
              { path: "new", element: <NewSession /> },
              { path: "import-sessions", element: <ImportSessionHistory /> },
              { path: "import-attendance", element: <ImportAttendanceHistory /> },
              { path: "import-matches", element: <ImportPastMatches /> },
            ],
          },
          {
            path: "finance/invoices",
            element: page("nav.item.invoices", <Finance />),
            children: [
              { path: "new", element: <InvoiceCreate /> },
              { path: "import", element: <ImportOpeningBalances /> },
            ],
          },
          // Schools that pay (ACA-783): accounts, the record drawer and its forms, split charges.
          {
            path: "finance/schools",
            element: page("nav.item.schools", <Schools />),
            children: [
              { path: "new", element: <SchoolCreate /> },
              { path: "split", element: <SchoolSplit /> },
              {
                path: ":accountId",
                element: <SchoolRecord />,
                children: [
                  { path: "edit", element: <SchoolEdit /> },
                  { path: "athletes/add", element: <SchoolAthleteAdd /> },
                  { path: "purchase-orders/new", element: <SchoolPurchaseOrderNew /> },
                  { path: "purchase-orders/:poId", element: <SchoolPurchaseOrderEdit /> },
                  { path: "invoices/new", element: <SchoolInvoiceNew /> },
                ],
              },
            ],
          },
          {
            path: "finance/payments",
            element: page("nav.item.payments", <Payments />),
          },
          {
            path: "finance/payouts",
            element: page("console.money.r117.title", <BalancePayouts />),
            children: [{ path: ":id", element: <PayoutDetail /> }],
          },
          {
            path: "finance/expenses",
            element: page("nav.item.expenses", <Expenses />),
            children: [
              { path: "new", element: <ExpenseCreate /> },
              { path: "recurring/new", element: <RecurringCreate /> },
              { path: "vendors/new", element: <VendorCreate /> },
              { path: "categories/new", element: <CategoryCreate /> },
              { path: ":id", element: <ExpenseDetail /> },
            ],
          },
          {
            path: "finance/payroll",
            element: page("nav.item.payroll", <Payroll />),
            children: [
              { path: "new", element: <PrepareRun /> },
              { path: "runs/:id", element: <PayRunDetail /> },
              { path: "profiles/new", element: <PayProfileCreate /> },
              { path: "profiles/:id", element: <PayProfileEdit /> },
            ],
          },
          {
            path: "finance/overview",
            element: page("console.finance.overview.title", <FinanceOverview />),
            children: [{ path: "budgets/new", element: <FinanceBudget /> }],
          },
          {
            path: "attendance/analytics",
            element: page("setting.modules.attendanceAnalytics", <AttendanceAnalytics />),
            children: [{ path: "athletes/:id", element: <AthleteAttendance /> }],
          },
          {
            path: "reports",
            element: page("nav.group.reports-group", <ReportsHome />),
            children: [
              { path: "schedules/new", element: <ReportSchedule /> },
              { path: "schedules/:id", element: <ReportSchedule /> },
            ],
          },
          {
            path: "reports/onboarding",
            element: page("console.onb.analytics.title", <OnboardingAnalytics />),
          },
          {
            path: "reports/term-review",
            element: page("console.ops.reports.def.term_review.title", <TermReview />),
          },
          {
            path: "reports/finance",
            element: page("console.reports.finance.title", <FinanceReports />),
          },
          { path: "reports/:key", element: page("mobile.messages.report", <ReportView />) },
          {
            path: "commerce/orders",
            element: page("nav.item.orders", <Orders />),
            children: [
              { path: "new", element: <OrderCreate /> },
              { path: ":id", element: <OrderDetail /> },
            ],
          },
          {
            path: "commerce/orders/shop",
            element: page("nav.item.shop", <Shop />),
            children: [{ path: ":id", element: <ShopProduct /> }],
          },
          {
            path: "commerce/refunds",
            element: page("nav.item.commerce-refunds", <Refunds />),
            children: [{ path: "new", element: <RefundCreate /> }],
          },
          { path: "commerce/returns", element: page("nav.item.returns", <Returns />) },
          {
            path: "commerce/disputes",
            element: page("nav.item.disputes", <Disputes />),
            children: [{ path: ":id", element: <DisputeDetail /> }],
          },
          {
            path: "commerce/cases",
            element: page("nav.item.cases", <Cases />),
            children: [
              { path: "new", element: <CaseCreate /> },
              { path: ":id", element: <CaseDetail /> },
            ],
          },
          {
            path: "commerce/wallets",
            element: page("nav.item.wallets", <Wallets />),
            children: [{ path: "adjust", element: <WalletAdjust /> }],
          },
          {
            path: "commerce/discounts",
            element: page("nav.item.discounts", <Discounts />),
            children: [
              { path: "new", element: <DiscountCreate /> },
              { path: ":id", element: <DiscountEdit /> },
            ],
          },
          {
            path: "commerce/payment-plans",
            element: page("nav.item.payment-plans", <PaymentPlans />),
            children: [{ path: "new", element: <PaymentPlanCreate /> }],
          },
          {
            path: "enrollment/leads",
            element: page("console.enrollment.list.leads", <Leads />),
            children: [
              { path: "new", element: <LeadCreate /> },
              { path: ":id", element: <LeadDetail /> },
            ],
          },
          {
            path: "enrollment/registrations",
            element: page("nav.item.registrations", <Registrations />),
            children: [{ path: ":id", element: <RegistrationDetail /> }],
          },
          { path: "enrollment/waitlist", element: page("nav.item.waitlist", <Waitlist />) },
          { path: "enrollment/offers", element: page("nav.item.offers", <Offers />) },
          {
            path: "communication/announcements",
            element: page("nav.item.announcements", <Announcements />),
            children: [{ path: "new", element: <SendAnnouncement /> }],
          },
          {
            path: "communication/notifications/templates",
            element: page("nav.item.notification-templates", <NotificationTemplates />),
          },
          {
            path: "communication/notifications/log",
            element: page("nav.item.delivery-log", <DeliveryLog />),
          },
          {
            path: "workforce",
            element: page("nav.item.workforce-overview", <WorkforceOverview />),
          },
          {
            path: "workforce/rota",
            element: page("nav.item.workforce-rota", <WorkforceRota />),
          },
          {
            path: "workforce/open-shifts",
            element: page("nav.item.workforce-open-shifts", <WorkforceOpenShifts />),
          },
          {
            path: "workforce/shift-templates",
            element: page("nav.item.workforce-shift-templates", <WorkforceRotaTemplates />),
          },
          {
            path: "workforce/tasks",
            element: page("nav.item.workforce-tasks", <WorkforceTasks />),
          },
          {
            path: "workforce/checklists",
            element: page("nav.item.workforce-checklists", <WorkforceChecklists />),
          },
          {
            path: "workforce/templates",
            element: page("nav.item.workforce-templates", <WorkforceTemplates />),
          },
          {
            path: "marketing",
            element: page("nav.item.marketing-overview", <MarketingOverview />),
          },
          {
            path: "marketing/campaigns",
            element: page("nav.item.marketing-campaigns", <Campaigns />),
          },
          {
            path: "marketing/campaigns/new",
            element: page("nav.create.marketing-campaigns", <NewCampaign />),
          },
          {
            path: "marketing/campaigns/:campaignId",
            element: page("marketing.campaign.name", <CampaignDetail />),
          },
          {
            path: "marketing/campaigns/:campaignId/edit",
            element: page("marketing.wizard.editTitle", <EditCampaign />),
          },
          {
            path: "marketing/automations",
            element: page("nav.item.marketing-automations", <MarketingAutomations />),
            children: [
              { path: "new", element: <AutomationEditor /> },
              { path: ":automationId", element: <AutomationEditor /> },
            ],
          },
          {
            path: "marketing/audiences",
            element: page("nav.item.marketing-audiences", <Audiences />),
            children: [
              { path: "new", element: <AudienceBuilder /> },
              { path: "import", element: <ContactImport /> },
              { path: ":audienceId", element: <AudienceBuilder /> },
            ],
          },
          {
            path: "marketing/templates",
            element: page("console.routeTitle.marketingTemplates", <MarketingTemplates />),
            children: [
              { path: "new", element: <TemplateEditor /> },
              { path: ":templateId", element: <TemplateEditor /> },
            ],
          },
          {
            path: "marketing/reports",
            element: page("marketing.report.pageTitle", <MarketingReports />),
          },
          {
            path: "marketing/referrals",
            element: page("marketing.referrals.pageTitle", <MarketingReferrals />),
          },
          {
            path: "marketing/consent",
            element: page("marketing.consent.pageTitle", <ConsentLedger />),
          },
          {
            path: "marketing/short-links",
            element: page("marketing.shortLinks.pageTitle", <ShortLinks />),
            children: [{ path: "new", element: <NewShortLink /> }],
          },
          {
            path: "marketing/ads",
            element: page("marketing.ads.pageTitle", <MarketingAds />),
            children: [{ path: "new", element: <NewBoost /> }],
          },
          {
            path: "marketing/in-app",
            element: page("nav.item.marketing-in-app", <InAppMessages />),
          },
          {
            path: "marketing/in-app/new",
            element: page("marketing.inApp.compose.newTitle", <InAppCompose />, "form"),
          },
          {
            path: "marketing/in-app/:campaignId",
            element: page("marketing.inApp.results.title", <InAppResults />),
          },
          {
            path: "marketing/in-app/:campaignId/edit",
            element: page("marketing.inApp.compose.editTitle", <EditInApp />, "form"),
          },
          {
            path: "marketing/settings",
            element: page("marketing.settings.pageTitle", <MarketingSettings />),
          },
          {
            path: "marketing/showcase",
            element: page("nav.item.showcase", <ShowcaseHome />, "list"),
          },
          {
            path: "marketing/showcase/renders",
            element: page("nav.item.showcase-renders", <ShowcaseQueue />, "list"),
          },
          {
            path: "marketing/showcase/:pieceId",
            element: page("nav.item.showcase", <ShowcaseEditor />, "form"),
          },
          {
            path: "marketing/showcase/:pieceId/output",
            element: page("nav.item.showcase", <ShowcaseOutput />),
          },
          { path: "communication/messages", element: page("nav.item.messages", <Messages />) },
          { path: "communication/community", element: page("nav.item.community", <Community />) },
          {
            path: "communication/community/spaces/:scopePath",
            element: page("nav.item.community", <CommunitySpace />),
          },
          {
            path: "communication/media",
            element: page("nav.item.media-library", <MediaLibrary />),
          },
          { path: "people/documents", element: page("nav.item.documents", <Documents />) },
          { path: "health/medical", element: page("nav.item.medical", <Medical />) },
          {
            path: "health/safeguarding",
            element: page("settings.item.safeguarding", <Safeguarding />),
            children: [{ path: ":caseId", element: <SafeguardingCase /> }],
          },
          {
            path: "health/incidents",
            element: page("nav.item.injuries", <Incidents />),
            children: [
              {
                path: ":incidentId",
                element: <IncidentDetail />,
                children: [{ path: "clearance", element: <RtpClearance /> }],
              },
            ],
          },
          {
            path: "health/credentials",
            element: page("nav.item.background-checks", <Credentials />),
            children: [{ path: "new", element: <CredentialCreate /> }],
          },
          { path: "health/consents", element: page("nav.item.consents", <ConsentReport />) },
          { path: "health/access-log", element: page("nav.item.access-log", <AccessLog />) },
          {
            path: "health/emergency",
            element: page("nav.item.emergency", <Emergency />),
            children: [
              { path: "new", element: <EmergencyCreate /> },
              { path: ":broadcastId", element: <EmergencyRollCall /> },
            ],
          },
          // The one AI page: approving a change an outside assistant asked for (ACA-2723); the
          // "waiting for your approval" push opens it with `?id=`.
          {
            path: "ai/approvals",
            element: page("assistant.outsideApprovals.title", <OutsideApprovals />),
          },
          // Otherwise AI has no pages: old links open the assistant panel instead.
          { path: "ai/:assistant?", element: <AiRedirect /> },
          // Display ids and QR tokens (spec 056 §16): /r/ATH-000123 → the record.
          { path: "r/:ref", element: page("console.route.openRecord", <RecordRedirect />) },
          {
            path: "me",
            element: <ByShell old={page("console.shell.myProfile", <MyProfile />)} />,
          },
          {
            path: "me/security",
            element: <ByShell old={page("auth.security.title", <MySecurity />)} />,
          },
          { path: "apps", element: page("console.appsPage.title", <AppsPage />) },
          {
            path: "apps/streaming",
            element: page("console.apps.streaming.title", <StreamingAppPage />),
          },
          // The store hands off with the app's id only; the server decides the rest (ACA-2606).
          ...(APPS_STORE_OPEN
            ? [
                {
                  path: "apps/:appId",
                  element: page("console.apps.install.pageTitle", <AppInstallPage />),
                },
              ]
            : []),
          { path: "search", element: page("console.search.title", <SearchResults />) },
          {
            path: "me/safeguarding-lead",
            element: page("console.setup.requirements.lead.offer.title", <SafeguardingLeadOffer />),
          },
          {
            path: "me/notifications",
            element: <ByShell old={page("console.me.notifications.title", <MyNotifications />)} />,
          },
          // The "support entered your account" notification links here (spec 046, 2.2).
          {
            path: "help/support-access",
            element: page("support.help.manageAccess", <SupportAccess />),
          },
          // Gated by the server's Operator Flag inside the page (spec 046, 3.1).
          { path: "operator", element: page("support.operator.title", <Operator />) },
          // Coach Studio (StudioMap2): the hub pages, and the editors as a focus modal over the
          // hub (child routes, so Back and Close return to Coach Studio).
          {
            path: "studio",
            element: (
              <RoutePage>
                <StudioHome />
              </RoutePage>
            ),
            children: [
              {
                path: "boards/:id",
                element: (
                  <StudioEditorFrame kind="boards">
                    <StudioBoard />
                  </StudioEditorFrame>
                ),
              },
              {
                path: "plans/:id",
                element: (
                  <StudioEditorFrame kind="plans">
                    <StudioPlan />
                  </StudioEditorFrame>
                ),
              },
              {
                path: "lineups/:id",
                element: (
                  <StudioEditorFrame kind="lineups">
                    <StudioLineup />
                  </StudioEditorFrame>
                ),
              },
            ],
          },
          {
            path: "studio/drills",
            element: (
              <RoutePage>
                <StudioDrills />
              </RoutePage>
            ),
          },
          {
            path: "studio/curricula",
            element: (
              <RoutePage>
                <Curricula />
              </RoutePage>
            ),
          },
          {
            path: "studio/season",
            element: (
              <RoutePage>
                <StudioSeason />
              </RoutePage>
            ),
          },
          {
            path: "studio/season/:team",
            element: (
              <RoutePage>
                <StudioSeason />
              </RoutePage>
            ),
          },
          {
            path: "studio/formations",
            element: (
              <RoutePage>
                <StudioFormations />
              </RoutePage>
            ),
          },
          {
            path: "studio/event-map",
            element: (
              <RoutePage>
                <StudioEventMap />
              </RoutePage>
            ),
          },
          {
            path: "website",
            element: (
              <RoutePage>
                <WebsiteEditor />
              </RoutePage>
            ),
          },
          {
            path: "website/hub",
            element: (
              <RoutePage>
                <WebsiteOrgHub />
              </RoutePage>
            ),
          },
          {
            path: "website/visibility",
            element: (
              <RoutePage>
                <WebsiteVisibility />
              </RoutePage>
            ),
          },
          {
            path: "website/widgets",
            element: (
              <RoutePage>
                <WebsiteWidgets />
              </RoutePage>
            ),
            children: [
              { path: "new", element: <WebsiteWidgetSetup /> },
              // A saved widget, changed in the same set-up (the Widgets tab's Edit).
              { path: ":widgetId", element: <WebsiteWidgetSetup /> },
            ],
          },
          { path: "front-desk", element: page("nav.item.reception", <Reception />) },
          {
            path: "front-desk/visitors",
            element: page("nav.item.visitors", <Visitors />),
            children: [
              { path: "new", element: <VisitorCreate /> },
              { path: "day-pass", element: <DayPassSale /> },
            ],
          },
          { path: "front-desk/approvals", element: page("nav.item.approvals", <Approvals />) },
          ...legacyRedirectRoutes,
          {
            path: "*",
            element: (
              <RoutePage>
                <NotFound />
              </RoutePage>
            ),
          },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(routes);

// ACA-2952 (F10): an in-app navigation to a credential page (the inbox's "This wasn't me" notice,
// `/security/wasnt-me#token=…`) loses its fragment the way an emailed link does at boot.
if (typeof window !== "undefined") watchNavigatedCredentials(router, window);

// shortcut: one Set entry per visited path (dynamic ids included), bounded by a session's browsing.
const prefetched = new Set<string>();

/** The `.preload` of every lazy page in an element tree (depth 4, `children` only — router.test.tsx pins this) (RoutePage > Suspense > Page …). */
export function preloaders(node: ReactNode, depth = 0): Array<() => Promise<unknown>> {
  if (!isValidElement(node) || depth > 4) return [];
  const type = node.type as Preloadable;
  const own = typeof type.preload === "function" ? [type.preload] : [];
  const children = (node.props as { children?: ReactNode }).children;
  return [
    ...own,
    ...(Array.isArray(children) ? children : [children]).flatMap((c) => preloaders(c, depth + 1)),
  ];
}

/**
 * Fetch the chunks a link will need before it is clicked (hover / focus / idle), so the first
 * navigation never waits on a network round trip. Safe to call repeatedly; failures are ignored
 * (the real navigation retries and shows its own error).
 */
export function prefetchRoute(pathname: string): void {
  if (prefetched.has(pathname)) return;
  prefetched.add(pathname);
  for (const m of matchRoutes(routes, pathname) ?? [])
    for (const load of preloaders(m.route.element as ReactNode)) void load().catch(() => {});
}
