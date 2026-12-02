/**
 * @file ids.ts
 * @description Public, prefixed identifiers. Internal UUIDs never reach a client; every id a
 * screen sees carries its kind so a mismatched id is rejected before any lookup.
 *
 * Purpose: the prefix of every public id kind (ACA-2885 adds `dslConfirmation`, `dgc`).
 * Boundary: data only; `pnpm ids:types` derives generated/id-types.ts from it.
 * Runtime: any (services, apps, tests).
 * Governing contract: ADR on public ids; AGENTS.md rule 10.
 */
export const ID_PREFIX = {
  tenant: "ten",
  scope: "scp",
  region: "reg",
  season: "sea",
  window: "win",
  ageRule: "agr",
  team: "tea",
  athlete: "ath",
  enrollment: "enr",
  user: "usr",
  staff: "stf",
  /** A staff invite (iam): email → accept → role grant. */
  staffInvite: "sti",
  /** A family invite (people, spec 052): address → claim the children → active guardian links. */
  familyInvite: "fin",
  event: "evt",
  membership: "mem",
  plan: "pln",
  invoice: "inv",
  payment: "pay",
  announcement: "ann",
  notification: "ntf",
  delivery: "dlv",
  person: "per",
  document: "doc",
  transfer: "trf",
  /** A recurring session series (RFC 5545 RRULE). */
  series: "ser",
  /** A bookable resource: venue, court, pitch, pool, lane or coach. */
  resource: "res",
  /** A revocable ICS subscription feed. */
  calendarFeed: "cal",
  /** A staff member's Google / Microsoft calendar link (free/busy + push). */
  calendarLink: "ccl",
  /** A term break or public holiday in a season calendar. */
  calendarBreak: "brk",
  /** The paying customer above tenants (Shopify-style Organization). */
  account: "acc",
  /** A legal business entity that issues invoices. */
  entity: "ent",
  /** A link to an external provider account (Footbar wearable, …). */
  connection: "xcn",
  /** One activity imported from a wearable. */
  wearableSession: "wrs",
  /** A measured-data PlayerCard suggestion awaiting coach review. */
  suggestion: "sug",
  /** A recorded data-sharing consent (e.g. "Share Footbar data with <academy>"). */
  dataConsent: "dcs",
  /** A coach-confirmed paid EPTS fetch. */
  eptsRequest: "ept",
  /** Coach Studio: a tactics board / drill diagram. */
  board: "brd",
  /** Coach Studio: a drill in the drill library. */
  drill: "drl",
  /** Coach Studio: a session plan (warm-up → drills → game → cool-down). */
  sessionPlan: "spl",
  /** Coach Studio: a match-day lineup + bench. */
  lineup: "lnp",
  /** Coach Studio: an academy formation (its own shape beside the built-in library). */
  studioFormation: "fmn",
  /** Coach Studio: one tagged shot / event on an event map (row 12.24). */
  mapEvent: "mev",
  /** Coach Studio: a prop asset (kit, ball, cones, trophy) made from a reference image (row 12.25). */
  studioProp: "prp",
  /** Facilities: a booking of a space — an internal hold or an external hire. */
  facilityBooking: "fbk",
  /** Facilities: a blackout date range or maintenance window on a space. */
  facilityBlock: "fbl",
  /** Facilities: a recurring hire (weekly rule; its occurrences are bookings). Row 2.34. */
  hireSeries: "fhs",
  /** Facilities: an extra an academy offers with a hire (floodlights, goods, a referee, a room). Wave 6. */
  hireExtra: "fhx",
  /** Facilities: a quote for a hire, a sponsorship, a group deal or another one-off (QT-year-NNNN). Wave 6. */
  hireQuote: "fhq",
  /** Facilities: a venue camera (its own stream, a recorder's camera or a phone), ACA-2830 / ACA-2832. */
  venueCamera: "vcm",
  /** Facilities: a venue recorder, the box that records a venue's RTSP cameras (ACA-2832). */
  venueRecorder: "rcb",
  /** Facilities: a one-time code that pairs a venue recorder with one venue (10 minutes, once; ACA-2832). */
  recorderCode: "vrp",
  /** Facilities: a camera a recorder found on the venue's network, not necessarily added (ACA-2832). */
  recorderFoundCamera: "vrf",
  /** Facilities: an arm lease, the consent gate's yes for one camera and one session (ACA-2832). */
  cameraArmLease: "rcl",
  /** Facilities: one recording file a venue recorder made and announced (ACA-2832). */
  cameraRecording: "vcr",
  /** Facilities: a coach live view of one camera for one session, a short grant renewed by the app (ACA-2833). */
  cameraLiveView: "vlv",
  /** Facilities: a camera live input at the streaming provider, a provider reference only (ACA-2833). */
  cameraLiveInput: "vli",
  /** Facilities: the live input of a camera that streams itself (its own stream or a phone), ACA-2830. */
  cameraStreamInput: "vsi",
  /** Facilities: one window a streaming camera recorded a session, from arm to stop (ACA-2830). */
  cameraStreamWindow: "vsw",
  /** Facilities: a one-time code that pairs a phone camera with one venue (10 minutes, once; ACA-2830). */
  phoneCameraCode: "vpc",
  /** Facilities: a recorded session filed as its match video, or why not (ACA-2831). */
  cameraSessionVideo: "vsv",
  /** Facilities: a camera planned on a venue's plan (LV13): a place, a view and a space, nothing that records. */
  plannedCamera: "fpc",
  /** Facilities: an off-peak price suggestion for a space; a manager proposes, another approves (ACA-1495). */
  priceSuggestion: "fps",
  /** Facilities: a packaged event or party (spaces, a set length, extras included), sold by a hire quote (ACA-1498). */
  hirePackage: "fhp",
  /** Competition: a ladder, a player's place on it, and a challenge between two players. */
  ladder: "ldr",
  ladderPlayer: "ldp",
  ladderChallenge: "ldc",
  /** Coach Studio: a curriculum (ordered units of library drills). */
  curriculum: "cur",
  /** Coach Studio: a team's season plan (phases, week themes and notes) for one season. */
  seasonPlan: "snp",
  /** Coach Studio: a saved version of a board (version history, restore). */
  boardVersion: "bvn",
  /** Development: a grading session and one student entered in it. */
  gradingSession: "gds",
  gradingCandidate: "gdc",
  /** Academorix ID: a cross-academy link request / consented share on a person. */
  personLink: "plk",
  /** Development: a performance-test session (a battery run for a team, results in bulk). */
  testSession: "tss",
  /** Development: one recorded performance-test result. */
  testResult: "tsr",
  /** Development: a pathway (grassroots → development → elite squad). */
  pathway: "pwy",
  /** Development: a restricted scouting note. */
  scoutingNote: "sct",
  /** Development: an external prospect on a watch list. */
  prospect: "psp",
  /** Development: a watch list. */
  watchList: "wtl",
  /** Development: an award / certificate template. */
  awardTemplate: "awt",
  /** Development: an award issued to an athlete. */
  award: "awd",
  /** Development: an athlete goal (skill, performance, commitment or milestone). */
  goal: "gol",
  /** Development: one check-in on a goal (by the athlete, or a coach on their behalf). */
  goalCheckIn: "gck",
  /** Development: a guardian's cheer (short encouragement) on a goal. */
  goalCheer: "gch",
  /** Development: a coach's note on an athlete (coach-only, or shared with the family). */
  coachNote: "cno",
  /** Development: a wearable session's reading of one goal metric (top sprint speed…). */
  metricReading: "mrd",
  /** Development: a public share link to a snapshot (the token itself is never an id). */
  shareLink: "shl",
  /** Competition: one public live scoreboard link for a match (L-C1, ACA-1452; token hashed, expiring). */
  scoreboardLink: "sbl",
  /** Development: a coach-awarded special player card (Player of the Match, Graduate…). */
  specialCard: "spc",
  /** Competition: a league, cup, gala or tournament. */
  competition: "cmp",
  /** Competition: a team / club entered in a competition (ours or external). */
  competitionEntry: "cen",
  /** Competition: one fixture (a match, a tie, a gala session). */
  fixture: "fxt",
  // --- Match Day (plan ai-full-scope §16) ---
  /** Competition: one entry of a match event log (goal, substitution, card …). */
  matchEvent: "mle",
  /** Assistant: a per-role match report draft waiting for (or past) the coach's approval. */
  matchReportDraft: "mrp",
  /** Development: a match milestone (first goal, 10 appearances, hat-trick) awarded once. */
  milestoneAward: "mms",
  // --- Auto stories (plan ai-full-scope §17) ---
  /** Assistant: an auto story draft (score card, milestone …) waiting for (or past) approval. */
  storyDraft: "sdr",
  /** IAM: an access grant (a role or one permission on a scope path). */
  grant: "grt",
  /** IAM: an academy-defined role (ADR 0032). */
  customRole: "rol",
  /** IAM / tenancy: an offer to hand an academy or an organization to a new owner (ACA-2774). */
  ownershipTransfer: "otr",
  /** IAM: an owner or admin named someone safeguarding lead; it waits for them to accept (ACA-2881). */
  dslNomination: "dsn",
  /** IAM: a dsl grant waiting for, or holding, another owner's confirmation (the 90-day rule, ACA-2885). */
  dslConfirmation: "dgc",
  /** Audit: one event on a tenant's hash chain. */
  auditEvent: "aud",
  /** Identity: a user's membership of an academy (tenant). */
  tenantMember: "tmb",
  /** Messaging (M10): a conversation thread (direct or a team / group broadcast). */
  thread: "thr",
  /** Messaging (M10): one message in a thread. */
  message: "msg",
  /** Community (spec 055): a feed post, status post, story or share. */
  communityPost: "cpo",
  /** Community: a comment or a reply on a post or a live session. */
  communityComment: "ccm",
  /** Community: a member's report of a post, comment or live session. */
  communityReport: "crp",
  /** Community: one moderator decision (approve, remove, restore, escalate). */
  communityModeration: "cma",
  /** Community: a live stream session. */
  communityLive: "clv",
  /** Documents: an uploaded file slot (`services/platform/files`, private bucket). */
  file: "fil",
  /** Documents: a waiver / consent form template in the template library. */
  documentTemplate: "dtp",
  /** Documents: a request for a guardian's e-signature on a template. */
  signatureRequest: "sgr",
  /** Medical (M11): a pre-participation or return-to-play clearance. */
  clearance: "mcl",
  /** Medical (M11): an injury on the medical record (open until return-to-play clearance). */
  injury: "inj",
  /** Medical (12.5): one step on an injury's recovery timeline. */
  injuryEntry: "ine",
  // --- money services (agent-be-money): prefixes match the commerce / finance id types ---
  /** Commerce: an order (one checkout). */
  order: "ord",
  /** Commerce: one line of an order. */
  orderLine: "oln",
  /** Commerce: a refund (to card or wallet). */
  refund: "rfd",
  /** Commerce: a kit return. */
  return: "rtn",
  /** Commerce: a card dispute (chargeback). */
  dispute: "dsp",
  /** Commerce: a resolution case. */
  case: "cas",
  /** Commerce: one balanced ledger transaction. */
  ledgerTxn: "ltx",
  /** Commerce: a lot of wallet credit (with its expiry). */
  creditGrant: "wcg",
  /** Commerce: a discount / promo code. */
  discount: "dsc",
  /** Commerce: an instalment plan. */
  paymentPlan: "ipl",
  /** Commerce: a tax credit note. */
  creditNote: "crn",
  /** Commerce: a debit note reversing a credit note (a card refund that failed). */
  debitNote: "dbn",
  /** Commerce: a catalogue product. */
  product: "prd",
  /** Commerce: a school billing account (a school that pays for several children; ACA-783). */
  billingAccount: "bac",
  /** Commerce: a purchase order under a billing account (ACA-783). */
  purchaseOrder: "bpo",
  /** Commerce: a Shop collection (a named, ordered group of catalogue products). */
  shopCollection: "shc",
  /** Commerce: one Shop stock movement (received, adjusted, counted, transferred, sold, returned). */
  shopStockMovement: "ssm",
  /** Commerce: a Shop stocktake (a whole-branch count of kit stock, ACA-776). */
  shopStocktake: "sst",
  /** Commerce: a saved card (brand / last4 / expiry + provider ref only). */
  paymentMethod: "pmt",
  /** Commerce: a provider payment attempt (Stripe PaymentIntent) for an invoice. */
  paymentIntent: "pit",
  /** Commerce: one provider outcome (succeeded / failed) for a payment intent, kept for reports. */
  paymentAttempt: "pat",
  /** Commerce: a finance alert (an unmatched payment, a drift) staff must look at. */
  financeAlert: "fal",
  /** Finance: an expense or reimbursement claim. */
  expense: "exp",
  /** Finance: an expense category. */
  expenseCategory: "exc",
  /** Finance: a vendor (payee). */
  vendor: "ven",
  /** Finance: a staff pay profile. */
  payProfile: "ppf",
  /** Finance: a monthly pay run. */
  payRun: "prn",
  /** Finance › staff file: an HR document (passport, visa, CV, contract …). */
  staffDocument: "sdo",
  /** Finance › staff file: one previous or current role (experience). */
  staffExperience: "sxp",
  /** Finance › staff file: a benefit (insurance, flights, annual leave …). */
  staffBenefit: "sbf",
  /** Finance › staff file: an achievement or milestone. */
  staffAchievement: "sac",
  /** Tenancy › staff: one effective-dated branch assignment (M8, G4). */
  staffAssignment: "sas",
  /** Tenancy › staff: a branch-to-branch transfer request (M8, G4). */
  staffTransfer: "stx",
  /** Notifications: a registered push device (Expo push token). */
  pushDevice: "pdv",
  /** Front desk (M9): one visitor-log entry (name redacted after retention). */
  visitor: "vis",
  /** Front desk (M9): a day pass sold at the desk. */
  dayPass: "dps",
  /** Front desk (M9): a venue that sells day passes (daily capacity + price). */
  dayPassVenue: "dpv",
  /** Front desk (M9): an interim approval request (playing-up, discount, leave). */
  approvalRequest: "apr",
  /** Front desk (M9): an Arrived / Checked in stage recorded at the desk. */
  deskArrival: "dar",
  /** Front desk (X.71): a cashier session (till) opened with a float and closed with a count. */
  cashierSession: "csh",
  /** Front desk (X.71): one till movement — cash in / out, or a desk payment with its receipt. */
  tillMovement: "tmv",
  /** Commerce (spec 058 E.8): a published booking-policy version (append-only). */
  policyVersion: "plv",
  /** Commerce (spec 058 E.7): a pay-as-you-go rate head (selector over kind / programme / venue / coach). */
  paygRate: "prt",
  /** Commerce (spec 058 E.7): a published price version of a plan, pack or PAYG rate (append-only). */
  priceVersion: "prv",
  /** Commerce (spec 058 E.7): a credit-cost rule; its versions share this id. */
  creditRule: "crr",
  // --- people service (agent-be-people): M4 prefixes match enrollment/ids.ts ---
  /** Enrollment & CRM: a lead in the acquisition pipeline. */
  lead: "led",
  /** Enrollment & CRM: one note / call / stage change on a lead. */
  leadActivity: "lac",
  /** Enrollment & CRM: a registration request (family app, public link, front desk). */
  registration: "rgn",
  /** Enrollment & CRM: a place in a team's waitlist queue. */
  waitlistEntry: "wle",
  /** Enrollment & CRM: a place offer with an acceptance deadline. */
  offer: "ofr",
  /** Enrollment & CRM: a child booked onto a trial session. */
  trialBooking: "tbk",
  /** Teams › Trials: a trial session for one team (capacity, venue, time). */
  trialSlot: "tsl",
  /** Teams › Trials: a child invited to a trial session (invite → attend → outcome → convert). */
  trialCandidate: "tcd",
  /** Schedule › Private sessions: a 1:1 / small-group booking with a coach. */
  privateBooking: "pvb",
  /** Schedule (spec 058): one athlete's seat on a bookable session. */
  sessionBooking: "sbk",
  /** Schedule (spec 058 E.39): one athlete's place in a full session's waitlist. */
  sessionWaitlist: "swl",
  /** Commerce (spec 058 E.9): one lot of session units for one athlete (allowance, pack, …). */
  entitlementGrant: "egr",
  /** Commerce (spec 058 E.10): how one session booking is funded (quoted terms locked). */
  bookingFunding: "bfd",
  /** Commerce (spec 058 E.16): an attended session no reservation, allowance or lot covered. */
  extraSession: "exs",
  /** Commerce (spec 058 E.16): a payer's recorded agreement to pay for extra sessions. */
  extraAuthorization: "exa",
  /** Commerce (spec 058 E.28 / E.31): an offline attendance conflict or unresolved reservation. */
  entitlementException: "eex",
  /** People (spec 058 E.21): a guest athlete's visit record (consents, expiry). */
  guestVisit: "gst",
  /** Assistant: one saved request / "notify me" (interest capture before the engine exists). */
  assistantRequest: "air",
  /** AI engine (services/platform/ai): one metered model call (usage + audit; never its text). */
  aiCall: "aic",
  /** Assistant (apps/academorix/docs/src/internal/standards/ai.md §2.10): one AI draft and its output-check results. */
  aiDraft: "aid",
  /** Assistant: one verdict on an AI draft (useful / wrong / not needed / tone). */
  aiFeedback: "aif",
  /** Assistant (saved conversations): one chat thread, the owner's own. */
  aiThread: "ait",
  /** Assistant (saved conversations): one message in a chat thread. */
  aiMessage: "aim",
  /** Assistant (scheduled workflows): one member's opt-in to a workflow (morning brief, weekly summary). */
  aiWorkflowOptIn: "awo",
  /** Assistant (scheduled workflows): one run for one recipient and period (idempotency record). */
  aiWorkflowRun: "awr",
  /** Assistant (outside assistants): one member's consent for one connected app (scopes, 90 days). */
  aiConnectorGrant: "acg",
  /** Assistant (AI guides): one curated walkthrough staff saved from an AI guide after review. */
  aiSavedGuide: "agd",
  /** Assistant (AI data residency): the provider one chat channel passes through, per academy. */
  aiChannelProvider: "acp",
  /** Assistant (ACA-2755): one consent record for one of a person's channel switches. */
  aiChannelConsent: "acn",
  /** Assistant (ACA-2755): a person's link between one chat channel sender and their account. */
  aiChannelLink: "acl",
  /** Assistant (ACA-2723): a write an outside assistant asked for, waiting for the person's approval. */
  aiOutsideApproval: "aap",
  /** Onboarding (045): one member's (or one academy's) progress through a journey. */
  onboardingRun: "onr",
  /** Onboarding (045): one "start with sample data" load and its removal. */
  sampleLoad: "sml",
  /** Notifications (20.14): one background job (sample data, import, export, bulk send). */
  backgroundJob: "bgj",
  /** Athletes: one lifecycle change (suspend / reactivate / archive), append-only. */
  athleteStatusChange: "asc",
  // --- growth services (agent-be-growth) ---
  /** Development: one saved player-card assessment (the card's history per season). */
  assessment: "asm",
  /** Reports: a saved report (filters + breakdown). */
  savedReport: "srp",
  /** Reports: an e-mailed report schedule. */
  reportSchedule: "rsc",
  // --- care services (agent-be-care): safety ---
  /** Safety: a person a guardian authorises to collect their child. */
  pickupAuthorisation: "pka",
  /** Safety: a one-time pickup code (only its hash is stored). */
  pickupCode: "pkc",
  /** Safety: a recorded release or block at the gate (append-only). */
  pickupEvent: "pke",
  /** Safety: one consent decision (append-only history). */
  consentEntry: "cns",
  /** Safety: a guardian's signed paper consent form staff put on file (ACA-2584, append-only). */
  consentPaperForm: "cpf",
  /** Safety: a staff credential (background check, licence, first aid …). */
  credential: "crd",
  /** Safety: training hours logged against a staff credential (counts toward its renewal). */
  credentialTraining: "ctr",
  /** Safety: an incident / injury report. */
  incident: "inc",
  /** Safety: a safeguarding case (restricted to the DSL rota). */
  safeguardingCase: "sgc",
  /** Safety: an emergency broadcast with a roll-call. */
  emergencyBroadcast: "emb",
  /** Safety: one "who viewed my child's data" entry. */
  accessLogEntry: "alg",
  // --- support access (spec 046) ---
  /** Support: a Grantor's time-boxed Support Grant (account or academy scope). */
  supportGrant: "sag",
  /** Support: an operator's Impersonation Session under a Support Grant. */
  impersonationSession: "ims",
  /** Support: a contact-support ticket. */
  supportTicket: "stk",
  /** Support: one message in a ticket's thread (member or operator). */
  supportTicketMessage: "stm",
  /** Support: a file an operator asked for inside a ticket (ACA-949). */
  supportFileRequest: "sfq",
  /** Ops: a proposal to a lead academy, written by sales from the calculator's quote (ACA-1015). */
  opsProposal: "opr",
  // --- website control (Ops > Website) ---
  /** Website: one revision of a promotion (announcement bar, callout, banner). */
  websitePromotion: "wpr",
  /** Website: one append-only change record (promotion, status chip, provider, catalogue). */
  websiteChange: "wch",
  /** Website: one version of the editable price catalogue. */
  catalogueVersion: "wcv",
  // --- identity verification (backlog 17) ---
  /** Verification: a KYC / KYB case for one subject and purpose. */
  verificationCase: "vcs",
  /** Verification: one provider session (attempt) of a case. */
  verificationAttempt: "vat",
  /** Verification: a reference to provider-held evidence (never the evidence itself). */
  verificationEvidence: "vev",
  /** Verification: a recorded consent / notice acknowledgement. */
  verificationConsent: "vcn",
  /** Verification: one reviewer decision or subject appeal on a case (append-only). */
  verificationReview: "vrv",
  /** Verification: a person linked to a business (KYB) case — representative, director, UBO … */
  verificationParty: "vpt",
  /** Verification: a document an academy sends for a provider, the law or Academorix (ACA-2444). */
  requirement: "vrq",
  /** Verification: one submission or reviewer decision on a requirement (append-only). */
  requirementDecision: "vrd",
  // --- self-service requirements (ACA-2165; services/platform/tenancy) ---
  /** Requirements: one in-app acceptance of the Terms, DPA, privacy notice or founding agreement (append-only). */
  agreementAcceptance: "agc",
  /** Requirements: one item a person at Academorix reviews (licence, identity, authority letter, sender name). */
  requirementItem: "rqi",
  /** Requirements: one submission or decision on an item (append-only). */
  requirementReview: "rqw",
  // --- wallet passes (row 2.21) ---
  /** Wallet: an Apple / Google Wallet pass whose QR is a revocable opaque token. */
  walletPass: "wps",
  // --- marketing (spec 048) ---
  /** Marketing: a campaign or single send (promotional, category `marketing`). */
  campaign: "mca",
  /** Marketing: a saved audience (filters over guardians and adult athletes). */
  audience: "mau",
  /** Marketing: a reusable message template (per channel, EN / AR). */
  marketingTemplate: "mtp",
  /** Marketing: one append-only consent record (opt-in / opt-out per channel). */
  marketingConsent: "mcn",
  /** Marketing: one recipient × channel send of a campaign. */
  marketingSend: "msd",
  /** Marketing: an automation (someone joins an audience → wait → message). */
  marketingAutomation: "mat",
  /** Activity (spec 056 §14): one comment (or reply) on a record's activity. */
  activityComment: "acm",
  /** Record identity (spec 056 §16): a revocable QR token for a record (never the id itself). */
  recordQr: "rqr",
  // --- settings (BL 3.1) ---
  /** Identity: an academy API key (the secret is shown once; only its hash is stored). */
  apiKey: "apk",
  /** Tenancy: a custom domain an academy points at its site / console. */
  customDomain: "cdo",
  // --- sign-in by realm (cbc6fc6270:docs/plans/signin-by-realm-2026-11-16.md) ---
  /** Tenancy: an Oversight authority (a realm, not a tenant: it holds no academy data). */
  authority: "aut",
  /** Identity: an invitation for an official to join an authority. */
  authorityInvitation: "aiv",
  /** Identity: a single-sign-on connection (SAML or OIDC) of an organization, authority or academy. */
  ssoConnection: "sso",
  /** Marketing: a signup or payment attributed to a campaign send. */
  marketingConversion: "mcv",
  /** Workflows (BL 14.15): one durable workflow run, kept in the owning service's database. */
  workflowRun: "wfr",
  /** Marketing: a signed, expiring, revocable short link (backlog 11.7). */
  shortLink: "slk",
  /** Marketing: one family referring another (row 15.25). */
  referral: "rfr",
  /** Marketing: a CSV contact import awaiting double opt-in (row 2.75). */
  contactImport: "mci",
  /** Marketing: a Boost, one promotion on Meta and the academy's own channels (ACA-1521). */
  boost: "mbo",
  // --- outbound webhooks (BL 20.29, ADR 0022) ---
  /** Webhooks: an academy's endpoint (URL + selected event types + sealed signing secret). */
  webhookEndpoint: "whe",
  /** Webhooks: one event sent (or to send) to one endpoint — the delivery log row. */
  webhookDelivery: "whd",
  /** Webhooks: the message id an integrator dedupes on (`webhook-id`; same across retries and replays). */
  webhookMessage: "whm",
  // --- attendance gate check-in (blueprint §13.7) ---
  /** Attendance: a wristband / card / QR a member taps at a gate (only the UID hash is stored). */
  accessCredential: "acr",
  /** Attendance: a check-in gate (reader) on a branch. */
  gate: "gte",
  /** Attendance: one tap at a gate (append-only). */
  checkinLog: "cil",
  // --- OCR / document processing (row 12.13, ADR 0024) ---
  /** OCR: one document read (a clean platform/files upload), reviewed by a person before use. */
  ocrJob: "ocj",
  // --- tenant form builder (row 12.37, ADR 0027) ---
  /** Forms: one version (draft or published) of an academy-authored form. */
  formDefinition: "fdf",
  /** Structure: an academy-defined custom field on an enrollment (row 2.52b). */
  customAttribute: "caf",
  // --- video analysis (phase 5a, ADR 0041; services/vision/video-analysis) ---
  /** Video: one recorded match under analysis (a fixture's video, its status and retention). */
  videoMatch: "vmt",
  /** Video: one analysis job (stage, runner, attempts, GPU seconds). */
  videoJob: "vjb",
  /** Video: one Doha face-blur pass of a stored video (the GPU job's only input; ADR 0073 phase B). */
  videoBlur: "vbl",
  /** Video: one tracked player's identity (team side, shirt number, the athlete a coach confirmed). */
  videoTrackIdentity: "vti",
  /** Video: one detected event (sprint, pass, shot …) at a time and pitch position. */
  videoEvent: "vme",
  /** Video: one per-player metric from a job (distance, top speed …) with its confidence. */
  videoMetric: "vpm",
  /** Video: one track's heat map grid (player stats, w2). */
  videoHeatmap: "vhm",
  /** Video: one venue's pitch calibration (marked landmarks, w2). */
  videoCalibration: "vcl",
  /** Video: one track's (or the ball's) sampled positions, for Coach Studio moments (w2). */
  videoTrackPath: "vtk",
  // --- match data for the Vision analytics (ACA-2829, video.analysis.matchData) ---
  /** Video: one half / quarter of a match, in video time (a coach's marks or the detected break). */
  videoMatchPeriod: "vmq",
  /** Video: one per-player number per period (or the whole match), the pipeline's analytics data. */
  videoPeriodMetric: "vpq",
  /** Video: a coach's tag (a name or a sport's preset, with a theme colour). */
  videoTag: "vtg",
  /** Video: a tag put on a moment of a match (a clip window, optionally on an event and a track). */
  videoTagMark: "vtx",
  /** Video: a coach's playlist of tagged moments of one match. */
  videoPlaylist: "vpy",
  /** Video: one tagged moment in a playlist, with its position and note. */
  videoPlaylistItem: "vpz",
  // --- the Vision data platform (ACA-2834, ADR 0080, video.analysis.dataPlatform) ---
  /** Video: a match's tracking file (Parquet: every track's position per frame), its state and drop list. */
  videoTrackingStore: "vtf",
  /** Video: one per-player number for a 5-minute window of a match (recomputed from the tracking file). */
  videoWindowMetric: "vwm",
  /** Video: one pass-network edge (passer, receiver, period, count) between two of our tracks. */
  videoPassEdge: "vpe",
  /** Video: one who-played-with-whom edge (two of our tracks, period, seconds on the pitch together). */
  videoTogetherEdge: "vwe",
  /** Video: one pass-network number of a track or of the team, per period. */
  videoNetworkMetric: "vnm",
  /** Video: one approved match's number for a consented player, per period (an aggregate row). */
  videoPlayerAggregate: "vag",
  /** Video: one approved match's number for a consented player, per 5-minute window. */
  videoPlayerWindowAggregate: "vaw",
  /** Video: one approved match's number for the team, per period (an aggregate row). */
  videoTeamAggregate: "vaq",
  /** Video: one season's figure for a player or the team (matches, total, best, average). */
  videoSeasonAggregate: "vas",
  /** Video: one text search entry (an event description, a coach's note, a tag, a playlist title). */
  videoSearchEntry: "vse",
  /** Video: a coach's spoken note kept with a match (ACA-1430, `video.matchNote`); staff only. */
  videoMatchNote: "vmn",
  /** AI: one externally metered unit of work (GPU seconds for a video job), priced in credits. */
  aiExternalUsage: "aex",
  // --- player highlight reels (AI scope wave 2, video.highlights) ---
  /** Video: one player's highlight reel from an analysed match (coach-approved before families see it). */
  highlightReel: "vhr",
  /** Video: one clip of a highlight reel (a window around one moment, others blurred). */
  highlightClip: "vhc",
  /** Video: one athlete featured in or left visible in a highlight reel (consent re-checked). */
  highlightPerson: "vhp",
  // --- season in review reel (L-C1, ACA-1452, video.seasonReel) ---
  /** Video: one child's season in review reel (records + approved highlights, made with a guardian's yes). */
  seasonReel: "vsr",
  /** Video: one decision on a season reel (agreed or withdrawn, who and when; append-only). */
  seasonReelConsent: "vsc",
  // --- trial-day assessment from video (AI scope wave 2, video.trialDay) ---
  /** Video: one trial session's footage (a trial slot's video, its status and raw retention). */
  videoTrialSession: "vts",
  /** Video: one tracked person in trial footage (bib number, the trialist staff linked). */
  videoTrialTrack: "vtt",
  /** Video: one per-track metric from a trial session's analysis, with its confidence. */
  videoTrialMetric: "vtm",
  /** Video: one trialist's assessment from a trial session (their clips; purged per retention). */
  videoTrialAssessment: "vta",
  /** Video: one clip of a trialist's assessment (a window around one moment, everyone else blurred). */
  videoTrialClip: "vtc",
  // --- skills challenges counted from a phone video (AI scope wave 2; video.skillsChallenges) ---
  /** Skills: one challenge a coach set for a team (keep-ups, wall passes in 30 s, cone dribble …). */
  skillChallenge: "skc",
  /** Skills: one recorded attempt at a challenge (a short clip, its scoring and result). */
  skillAttempt: "ska",
  // --- Planner by Academorix (services/planner/planner) ---
  /** Planner: a plan for a new venue or a change to one (plot, assumptions, options A / B / C). */
  venuePlan: "vpl",
  /** Planner: one layout option (A, B or C) of a plan: its spaces and their sizes. */
  venuePlanOption: "vpo",
  // --- workforce: duty rota, swaps, availability, leave, clocking (services/workforce/workforce) ---
  /** Workforce: one duty shift (venue, role, start, end). */
  workforceShift: "wsh",
  /** Workforce: one staff member's assignment to a shift. */
  workforceAssignment: "wsa",
  /** Workforce: one shift swap or open cover offer. */
  workforceSwap: "wsw",
  /** Workforce: one availability window (weekly or for a date). */
  workforceAvailability: "wav",
  /** Workforce: one leave request. */
  workforceLeave: "wlr",
  /** Workforce: one leave entitlement (staff, year, kind). */
  workforceLeaveBalance: "wlb",
  /** Workforce: one clock-in or clock-out event (append-only). */
  workforceClockEvent: "wck",
  // --- Media day: AI studio portraits (services/showcase/mediaday; module flag `mediaday`) ---
  /** Workforce: one shift handover note at the end of a shift (kept 90 days). */
  workforceHandover: "who",
  /** Workforce: one staff member's status row (the word they show, and their automatic-status choice). */
  workforceStatus: "wss",
  /** Media day: one portrait job (a reference photo and kit photos in, a portrait file out). */
  mediadayPortrait: "mdp",
  /** Media day: one status change of a portrait job (append-only trail). */
  mediadayPortraitEvent: "mde",
  /** Media day: one version of the academy look (studio look, pose, minimum age, kit photos). */
  mediadayLook: "mdl",
  /** Media day: one team set (one run of portraits for one team). */
  mediadaySet: "mds",
  /** Media day: one athlete in one team set. */
  mediadaySetMember: "mdm",
  /** Media day: an athlete's reference photo (a platform/files id; never a URL). */
  mediadayReferencePhoto: "mdr",
  /** Media day: the one AI portrait ask sent to an athlete's family (never a reminder). */
  mediadayAsk: "mda",
  /** Media day: one acceptance of where photos are processed (append-only). */
  mediadayProcessingAcceptance: "mdc",
  /** Workforce: one duty task (a checklist item on a shift or for one staff member on a day). */
  workforceTask: "wtk",
  /** Workforce: one staff phone bound (or asked to be bound) to a staff account. */
  workforceDevice: "wdv",
  /** Workforce: one presence-proof challenge sent to a bound phone (60 seconds, answered once). */
  workforcePresenceChallenge: "wpc",
  /** Workforce: one presence proof (a bound phone's signed yes / no, or a manager's manual entry). */
  workforcePresenceProof: "wpp",
  /** Workforce: one shift template (a named weekly pattern for a venue). */
  workforceTemplate: "wtp",
  /** Workforce: one slot of a shift template. */
  workforceTemplateSlot: "wts",
  /** Workforce: one task template (a named list of task lines; an opening or closing checklist). */
  workforceTaskTemplate: "wtt",
  /** Import: one run of an import that wrote rows, so it can be undone (the ids it created, by table). */
  importBatch: "imb",
  // --- Showcase: the academy's studio (services/comms/showcase; module flag `showcase`) ---
  /** Showcase: one Piece (a layered design: pictures, words, formats, destinations). */
  showcasePiece: "shp",
  /** Showcase: one picture a Piece uses (a media library item, by id). */
  showcaseSource: "shs",
  /** Showcase: one render job (one format of one Piece, in one language). */
  showcaseJob: "shj",
  /** Showcase: one rendered output (a `showcase_output` file). */
  showcaseOutput: "sho",
  /** Showcase: one picture or athlete an output carries (`showcase_output_sources`). */
  showcaseOutputSource: "sos",
  /** Showcase: one hand-off still owed after a take-down (community removal, files hide). */
  showcaseHandoff: "shh",
  // --- Ops sales leads (ACA-2636) ---
  /** Support: a school or club the sales team talks to before an academy exists (Ops leads board). */
  salesLead: "sld",
  /** Tenancy: a staff member's request that the owners add an app of the Apps store (ACA-2606). */
  addOnRequest: "aor",
} as const;

