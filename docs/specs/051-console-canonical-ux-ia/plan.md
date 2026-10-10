# Academrix Console — Canonical UX, Information Architecture & Frontend Implementation Plan

**Status:** Proposed canonical baseline  
**Scope:** Academrix Console web application  
**Primary UI foundation:** HeroUI / HeroUI Pro  
**Purpose:** Lock the information architecture, UX methodology, reusable interaction patterns, route structure, frontend module boundaries, and implementation rules so that all future work is built as one coherent system rather than as independent agent-generated screens.

---

## 0. Executive Decision

Academrix Console should be implemented as **one platform-wide design system and one coherent application shell**, not as a collection of unrelated module UIs.

The canonical approach is:

1. Lock the **18 top-level sidebar domains**.
2. Treat those domains as business capabilities/workspaces.
3. Keep CRUD pages, detail pages, operational workspaces, and full-screen applications distinct.
4. Use **HeroUI/HeroUI Pro as the default component and interaction foundation**.
5. Extend the system through theme tokens, composition, and reusable primitives rather than arbitrary page-level styling.
6. Standardize Page Layout, tables, KPI groups, filters, actions, drawers, forms, timelines, toasts, empty states, error states, command center, and responsive behavior.
7. Make People 360, Activity, Documents, Permissions, Audit, and Collaboration platform capabilities that can be reused by many domains.
8. Treat Coach Studio as a distinct application mode/workspace rather than another ordinary dashboard page.
9. Treat Development, Health & Safeguarding, Communication, Marketing, Finance, Commerce, Competition, and Reports as complete domains with their own internal information architecture.
10. Keep Settings as a cross-platform control plane rather than allowing module-specific settings to become duplicated configuration pages.
11. Define routes and frontend packages from the same domain model as the sidebar.
12. Do not allow an individual implementation agent to invent a new pattern when an existing Academrix pattern or HeroUI primitive can be reused.

The supplied source establishes the HeroUI-first methodology, shared shell, page layout, tables, drawers, forms, status semantics, dashboard studio, and related UX rules. This plan consolidates those rules into an implementation-oriented architecture. fileciteturn1file0L15-L30

---

# 1. Canonical Information Architecture

## 1.1 Top-Level Navigation

The canonical Academrix Console sidebar contains exactly these 18 top-level sections:

1. Overview
2. Academy
3. People
4. Teams
5. Enrollment
6. Schedule
7. Attendance
8. Coach Studio
9. Development
10. Health & Safeguarding
11. Competition
12. Finance
13. Commerce
14. Front Desk
15. Communication
16. Marketing
17. Reports & Exports
18. Settings

These are the canonical business domains.

### 1. Overview

- Overview

### 2. Academy

- Organizations & branches
- Regions
- Seasons
- Sports & terminology
- Facilities & resources

### 3. People

- Athletes
- Families & guardians
- Staff
- Coaches
- Global ID links
- Documents & forms

### 4. Teams

- Teams
- Rosters
- Trials

### 5. Enrollment

- Registrations
- Waitlist
- Offers
- Leads (CRM)

### 6. Schedule

- Calendar
- Training
- Matches
- Private sessions
- Facility bookings

### 7. Attendance

- Registers
- Check-in & credentials
- Analytics

### 8. Coach Studio

- Boards, plans & lineups

### 9. Development

- Progress & skill cards
- Assessments
- Performance tests
- Team load
- Footbar suggestions
- Pathways & scouting
- Goals
- Drills & curriculum
- Awards & certificates

### 10. Health & Safeguarding

- Medical & clearances
- Incidents & injuries
- Safeguarding cases
- Staff credentials
- Consents
- Access log
- Emergency alerts
- Ratios & pickup

### 11. Competition

- Competitions
- Fixtures
- Standings

### 12. Finance

- Invoices
- Payments
- Memberships
- Membership plans
- Expenses
- Payroll
- Finance overview

### 13. Commerce

- Orders
- Refunds
- Returns
- Disputes
- Resolution cases
- Wallets
- Discounts & promo codes
- Payment plans

### 14. Front Desk

- Reception
- Visitors & day passes
- Approvals

### 15. Communication

- Announcements
- Messages
- Notification settings
- Delivery log

### 16. Marketing

- Campaigns
- Automations
- Audiences
- Templates
- Reports
- Settings

### 17. Reports & Exports

- Reports overview
- Report catalog
- Saved reports
- Scheduled reports
- Exports
- Report configuration where authorized

### 18. Settings

Settings is intentionally broader than the sidebar source's short label. It is the platform control plane described in later product requirements.

---

# 2. Domain Classification

Not every sidebar item behaves like a CRUD page.

Each navigation item must be classified as one of four types.

## 2.1 List / CRUD Domain

Examples:

- Athletes
- Guardians
- Staff
- Coaches
- Teams
- Registrations
- Invoices
- Orders
- Campaigns
- Templates
- Facilities

Default pattern:

`Page Header → KPI Group (optional) → Action Bar → Table/List → Drawer Detail`

---

## 2.2 Operational Workspace

Examples:

- Calendar
- Attendance registers
- Front Desk
- Competition operations
- Finance overview
- Marketing campaign builder

These need richer interaction models and should not be forced into ordinary CRUD tables.

---

## 2.3 Full Application / Focused Mode

Examples:

- Coach Studio
- Dashboard Studio
- potentially future advanced reporting/analytics workspaces

These should have their own application shell or focused mode while retaining Academrix identity and platform conventions.

---

## 2.4 Cross-Platform Control Plane

Examples:

- Settings
- Reports & Exports
- Global Activity
- Command Center
- Notifications
- Audit
- Developer tools

These should be treated as platform capabilities rather than ordinary business CRUD.

---

# 3. Application Shell

The Console uses one persistent shell.

## 3.1 Desktop Shell

Structure:

```text
┌─────────────────────────────────────────────────────────────┐
│ Global Header                                                │
├──────────────┬──────────────────────────────────────────────┤
│              │                                              │
│ Sidebar      │ Main Workspace                               │
│              │                                              │
│ 18 Domains   │ Page / Workspace                             │
│              │                                              │
│              │                                              │
└──────────────┴──────────────────────────────────────────────┘
```

The source explicitly establishes the application shell, sidebar behavior, header, responsive behavior, and contextual sidebars as shared platform concerns. fileciteturn1file0L55-L75

## 3.2 Sidebar Behavior

Support:

- expanded
- collapsed
- auto-collapse where appropriate
- persistent user preference
- mobile sheet/drawer
- active domain highlighting
- nested navigation
- keyboard navigation
- accessible labels/tooltips in collapsed state

The sidebar state is a **user preference**, not a page-level setting.

---

# 4. Global Header

The header is platform-wide.

Recommended structure:

```text
[Menu] [Breadcrumb / Context]
                    [Search / ⌘K] [Language] [Notifications] [Help] [Account]
```

## Header responsibilities

- global navigation
- command center
- global search
- language
- notifications
- contextual breadcrumbs
- help/documentation
- account access

### Important rule

**Language switching belongs in the global header, not inside the account menu.**

---

# 5. Global Preferences

Preferences should be persistent and user-specific.

Recommended preference model:

```ts
interface UserPreferences {
  appearance: 'light' | 'dark' | 'system'
  density: 'comfortable' | 'compact' | 'dense'
  sidebar: 'expanded' | 'collapsed' | 'auto'
  language: string
  digitFormat: string
  dateFormat: string
  timeFormat: string
  timezone: string
}
```

The source calls for global appearance, density, sidebar, language, digit/number format, date/time format, and timezone preferences. fileciteturn1file0L119-L154

---

# 6. Command Center

Academrix should have a global command center inspired by Raycast-style interaction but native to Academrix.

Primary shortcut:

- macOS: `⌘K`
- Windows/Linux: `Ctrl+K`

The command center should support:

- navigation
- global search
- entity search
- recent items
- commands
- contextual actions
- create actions
- settings
- help
- shortcuts

Every keyboard shortcut should use the HeroUI `Kbd` primitive.

The source explicitly defines the command center as a universal navigation/search/command surface. fileciteturn1file0L160-L199

---

# 7. Dashboard Studio

Dashboard Studio is a configurable workspace.

Capabilities:

- add widgets
- remove widgets
- reorder widgets
- resize widgets
- configure widget data
- save dashboard layouts
- contextual right-side configuration panel
- role-aware widget availability
- user-level and organization-level dashboards where appropriate

Architecture:

```text
Dashboard
 ├── Layout
 ├── Widget Registry
 ├── Widget Instance
 ├── Widget Configuration
 └── Persistence
```

Do not create custom one-off dashboards for every role.

Use a shared dashboard framework.

---

# 8. Standard Page Layout

Every ordinary CRUD/domain page should follow the same structure.

```text
Page
├── Header
│   ├── Title
│   ├── Subtitle
│   └── Page Actions
│
├── KPI Group (optional)
│
├── Action Bar
│   ├── Search
│   ├── Filters
│   ├── View controls
│   ├── Saved views
│   └── Bulk actions
│
└── Content
    ├── Table/List
    └── Pagination
```

The source defines this shared page layout and explicitly calls for consistent KPI groups, action bars, tables, filters, pagination, column customization, and density controls. fileciteturn1file0L328-L350

---

# 9. Standard Table System

All major tables should share one table implementation.

Capabilities:

- sorting
- search
- filters
- pagination
- page sizes: 10 / 20 / 50 / 100
- page navigation
- range display
- column visibility
- column reorder
- column resize
- density
- row selection
- bulk actions
- saved views
- responsive behavior
- loading state
- empty state
- error state

Recommended abstraction:

```tsx
<AcademrixDataTable
  columns={columns}
  data={data}
  filters={filters}
  pagination={pagination}
  selection={selection}
  density={density}
  columnState={columnState}
/>
```

Do not implement separate table behavior in each domain.

---

# 10. Action Architecture

Actions have three scopes.

## Page actions

Examples:

- Create
- Export
- Import
- Configure
- Publish

## Bulk actions

Examples:

- Archive selected
- Export selected
- Change status
- Assign
- Send message

## Row actions

Examples:

- View
- Edit
- Duplicate
- Archive
- Delete

Dangerous actions should be visually separated.

The source explicitly defines page, bulk, and row action separation. fileciteturn1file0L440-L476

---

# 11. Status and Semantic System

Do not use random colors.

Status semantics:

### Lifecycle

- Active
- Inactive
- Pending
- Suspended
- Archived
- Draft
- Published
- Processing
- Failed

### Eligibility

- Eligible
- Ineligible
- Partially eligible
- Unknown

### Attention

- Action required
- Review
- Warning
- Blocked

Status and eligibility are separate semantic dimensions.

Example:

```text
Athlete
Status: Active
Eligibility: Partially eligible
Attention: Medical clearance required
```

Sports-specific brand colors remain authoritative.

All colors should come from theme tokens.

---

# 12. HeroUI-First Design System

The rule is:

> If HeroUI/HeroUI Pro already provides the primitive or pattern, use it.

If a requirement is missing:

1. Search HeroUI/HeroUI Pro.
2. Check whether composition solves it.
3. Extend theme tokens if necessary.
4. Create a reusable Academrix primitive.
5. Use the primitive everywhere.

Never solve the same UI problem independently in different pages.

The supplied specification explicitly establishes this HeroUI-first approach and reusable-pattern rule. fileciteturn1file0L15-L30

---

# 13. Theme Architecture

Theme tokens should cover:

- colors
- semantic colors
- typography
- spacing
- radius
- shadows
- borders
- surfaces
- elevation
- focus states
- hover states
- selected states
- dark-mode surfaces
- component variants

Do not hard-code:

```css
#123456
```

inside domain pages when the value represents a design-system concern.

Use semantic tokens.

---

# 14. Radius and Density

Radius should be reviewed against Academrix branding.