export type IdKind = keyof typeof ID_PREFIX;

/** A branded public id, e.g. `Id<"athlete">` is `ath_…`. */
// Use a simple branded string type for Encore compatibility
export type Id<K extends IdKind> = string & { readonly __kind?: K; readonly __brand?: K };

export function isId<K extends IdKind>(kind: K, value: string): value is Id<K> {
  return value.startsWith(`${ID_PREFIX[kind]}_`) && value.length > ID_PREFIX[kind].length + 1;
}

/** Bad client input at a service boundary; `services/platform/service-kit/errors.ts` maps it to `invalid_argument`. */
export class InvalidInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidInputError";
  }
}

const clip = (v: unknown) => String(v).slice(0, 40);

export function parseId<K extends IdKind>(kind: K, value: string): Id<K> {
  if (typeof value !== "string" || value.length > 64 || !isId(kind, value))
    throw new InvalidInputError(
      `Expected a ${kind} id (${ID_PREFIX[kind]}_…), got "${clip(value)}"`,
    );
  return value;
}

/** `YYYY-MM-DD` that is a real calendar day. */
export function parseIsoDate(value: unknown, field = "date"): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value
  )
    throw new InvalidInputError(`${field} must be a calendar date like 2026-09-01`);
  return value;
}

/** An ISO-8601 timestamp (date-time with a zone or a bare date); returns the original string. */
export function parseIsoDateTime(value: unknown, field = "timestamp"): string {
  if (
    typeof value !== "string" ||
    value.length > 40 ||
    !/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(value) ||
    Number.isNaN(Date.parse(value))
  )
    throw new InvalidInputError(`${field} must be an ISO date-time like 2026-09-01T10:00:00Z`);
  return value;
}

/** An opaque list cursor: bounded string, otherwise `invalid_argument` instead of a decode crash. */
export function parseCursor(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || value.length > 512)
    throw new InvalidInputError("cursor is not valid; restart the list from the first page");
  return value;
}

/** Reject a string longer than `max` before it reaches a varchar column. */
export function requireMaxLength(value: unknown, max: number, field: string): string {
  if (typeof value !== "string" || value.length > max)
    throw new InvalidInputError(`${field} must be at most ${max} characters`);
  return value;
}

/** ISO-8601 timestamp (UTC). */
export type Iso = string;
/** Calendar date, `YYYY-MM-DD`. */
export type IsoDate = string;