Do not blindly accept framework defaults.

Density should support:

- comfortable
- compact
- dense

Density must apply consistently across:

- tables
- forms
- cards
- lists
- drawers
- navigation

---

# 15. Drawer Architecture

Drawers are a core Academrix interaction pattern.

Standard structure:

```text
Drawer
├── Header
│   ├── Back
│   ├── Title
│   ├── Context
│   └── Close
├── Subheader
│   ├── Tabs / Steps
├── Content
└── Footer
    ├── Secondary action
    └── Primary action
```

Widths:

- sm
- md
- lg
- xl
- full

Use drawers for contextual CRUD and detail workflows.

The source defines standardized drawer headers, tabs/steps, content, footer, width tokens, and drawer stacking. fileciteturn1file0L541-L624

---

# 16. Drawer Stack

Nested workflows should use a reusable `DrawerStack`.

Behavior:

- current drawer is interactive
- previous drawers remain visually available
- correct z-index/elevation
- backdrop behavior
- Escape handling
- browser/back behavior where appropriate
- unsaved-change confirmation
- return to previous drawer

Example:

```text
Athlete
  ↓
Edit Athlete
  ↓
Guardian
  ↓
Edit Guardian
```

Do not implement nested drawers ad hoc.

---

# 17. Import Architecture

Default import workflow:

```text
Upload
  ↓
Map
  ↓
Validate
  ↓
Confirm
  ↓
Complete
```

Default presentation:

**Drawer Stepper**

Full-page import is reserved for very large or complex operations.

The source explicitly defines this five-step import flow. fileciteturn1file0L630-L659

---

# 18. Forms

Use HeroUI Pro controls.

Rules:

- meaningful searchable selectors use ComboBox
- backend validation must be represented clearly
- errors must be actionable
- localized validation messages
- preserve user input
- show field-level and form-level errors
- use consistent required-field treatment
- use reusable form schemas

Recommended architecture:

```text
Form Definition
     ↓
Schema
     ↓
Renderer
     ↓
Validation
     ↓
Submission
     ↓
Server Errors
```

---

# 19. Documents

Documents are a reusable platform capability.

Supported operations:

- view
- upload
- edit metadata
- replace
- archive
- delete
- verify
- expire
- restore validity

Metadata:

- type
- name
- number
- issue date
- expiry date
- status

Replacing an expired/invalid document may restore a valid state after verification.

---

# 20. People 360 Architecture

Athlete, Guardian, Staff, and Coach profiles should share one conceptual People 360 framework.

Common architecture:

```text
Profile
├── Overview
├── Identity
├── Documents
├── Activity
├── Relationships
├── Timeline
└── Domain-specific sections
```

The source calls for common People 360 architecture and detailed Athlete/Guardian/Staff/Coach experiences. fileciteturn1file0L701-L823

---

# 21. Athlete 360

Athlete profile should include:

- photo
- cover/banner
- global ID
- status
- team
- age/category
- guardians
- documents
- consents
- enrollment
- transfers
- goals
- billing
- attendance
- performance
- development
- health where authorized
- history
- timeline
- activity

Avoid making profile tabs correspond to arbitrary backend tables.

The profile should represent the athlete as a business entity.

---

# 22. Guardian Architecture

Relationships must be explicit.

Examples:

- Mother
- Father
- Primary Guardian
- Emergency Contact

Never show:

- Guardian 1
- Guardian 2

unless there is no meaningful relationship available.

---

# 23. Staff 360

Staff profile:

- profile
- credentials
- certificates
- experience
- CV
- passport
- visa
- expiry
- expenses
- payroll
- salary
- insurance
- flights
- benefits
- compensation
- activity
- timeline
- audit

---

# 24. Coach 360

Coach profile:

- profile
- teams
- matches
- schedule
- sessions
- KPIs
- performance
- achievements
- milestones
- attendance
- player outcomes
- career timeline
- documents
- certifications
- experience

---

# 25. Activity as a Platform Capability

Activity should become a reusable platform primitive.

Instead of opening a new Notes drawer every time, provide:

```text
Activity
├── Timeline
├── Notes
├── Comments
├── Mentions
├── Attachments
└── System events
```

This should work across entities.

Example:

```text
Athlete → Activity
Team → Activity
Campaign → Activity
Invoice → Activity
Safeguarding Case → Activity
Coach Studio Document → Activity
```

Collaboration should be platform-wide rather than reinvented by individual modules.

---

# 26. Development Domain

Development is a first-class domain, not an extension of the athlete card.

Recommended IA:

```text
Development
├── Overview
├── Assessments
├── Skills
├── Progress
├── Performance Tests
├── Team Load
├── Pathways & Scouting
├── Goals
├── Drills & Curriculum
└── Awards & Certificates
```

The supplied requirements explicitly call for Development to become a first-class domain with visual KPIs, assessments, skills, progress, goals, pathways, scouting, and history. fileciteturn1file0L1313-L1347

---

# 27. Development Overview

Use:

- development KPI
- technical trend
- tactical trend
- physical trend
- mental trend
- attendance
- assessment completion
- goal completion
- development velocity
- trend charts
- strengths
- opportunities
- recent assessments

Avoid a dashboard that only says:

> Excellent in X.

Development should show direction and evidence.

---

# 28. Assessments

Assessment workflow:

```text
Assessment
├── Overview
├── Scores
├── Categories
├── Assessor
├── Current vs Previous
├── Current vs Target
├── Recommendations
└── History
```

---

# 29. Skills

Structure skills into:

- Technical
- Tactical
- Physical
- Mental

Each skill should support:

- current
- previous
- target
- trend
- history
- comments

---

# 30. Progress

Progress should communicate direction.

Use:

- arrows
- trends
- baseline
- target
- current
- change
- time-series visualization

Avoid static percentages without context.

---

# 31. Team Load and External Data

Team Load must be provider-neutral.

Do not architect the feature as:

> Footbar is the Team Load system.

Instead:

```text
Performance Data
├── Manual
├── Footbar
├── Future Devices
├── Future Wearables
└── Other Integrations
```

Footbar is an integration/provider.

---

# 32. Pathways & Scouting

Support:

- recommendations
- scouting
- promotion candidates
- potential
- history
- review
- approval
- dismissal
- confidence
- explanation

AI recommendations should explain why the recommendation exists.

---

# 33. Goals

Goal model:

```text
Goal
├── Category
├── Baseline
├── Target
├── Current
├── Progress
├── Due date
├── Owner
├── Status
├── Milestones
└── Activity
```

---

# 34. Drills, Curriculum, and Coach Studio

These are separate concepts.

### Drill Library

Reusable content.

### Curriculum

Structured programming.

### Coach Studio

Creation/editing environment.

Do not duplicate Coach Studio inside Development.

---

# 35. Awards and Certificates

Awards and certificates are separate concepts.

Examples:

Awards:

- Player of the Month
- Most Improved
- Best Teammate
- Achievement Award

Certificates:

- Completion
- Participation
- Program completion
- Course/training completion

Model:

```text
Recognition
├── Type
├── Recipient
├── Achievement
├── Date
├── Issuer
├── Template
└── Reason
```

---

# 36. Health & Safeguarding

This is a protected domain.

Recommended IA:

```text
Health & Safeguarding
├── Medical & Clearances
├── Incidents & Injuries
├── Safeguarding Cases
├── Staff Credentials
├── Consents
├── Access Log
├── Emergency Alerts
└── Ratios & Pickup
```

Sensitive information requires:

- permissions
- audit
- explicit access controls
- appropriate visibility
- secure attachments
- access logging

---

# 37. Medical

Medical profile should support:

- conditions
- allergies
- medications
- clearances
- assessments
- injuries
- recovery
- history

Medical data must never be exposed merely because the viewer can access the athlete profile.

---

# 38. Injuries

Lifecycle:

```text
Injury
├── Details
├── Body location
├── Severity
├── Date
├── Cause
├── Media
├── Diagnosis
├── Treatment
├── Restrictions
├── Recovery
├── Progress
├── Clearance
└── Timeline
```

---

# 39. Safeguarding

Safeguarding case model:

- case ID
- subject
- reporter
- date
- severity
- category
- assigned officer
- status
- actions
- notes
- attachments
- timeline
- resolution

Strict permission and audit controls are mandatory.

---

# 40. Staff Credentials

Credential model:

- type
- number
- issue date
- expiry
- status
- document
- verification
- renewal

Statuses:

- valid
- expiring
- expired
- pending
- rejected

Expiry should produce proactive alerts.

---

# 41. Consent

Consent model:

```text
Consent
├── Type
├── Subject
├── Granted By
├── Date
├── Version
├── Expiry
├── Status
├── Evidence
└── Access Log
```

Access logs should communicate:

- who
- when
- why
- what was accessed

not merely:

> viewed

---

# 42. Emergency Alerts

Model:

- severity
- audience
- location
- message
- sender
- time
- delivery status
- acknowledgement
- history

---

# 43. Ratios & Pickup

Should support:

- designated lead
- rota
- supervisor ratio
- upcoming session
- pickup policy
- recent pickups
- age/expiry information
- scalable table/list architecture

Do not place hundreds or thousands of pickup records inline in a dashboard.

---

# 44. Competition

Competition is a complete domain.

Recommended IA:

```text
Competition
├── Competitions
├── Fixtures
├── Standings
└── Competition analytics/history
```

Future expansion:

- teams
- venues
- officials
- statistics
- results
- historical seasons

---

# 45. Finance

Finance should be structured around financial operations.

```text
Finance
├── Overview
├── Invoices
├── Payments
├── Memberships
├── Membership Plans
├── Expenses
└── Payroll
```

Finance Overview should be the first entry and should provide extensive KPIs and financial reports, or route users naturally into Reports for advanced analytics.

Invoice requirements:

- view
- English PDF
- Arabic PDF
- correct invoice entity
- payment route
- status
- activity

Expenses should support file dropzones.

Payroll should become a real staff payroll system rather than a placeholder.

---

# 46. Commerce

Commerce:

```text
Commerce
├── Orders
├── Refunds
├── Returns
├── Disputes
├── Resolution Cases
├── Wallets
├── Discounts & Promo Codes
└── Payment Plans
```

Order detail drawer should be wider and support:

- product image
- variants
- quantities
- pricing
- customer
- payment
- fulfillment
- activity

---

# 47. Wallet Architecture

Separate wallet concepts.

### Customer wallet

- parent wallet
- athlete wallet
- balance
- transactions
- credits
- deductions

### Merchant wallet

- academy funds
- collected payments
- settlements
- payouts
- balances

Do not make “Wallet” a vague single object.

---

# 48. Payments and Academrix Pay

Payments should be provider-neutral.

Potential architecture:

```text
Payment
   ↓
Payment Provider
   ↓
Integration
```

Academrix Pay can become the first-party merchant/payment layer while external payment methods/providers remain integrations.

---

# 49. Discounts, Promotions, Coupons

Coupons should be applicable to business objects such as:

- sessions
- products
- memberships
- registrations
- packages
- payment plans

The discount engine should not be hard-coded to one commerce flow.

---

# 50. Front Desk

Front Desk is an operational POS-like workspace.

Recommended IA:

```text
Front Desk
├── Reception
├── Visitors & Day Passes
└── Approvals
```

Reception should support:

- check-in
- check-out
- new booking
- member search
- QR scan
- reservation lookup
- cashier open/close
- cash handling
- payments
- receipts
- daily transactions

This should feel operational rather than like a normal CRUD page.

---

# 51. Communication

Communication should be a first-class system.

```text
Communication
├── Announcements
├── Messages
├── Notification Settings
└── Delivery Log
```

Messaging should be designed as a proper internal messaging platform with:

- conversations
- typing indicators
- read/seen state
- real-time delivery
- sockets/realtime
- attachments
- mentions
- search
- activity

The backend implementation can be evaluated independently, but the frontend architecture should remain provider-neutral.

---

# 52. Notification System

Notification templates need their own scalable management experience.

Support:

- SMS
- Email
- Push
- In-app

Avoid a 1,000-template scrolling page.

Use:

- search
- filters
- categories
- channels
- statuses
- pagination
- folders/tags where useful
- versioning
- preview

Global notification behavior belongs in Settings.

Templates belong in the communication/template management area.

---

# 53. Marketing

Marketing:

```text
Marketing
├── Campaigns
├── Automations
├── Audiences
├── Templates
├── Reports
└── Settings
```

Campaign workflow:

```text
Draft
  ↓
Audience
  ↓
Channel
  ↓
Language
  ↓
Content
  ↓
Validation
  ↓
Schedule
  ↓
Send
  ↓
Delivery
  ↓
Analytics
```

Campaigns must support:

- save draft
- schedule
- audience selection
- opt-in validation
- personalization
- multi-language
- multiple channels
- delivery analytics

Variables should include examples such as:

- first name
- academy name
- team name

---

# 54. Marketing Templates

Email:

- React Email can be used as the rendering technology.
- Do not store executable React components in the database.
- Store a versioned template/schema/source representation.
- Render to HTML.
- Optionally cache compiled HTML.

Preview:

- mobile
- desktop

SMS:

- plain text

In-app:

- structured content model

---

# 55. Marketing Settings

Marketing settings should not duplicate global configuration.

Examples:

- reply-to
- consent
- sending limits
- SMS provider

Provider configuration belongs in:

**Settings → Integrations / Communication Providers**

The Marketing area consumes configured providers.

---

# 56. Reports & Exports

Reports should be a first-class top-level domain.

Recommended IA:

```text
Reports & Exports
├── Overview
├── Report Catalog
├── Saved Reports
├── Scheduled Reports
└── Exports
```

Every major domain should expose relevant reports.

Examples:

- Attendance reports
- Financial reports
- Enrollment reports
- Development reports
- Competition reports
- Marketing reports
- Communication reports
- Operations reports

Avoid hiding all reporting inside individual modules.

---

# 57. Settings — Control Plane

Settings requires a full architecture rather than a long list of unrelated pages.

Recommended top-level groups:

```text
Settings
├── Organization & Business
├── Academy
├── Branding
├── Users & Access
├── Subscription & Billing
├── Domains & Workspace
├── Security
├── Audit
├── Developer Tools
├── Data & Privacy
├── Integrations & Apps
├── Regions & Localization
├── General
├── Seasons & Registration
├── Payments
├── Wallets
├── Invoicing & Tax
├── Memberships & Discounts
├── Referrals
├── Notifications
├── Safeguarding
├── Locations & Facilities
├── Calendar & Sync
└── Website & CMS
```

---

# 58. Organization / Business Entity

Business entity should support:

- legal name
- CR/registration number
- country
- legal type
- registration address
- VAT/tax details
- bank/IBAN information
- uploaded legal documents
- verification

Invoice entity belongs here rather than being duplicated elsewhere.

---

# 59. Academy

Academy is the central academy identity across branches.

Do not duplicate branch-specific data in the academy entity.

Hierarchy:

```text
Organization
  ↓
Academy
  ↓
Branch
  ↓
Facility
  ↓
Sport
  ↓
Team
  ↓
Age Group
```

---

# 60. Branding

Branding should be a complete experience.

Capabilities:

- logo dropzone
- favicon
- primary colors
- secondary colors
- typography where supported
- email branding
- PDF branding
- portal branding
- live preview
- instant apply

Use theme tokens rather than custom page CSS.

---

# 61. Users & Access

Users and access should support:

- pagination
- roles
- permissions
- invitations
- access state
- sessions
- groups where needed
- audit
- impersonation only where securely supported

---

# 62. Subscription & Billing

Merge plans and billing into a coherent subscription management area.

Support:

- current plan
- upgrade
- downgrade
- usage
- next billing
- invoices
- payment method
- billing history

---

# 63. Domains & Workspace

Support:

- default subdomain
- custom domain
- CNAME
- verification
- workspace settings
- domain status

---

# 64. Security

Security should support:

- 2FA
- password controls
- sessions
- session revocation
- security events
- login history
- trusted devices where applicable

---

# 65. Audit

Audit should have:

- searchable event list
- filters
- actor
- timestamp
- entity
- action
- reason/context
- before/after where authorized

Raw event inspection should use a HeroUI Code-style viewer.

---

# 66. Developer Tools

Developer tools can expose a raw JSON/entity inspector.

Conceptually similar to:

```text
Record
├── Overview
├── Activity
├── JSON
└── Audit
```

The raw representation should be read-only unless an explicitly authorized developer operation is implemented.

---

# 67. Integrations & App Directory

This should be a full integration/app directory.

Cards can show:

- logo
- provider
- category
- status
- install
- configure
- documentation
- permissions

After enabling an integration, its capabilities should become available in the relevant domain.

Example:

```text
Settings → Integrations → Unifonic → Enable
                                     ↓
Communication → SMS Provider → Unifonic
```

The domain should not be hard-coded to one provider.

---

# 68. Website / Tenant CMS

Tenant website management is more than generic CMS.

Each academy website should be resolved from tenant/domain configuration.

Configuration includes:

- logo
- colors
- navigation
- menu
- footer
- sections
- SEO
- OG image
- title
- content
- policies
- page templates

Recommended architecture:

```text
Tenant Website
├── Site Configuration
├── Theme
├── Navigation
├── Pages
├── Page Templates
├── Sections
├── SEO
├── Policies
└── Publishing
```

Avoid a raw HTML/WordPress-style architecture.

A schema-driven page model is preferred when the primary requirement is controlled tenant-specific site building.

---

# 69. Calendar & Sync

Calendar settings should become a real configuration area.

Support:

- calendar providers
- sync direction
- connected calendars
- event mapping
- availability
- conflict behavior
- sync status
- reconnect
- disconnect

---

# 70. Coach Studio

Coach Studio is a **distinct application mode**.

Entering Studio should:

- collapse the main application sidebar
- activate Studio shell
- show Studio header
- show Studio toolbar
- expose right Context Panel

Context Panel:

```text
Properties
Formation
Layers
Board
Comments
Inspector
```

Studio is not merely a dashboard page.

---

# 71. Studio Document Model

Canonical model:

```text
StudioDocument
├── metadata
├── board
├── objects
├── players
├── formations
├── steps
├── animations
├── annotations
├── comments
├── collaborators
└── history
```

Operations:

```text
create
update
move
delete
reorder
transform
annotate
```

The operation/event layer should power:

- undo/redo
- collaboration
- history
- AI
- conflict resolution
- replay

---

# 72. Studio Tools

Core tools:

- select
- move
- draw
- arrow
- line
- zone
- text
- player
- ball
- cone
- marker
- measure

Formation is a first-class object.

---

# 73. Studio Timeline

Steps should represent executable drill states.

Avoid treating steps as static duplicated boards.

Use:

```text
Step 1 → Transition → Step 2 → Transition → Step 3
```

Timeline/playback:

- play
- pause
- previous
- next
- state transition
- animated player movement
- animated ball movement

---

# 74. Studio Collaboration

Collaboration is platform-wide.

Studio-specific capabilities:

- live cursors
- comments
- mentions
- activity
- conflict detection
- conflict resolution
- override
- presence

---

# 75. Studio Contextual Menus

Use contextual application menus.

Do not depend on the browser's default right-click menu.

Menus should be:

- context-aware
- object-aware
- permission-aware
- keyboard accessible

---

# 76. Studio Export

Initial:

- PDF
- PNG
- SVG

Future:

- MP4
- GIF

Modes:

- Normal
- Focus
- Presentation

---

# 77. Studio AI

AI should operate on the structured Studio model, not generate screenshots/images.

Examples:

- Create a 4-step attacking drill.
- Move the winger 15m wider.
- Change formation.
- Create the next step.
- Replace player X with player Y.

AI mutations should be:

```text
AI Proposal
   ↓
Preview
   ↓
Apply / Reject
```

Architecture must support this from day one even if AI arrives later.

---

# 78. User Journey Engine

Separate:

### UI tour

Simple onboarding/highlight experience.

### Business journey

A structured workflow.

Journey model:

```text
Journey
├── Definition
├── Steps
├── Conditions
├── Progress
├── Completion
├── Resume
├── Context
└── Analytics
```

Step types:

- navigate
- open drawer
- click
- fill
- wait
- validate
- show information
- complete task

Use a mature onboarding library for simple tours if desired, but maintain an Academrix Journey layer for actual business workflows.

---

# 79. OCR / Intelligent Document Processing

OCR should be a reusable platform service.

Supported document classes can include:

- passport
- ID
- certificate
- visa
- invoice
- receipt
- license
- medical document

Flow:

```text
Upload
 ↓
OCR
 ↓
Extract fields
 ↓
Confidence
 ↓
User review
 ↓
Confirm
 ↓
Persist
```

Never blindly trust OCR output.

---

# 80. Real-Time Architecture

Real-time UI must be backend-event driven.

Do not use fake animation to simulate live state.

Potential platform events:

```text
EntityCreated
EntityUpdated
EntityDeleted
AttendanceCheckedIn
MessageReceived
CampaignSent
PaymentCaptured
CommentAdded
StudioOperationApplied
```

Frontend should consume normalized events through a common realtime layer.

---

# 81. Dark Mode

Dark mode must have deliberate surface hierarchy:

```text
background
surface
elevated
card
border
hover
selected
```

Do not simply invert colors.

All surfaces should use theme tokens.

---

# 82. Toasts

Keep HeroUI toast architecture.

Improve through:

- semantic variants
- theme
- consistent messaging
- action buttons where appropriate
- duration policy
- stacking
- accessibility

Do not introduce an unrelated toast library merely because a page needs a different appearance.

---

# 83. Empty States

Empty states should be contextual.

Each should explain:

1. what is empty
2. why it may be empty
3. what the user can do

Example:

```text
No teams yet

Create your first team to start managing rosters,
sessions, attendance, and development.

[Create team]
```

---

# 84. Error States

Errors should be actionable.

Categories:

- validation
- permission
- network
- conflict
- server
- not found
- expired session
- integration failure

Avoid generic:

> Something went wrong.

when a useful explanation/action exists.

---

# 85. Responsive / Mobile

Mobile should not be a scaled desktop.

Rules:

- sidebar becomes sheet
- filters become mobile sheet
- drawers become full-screen sheets where appropriate
- tables become responsive list/card representations when necessary
- action bars collapse intelligently
- sticky primary actions where needed
- command center remains accessible

The source explicitly treats mobile behavior as part of the shared application shell. fileciteturn1file0L81-L95

---

# 86. Recommended Frontend Monorepo Structure

The frontend should be organized around platform primitives and business domains.

Recommended:

```text
apps/
  console/
    src/
      main.tsx
      app/
        app.tsx
        providers/
        router/
        shell/
        routes/

packages/
  ui/
  theme/
  icons/
  tables/
  forms/
  drawers/
  activity/
  documents/
  command-center/
  dashboards/
  charts/
  notifications/
  realtime/
  permissions/
  i18n/
  localization/
  journeys/
  studio/
  api-client/
  contracts/

  domains/
    overview/
    academy/
    people/
    teams/
    enrollment/
    schedule/
    attendance/
    coach-studio/
    development/
    health/
    competition/
    finance/
    commerce/
    front-desk/
    communication/
    marketing/
    reports/
    settings/
```

The exact package boundaries can evolve, but the principle is:

**platform capabilities are reusable packages; business domains compose them.**

---

# 87. Domain Package Structure

A domain should follow a consistent structure.

Example:

```text
packages/domains/people/

src/
  index.ts
  routes/
  pages/
  components/
  features/
  hooks/
  schemas/
  api/
  models/
  permissions/
  config/
```

For a larger domain:

```text
people/
  src/
    index.ts

    modules/
      athletes/
      guardians/
      staff/
      coaches/
      global-id/
      documents/

    shared/
      people-table/
      person-header/
      person-activity/
      person-documents/
```

Avoid deep abstraction for tiny features.

---

# 88. Route Architecture

Routes should mirror the business IA.

Example:

```text
/overview

/academy
/academy/organizations
/academy/regions
/academy/seasons
/academy/sports
/academy/facilities

/people
/people/athletes
/people/guardians
/people/staff
/people/coaches
/people/global-id
/people/documents

/teams
/teams
/teams/rosters
/teams/trials

/enrollment
/enrollment/registrations
/enrollment/waitlist
/enrollment/offers
/enrollment/leads

/schedule
/schedule/calendar
/schedule/training
/schedule/matches
/schedule/private-sessions
/schedule/facility-bookings
```

Continue the same pattern for all 18 domains.

Route names should remain stable even if UI composition changes.

---

# 89. Drawer Routes vs Full Routes

Use full routes when:

- page is bookmarkable
- deep linking is useful
- workspace is substantial
- user spends significant time there
- browser history matters

Use drawers when:

- action is contextual
- user should return to the current list
- CRUD is relatively focused
- relationship/context should remain visible

Example:

```text
/people/athletes
        ↓
[drawer] athlete detail
        ↓
[drawer] edit athlete
```

But a complex Athlete 360 workspace may also deserve:

```text
/people/athletes/:athleteId
```

The drawer and full route should use the same underlying components/data model.

---

# 90. Domain-to-Platform Capability Matrix

| Capability | Reused By |
|---|---|
| Data Table | Almost every CRUD domain |
| Page Layout | Almost every domain |
| Drawer Stack | People, Academy, Teams, Finance, Commerce, Marketing |
| Activity | People, Teams, Finance, Commerce, Marketing, Safeguarding, Studio |
| Documents | People, Health, Staff, Settings |
| Command Center | Platform-wide |
| Dashboard Studio | Overview, domain dashboards |
| Forms | Platform-wide |
| Permissions | Platform-wide |
| Audit | Platform-wide |
| Realtime | Messaging, Attendance, Studio, Notifications, Operations |
| Notifications | Communication, Marketing, Finance, Health |
| OCR | Documents, Finance, People, Health |
| Journey Engine | Enrollment, onboarding, operations, business workflows |
| Integration Framework | Communication, Payments, Performance, Calendar, CRM |
| Reporting | Every major domain |

---

# 91. Permissions Architecture

Permissions should be domain/action based.

Conceptually:

```text
domain.resource.action
```

Examples:

```text
people.athletes.read
people.athletes.create
people.athletes.update
people.athletes.archive

health.medical.read
health.medical.update

safeguarding.cases.read
safeguarding.cases.assign

finance.payments.refund

marketing.campaigns.publish

studio.documents.edit
studio.documents.export
```

Sensitive domains require additional policies.

---

# 92. Navigation and Permissions

The sidebar should be permission-aware.

Rules:

- hide unavailable domains when appropriate
- distinguish inaccessible from empty
- never rely on UI hiding as security
- backend remains authoritative
- feature flags may further constrain navigation

---

# 93. Search Architecture

Search should operate at three levels:

### Command Center

Commands/navigation.

### Global Search

Cross-domain entities.

### Local Search

Current domain/page.

Example:

```text
⌘K
  ├── Go to Athletes
  ├── Search athlete
  ├── Create athlete
  ├── Open recent athlete
  └── Settings
```

---

# 94. Saved Views

Tables should support saved views where useful.

A saved view can contain:

```ts
interface SavedView {
  filters: FilterState
  sort: SortState
  columns: ColumnState
  density: Density
}
```

Views can be:

- personal
- shared
- default

Permissions should govern shared/default views.

---

# 95. Data and API Boundary

Frontend domains should not know implementation-specific backend details.

Use contracts:

```text
UI
 ↓
Domain API
 ↓
Platform API Client
 ↓
Backend
```

Do not scatter direct fetch calls throughout components.

---

# 96. Loading Architecture

Standardize:

- skeletons
- optimistic states
- disabled states
- progressive loading
- empty states
- error boundaries

Do not create a unique spinner treatment for every module.

---

# 97. Performance

The source explicitly identifies performance as a platform concern. fileciteturn1file0L291-L324

Priorities:

- route-level code splitting
- domain-level lazy loading
- virtualized large tables
- query caching
- pagination
- debounced search
- optimistic updates where safe
- image optimization
- bundle analysis
- avoid loading Studio dependencies in normal Console pages

Coach Studio should be aggressively isolated because its editor/runtime dependencies can be heavy.

---

# 98. Implementation Governance

This is the most important rule for multi-agent development.

## Agents must not invent UI patterns.

Before implementing a new feature, the agent must answer:

1. Is there already a component for this?
2. Is there a HeroUI/HeroUI Pro primitive?
3. Is there an Academrix shared pattern?
4. Can the feature compose existing primitives?
5. If not, should a reusable primitive be added?

Only after answering those questions may a new component be introduced.

---

# 99. Definition of Done for Frontend Features

A feature is not complete when the screen renders.

It must include:

- route
- permissions
- loading state
- empty state
- error state
- responsive behavior
- accessibility
- theme compatibility
- dark mode
- keyboard interaction
- localization readiness
- API boundary
- activity/audit where relevant
- reusable components
- tests where appropriate

---

# 100. Design Review Checklist

Before merging any new screen:

### Architecture

- [ ] Correct domain
- [ ] Correct route
- [ ] Correct workspace/page classification
- [ ] Correct permission boundary

### UI

- [ ] HeroUI/HeroUI Pro used
- [ ] Existing primitive reused
- [ ] Shared Page Layout used
- [ ] Shared table used where appropriate
- [ ] Shared drawer used where appropriate
- [ ] Theme tokens used
- [ ] No arbitrary colors

### UX

- [ ] Loading state
- [ ] Empty state
- [ ] Error state
- [ ] Confirmation for destructive actions
- [ ] Keyboard support
- [ ] Mobile behavior
- [ ] Dark mode

### Data

- [ ] API contract
- [ ] Validation
- [ ] Backend errors
- [ ] Pagination
- [ ] Search/filter state
- [ ] Optimistic update policy where relevant

---

# 101. Implementation Phases

## Phase 1 — Foundation

Build and lock:

- App shell
- Sidebar
- Header
- Theme
- Preferences
- Command Center
- Routing
- Permissions
- Page Layout
- Data Table
- Action Bar
- Drawer
- Drawer Stack
- Forms
- Toasts
- Empty/Error states

Do not build 18 domains before the foundation is stable.

---

## Phase 2 — Core Academy Operations

Implement:

- Overview
- Academy
- People
- Teams
- Enrollment
- Schedule
- Attendance

These establish the dominant CRUD and operational patterns.

---

## Phase 3 — Coach and Athlete Operations

Implement:

- Coach Studio foundation
- Development
- Health & Safeguarding
- Competition

These require richer workflows and stronger permission models.

---

## Phase 4 — Financial and Commercial Operations

Implement:

- Finance
- Commerce
- Front Desk

These establish transaction-oriented workflows.

---

## Phase 5 — Communication and Growth

Implement:

- Communication
- Marketing
- notification templates
- messaging
- campaigns
- automations
- audiences

---

## Phase 6 — Intelligence and Control Plane

Implement:

- Reports & Exports
- Settings
- Integrations
- Audit
- Developer Tools
- OCR
- Journeys
- advanced analytics

---

# 102. Suggested Build Order Within Each Domain

For each domain:

```text
1. IA
2. Routes
3. Domain contracts
4. Permissions
5. List/table
6. Filters/search
7. Detail
8. Create/edit drawer
9. Activity
10. Documents
11. Bulk actions
12. Import/export
13. Reports
14. Empty/error/loading states
15. Mobile
16. Dark mode
17. Tests
```

Not every domain requires every step, but this should be the default checklist.

---

# 103. What Should NOT Happen

Do not:

- create a new table implementation per domain
- create a new drawer implementation per module
- create arbitrary color systems
- create page-specific button styles
- duplicate settings
- duplicate notification providers
- duplicate wallet concepts
- make Footbar the Team Load architecture
- make Coach Studio a Development page
- make Development an athlete-card tab
- put every report inside every module
- create separate messaging implementations
- use fake real-time animations
- store executable React components as email templates
- trust OCR blindly
- expose medical/safeguarding data through ordinary profile permissions
- create browser-default context menus in Studio
- let every agent define its own design language

---

# 104. Canonical Mental Model

Academrix should be understood as:

```text
ACADEMIX CONSOLE
│
├── PLATFORM
│   ├── Shell
│   ├── Theme
│   ├── Navigation
│   ├── Search
│   ├── Permissions
│   ├── Activity
│   ├── Audit
│   ├── Notifications
│   ├── Realtime
│   ├── Documents
│   ├── Integrations
│   ├── Journeys
│   └── Reporting
│
├── BUSINESS DOMAINS
│   ├── Overview
│   ├── Academy
│   ├── People
│   ├── Teams
│   ├── Enrollment
│   ├── Schedule
│   ├── Attendance
│   ├── Coach Studio
│   ├── Development
│   ├── Health & Safeguarding
│   ├── Competition
│   ├── Finance
│   ├── Commerce
│   ├── Front Desk
│   ├── Communication
│   ├── Marketing
│   ├── Reports & Exports
│   └── Settings
│
└── SHARED UX PRIMITIVES
    ├── Page Layout
    ├── KPI Group
    ├── Action Bar
    ├── Data Table
    ├── Drawer
    ├── Drawer Stack
    ├── Forms
    ├── Timeline
    ├── Activity
    ├── Documents
    ├── Status
    ├── Toast
    ├── Empty State
    └── Error State
```

---

# 105. Final IA Rule

The 18 top-level sections are the **canonical business navigation**.

The implementation should not mirror database tables blindly.

The UI should organize around **business concepts and user workflows**.

For example:

```text
Database
├── athlete
├── assessment
├── goal
├── attendance
├── injury
├── invoice
└── payment
```

does not mean the sidebar should become:

```text
Athlete
Assessment
Goal
Attendance
Injury
Invoice
Payment
```

Instead, the business IA groups them:

```text
People
Development
Attendance
Health & Safeguarding
Finance
```

This is the core principle that keeps Academrix understandable as the platform grows.

---

# 106. Final Engineering Principle

The system should be **domain-modular but UX-unified**.

That means:

```text
Different domains
        ↓
Shared platform contracts
        ↓
Shared design primitives
        ↓
Shared interaction patterns
        ↓
One coherent Academrix experience
```

Not:

```text
18 domains
+
18 agent implementations
+
18 design systems
=
inconsistent product
```

The goal is not simply to implement 18 sidebar sections.

The goal is to build **one enterprise operating system for academies**, where every module feels like it belongs to the same product.

---

# 107. Source / Authority Note

The supplied Academrix Console UX & Design System Enhancement Specification is the primary source for the existing HeroUI-first design-system methodology, shared shell, mobile behavior, command center, Dashboard Studio, Page Layout, KPI groups, tables, actions, status semantics, drawer system, import workflow, People 360 patterns, forms, Academy/Facility/Season architecture, Front Desk, dark mode, toasts, and related UX rules.

This document adds an implementation-oriented architecture around that source. Where this plan makes a recommendation beyond the explicit source structure, it is intentionally framed as a recommended architecture rather than silently presented as existing product behavior.

The governing rule remains:

> Reuse existing design-system primitives and patterns first. If a capability is missing, extend the shared system instead of creating a page-specific solution.

