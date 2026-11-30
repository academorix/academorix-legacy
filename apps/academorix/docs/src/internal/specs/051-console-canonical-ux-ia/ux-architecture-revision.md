# Academrix Console — UX Architecture Revision
## Development, Communications, Settings & Advanced Operations

This revision extends the Academrix Console UX specification and resolves additional information-architecture, domain, workflow, and interaction issues discovered during the frontend review.

The objective is to eliminate ambiguous navigation, duplicated concepts, placeholder experiences, and screen-specific patterns while preserving the HeroUI / HeroUI Pro foundation established by the core specification.

---

# 1. Development Must Become a First-Class Domain

The current Development experience is too fragmented.

Progress, skills, assessments, goals, pathways, scouting, drills, and development recommendations should not appear as unrelated cards or redirect users into unrelated tabs.

Development should become a coherent Athlete Development workspace.

```text
Athlete
└── Development
    ├── Overview
    ├── Assessments
    ├── Skills
    ├── Progress
    ├── Goals
    ├── Pathways
    ├── Scouting
    ├── Recommendations
    └── Development History
```

The current implementation must not reference a nonexistent "Card" tab.

---

# 2. Development Overview

Development Overview should communicate the athlete's development trajectory rather than simply displaying labels such as:

> Excellent in X  
> Excellent in Y

The overview should contain:

### Development KPIs

Examples:

- Overall development score
- Technical score
- Tactical score
- Physical score
- Mental score
- Attendance
- Assessment completion
- Goal completion
- Development velocity

### Trends

Show changes over time:

```text
Technical
78 → 81 → 84

Physical
72 → 75 → 79
```

Use charts and sparklines where meaningful.

### Strengths

```text
Top strengths
• Ball control
• Passing
• Decision making
```

### Development opportunities

```text
Focus areas
• Weak-foot usage
• Defensive positioning
• Acceleration
```

### Recent assessment

Show:

- Assessment date
- Assessor
- Overall result
- Key changes
- Recommendations

The page should be visually analytical, not just a collection of cards.

---

# 3. Assessments

Assessment should be a complete workflow.

```text
Assessment
├── Overview
├── Scores
├── Categories
├── Assessor
├── Comparison
├── Recommendations
└── History
```

Support comparison between:

```text
Current
vs
Previous
vs
Target
```

Visualizations should clearly communicate improvement or decline.

---

# 4. Skills

Skills should be treated as a structured development model.

For example:

```text
Technical
├── Passing
├── Dribbling
├── Shooting
├── Ball Control
└── First Touch

Tactical
├── Positioning
├── Decision Making
└── Game Awareness

Physical
├── Speed
├── Agility
├── Strength
└── Endurance

Mental
├── Discipline
├── Confidence
└── Leadership
```

Each skill can expose:

- Current level
- Previous level
- Target
- Trend
- Assessment history
- Coach comments

---

# 5. Development Progress

Progress should use directional visualization.

Examples:

- Arrow up/down
- Trend line
- Progress toward target
- Percentage change
- Current vs baseline
- Current vs expected

Avoid using only a generic "Excellent" label.

A coach should immediately understand:

> Where was the athlete?
> Where are they now?
> Where are they expected to be?
> Are they improving fast enough?

---

# 6. Team Load & External Devices

Team Load should not become permanently coupled to one specific device or provider.

If Foodbar currently provides the available data, treat it as an integration source rather than defining the entire feature around Foodbar.

```text
Performance Data
├── Team Load
├── Player Load
├── Training Load
├── Recovery
├── Wellness
└── External Integrations
```

Foodbar should be represented as an integration/provider.

Future devices should be able to contribute data through the same normalized data model.

```text
Foodbar
Garmin
Catapult
Other Device
      ↓
Performance Data Layer
      ↓
Academrix
```

Do not create a Foodbar-specific architecture.

---

# 7. Foodbar

Foodbar should not automatically become a permanent top-level navigation item.

Instead:

```text
Settings / Integrations
└── Performance Integrations
    └── Foodbar
```

If Foodbar eventually becomes a major operational workspace, it can be promoted into the main navigation.

Until then, it should remain an integration.

---

# 8. Pathways & Scouting

The current "advanced squad recommendation / promote" presentation is too ambiguous.

Create a structured talent-development workspace:

```text
Pathways & Scouting
├── Pathways
├── Recommendations
├── Scouting
├── Promotion Candidates
├── Potential
└── History
```

A recommendation should explain:

```text
Recommended action:
Promote to U16 Elite

Why:
• Performance +12%
• Technical score above threshold
• Consistent attendance
• Coach recommendation

Confidence:
87%

[Review] [Approve] [Dismiss]
```

AI-generated recommendations should always show their reasoning and source data.

---

# 9. Goals

Goals should become a visual development system.

Each goal should include:

- Goal
- Category
- Baseline
- Target
- Current value
- Progress
- Due date
- Owner
- Status
- Milestones
- Activity

Use visual progress and trend components.

Example:

```text
Weak Foot
████████████░░░░ 72%

Target: 85%
Due: 15 Dec
```

Goals should support milestones and activity rather than being simple text records.

---

# 10. Drills, Curriculums & Coach Studio

The distinction must be explicit.

### Drill Library

The library contains reusable coaching content.

```text
Drills
├── Library
├── Categories
├── Favorites
└── Templates
```

### Curriculum

Curriculum is structured educational/coaching programming.

```text
Curriculum
├── Programs
├── Modules
├── Sessions
├── Drills
└── Progress
```

### Coach Studio

Studio is the creation and editing environment.

```text
Coach Studio
├── Boards
├── Plans
├── Drills
├── Sessions
└── Tactical Documents
```

Studio should not be duplicated under Development merely because Development uses drills.

Development consumes coaching content; Studio creates it.

---

# 11. Awards & Certificates

"Issue an award" is too vague.

The system needs explicit concepts.

### Awards

Examples:

- Player of the Month
- Most Improved
- Best Attendance
- Coach Award
- Tournament Award

### Certificates

Examples:

- Program Completion
- Course Completion
- Achievement Certificate
- Participation Certificate

The workflow should ask:

```text
Type
Recipient
Achievement
Date
Issuer
Template
Reason
```

Then generate the award/certificate from a template.

---

# 12. Medical Profile

Medical should become a full profile, not just:

> Medical profile / Clearance.

Structure:

```text
Medical
├── Overview
├── Medical Profile
├── Conditions
├── Allergies
├── Medications
├── Clearance
├── Assessments
├── Injuries
├── Recovery
└── Medical History
```

Access must be permission-controlled.

Sensitive medical information should never appear in general athlete views unless the user has the appropriate permission.

---

# 13. Injuries

Injuries deserve a dedicated lifecycle.

```text
Injury
├── Injury Details
├── Body Location
├── Severity
├── Date
├── Cause
├── Media
├── Diagnosis
├── Treatment
├── Restrictions
├── Recovery Plan
├── Progress
├── Clearance
└── Timeline
```

The timeline should communicate:

```text
Injury
 ↓
Diagnosis
 ↓
Treatment
 ↓
Rehabilitation
 ↓
Progress
 ↓
Return to Training
 ↓
Return to Competition
```

Images/video may be attached where appropriate.

---

# 14. Safeguarding

Safeguarding must become a complete protected workflow.

```text
Safeguarding
├── Cases
├── Alerts
├── Reports
├── Actions
├── Follow-ups
├── Documents
└── Audit
```

Each case should include:

- Case ID
- Subject
- Reporter
- Date
- Severity
- Category
- Assigned safeguarding officer
- Status
- Actions
- Notes
- Attachments
- Timeline
- Resolution

Because safeguarding data is highly sensitive, permissions and auditability are mandatory.

---

# 15. Activity & Notes

Do not create a separate "Add Note" drawer every time a user wants to add a note.

Use the unified Activity system.

```text
Activity
├── Timeline
├── Notes
├── Comments
├── Mentions
├── Attachments
└── System events
```

Example:

```text
Activity

Ahmed added a note
"Needs additional recovery work."

Sarah mentioned @Ahmed
"Can we review this tomorrow?"

System
Assessment updated from 72 → 78
```

This should be reusable across the platform.

---

# 16. Staff Credentials

Credentials should use lifecycle management.

```text
Credential
├── Type
├── Number
├── Issued
├── Expiry
├── Status
├── Document
├── Verification
└── Renewal
```

Statuses:

```text
Valid
Expiring
Expired
Pending Verification
Rejected
```

The system should proactively notify administrators before expiry.

---

# 17. OCR & Intelligent Document Processing

Document upload should support optional OCR and extraction.

Example:

```text
Upload Passport
      ↓
OCR
      ↓
Extract
├── Name
├── Passport number
├── DOB
├── Nationality
├── Issue date
└── Expiry date
      ↓
Review
      ↓
Confirm
```

The same architecture can later support:

- Certificates
- Visas
- IDs
- Invoices
- Expense receipts
- Licenses
- Medical documents

Never automatically trust OCR.

Always provide a review/confirmation stage.

OCR should be implemented as a reusable platform service rather than separately inside Expenses, Staff, Documents, etc.

---

# 18. Consent Management

Consent requires more than a status.

Create:

```text
Consent
├── Consent Type
├── Subject
├── Granted By
├── Granted At
├── Version
├── Expires At
├── Status
├── Evidence
└── Access Log
```

The access log should show meaningful information:

```text
Ahmed
Viewed consent
5 Oct 2026 · 14:32
Reason: Athlete registration
```

Not simply:

> Viewed

---

# 19. Emergency Alerts

Emergency alerts should be operational.

```text
Emergency Alerts
├── Active Alerts
├── Create Alert
├── Recipients
├── Delivery
├── Acknowledgements
└── History
```

An alert should show:

- Severity
- Audience
- Location
- Message
- Sender
- Time
- Delivery status
- Acknowledgement status

---

# 20. Competitions

Competitions should receive a proper domain model.

```text
Competitions
├── Overview
├── Competitions
├── Teams
├── Fixtures
├── Results
├── Standings
├── Venues
├── Officials
├── Statistics
└── History
```

A competition should expose enough contextual information that the user does not need to navigate through unrelated modules to understand it.

---

# 21. User Journeys

User Journeys should become a formal platform capability.

They are different from simple walkthroughs.

### Walkthrough

Teaches the user where something is.

### User Journey

Guides the user through completing an actual business workflow.

Example:

```text
Create Academy
 ↓
Create Branch
 ↓
Create Season
 ↓
Create Team
 ↓
Register Athlete
 ↓
Assign Guardian
 ↓
Create Membership
 ↓
Collect Payment
 ↓
Schedule Session
 ↓
Check In Athlete
```

This should be modeled as a workflow rather than a sequence of tooltips.

---

# 22. User Journey Engine

I would **not build the entire system from scratch initially**.

Use a mature onboarding/walkthrough library for basic UI tours, but build the Academrix Journey layer ourselves.

Architecture:

```text
Academrix Journey Engine
│
├── Journey Definition
├── Steps
├── Conditions
├── Progress
├── Completion
├── Resume
├── Context
└── Analytics
```

A journey step can be:

```text
Navigate
Open Drawer
Click Action
Fill Field
Wait for State
Validate
Show Information
Complete Task
```

This allows us to create real guided workflows rather than merely highlighting buttons.

---

# 23. Journey Example

```text
Journey:
"Register Your First Athlete"

Step 1
Go to Athletes

Step 2
Click Add Athlete

Step 3
Complete athlete information

Step 4
Add guardian

Step 5
Upload required document

Step 6
Create enrollment

Step 7
Complete payment

Step 8
Success
```

The system should remember progress and allow the user to resume.

---

# 24. AI Across Development

AI should eventually operate on the development model.

Examples:

### Assessment

> "Summarize the athlete's development over the last six months."

### Goals

> "Suggest three development goals based on the last assessment."

### Scouting

> "Which U14 players appear ready for promotion?"

### Pathways

> "What should this athlete focus on next?"

### Coach Studio

> "Create a four-step attacking drill."

AI should produce structured actions/data, not merely prose.

---

# 25. Development Dashboard Visualization Standard

Development should be one of the most visual areas of Academrix.

Use:

- Trend charts
- Radar charts where appropriate
- Sparklines
- Progress bars
- Comparison charts
- Heatmaps
- Timeline
- Goal progress
- Assessment deltas

The existing dashboard should not be limited to cards containing text.

---

# 26. Data Architecture Principle

Performance, development, medical, safeguarding, and external device data should be normalized behind domain services.

Do not create:

```text
FoodbarData
FoodbarPage
FoodbarCard
FoodbarWidget
```

Instead create:

```text
Performance Data
       ↑
Providers
├── Foodbar
├── Device A
├── Device B
└── Future Provider
```

This keeps the platform provider-neutral.

---

# 27. Navigation Principle

A page should belong to the domain that owns the business concept.

Examples:

```text
Drill creation
→ Coach Studio

Drill library
→ Sports / Coaching

Athlete development
→ People → Athlete → Development

Foodbar connection
→ Integrations

Team load
→ Performance

Medical injury
→ Medical

Safeguarding case
→ Safeguarding

Consent
→ People / Compliance

Award
→ Development / Achievements
```

Never duplicate the same concept across multiple navigation areas merely because different roles use it.

---

# 28. Empty States

Every advanced module needs meaningful empty states.

Not:

> No data.

Instead:

```text
No development assessments yet

Complete the athlete's first assessment to begin
tracking development over time.

[Create Assessment]
```

Empty states should explain:

1. What this area does.
2. Why there is no data.
3. What the user can do next.

Use HeroUI components and branded illustrations where appropriate.

---

# 29. Error States

Errors must become actionable.

Instead of:

> Failed to load.

Use:

```text
Unable to load team performance

The performance provider did not return data.

[Try again]
[Check integration]
```

Where appropriate, expose technical details to users with developer permissions through the Developer Tools system.

---

# 30. Final Development IA

The proposed final structure is:

```text
Athlete
│
├── Overview
├── Development
│   ├── Overview
│   ├── Assessments
│   ├── Skills
│   ├── Progress
│   ├── Goals
│   ├── Pathways
│   └── Scouting
│
├── Coaching
│   ├── Drills
│   ├── Curriculums
│   └── Plans
│
├── Performance
│   ├── Team Load
│   ├── Player Load
│   ├── Recovery
│   └── Wellness
│
├── Medical
│   ├── Profile
│   ├── Clearance
│   ├── Injuries
│   └── History
│
├── Safeguarding
│   ├── Cases
│   ├── Alerts
│   └── History
│
├── Achievements
│   ├── Awards
│   └── Certificates
│
└── Activity
    ├── Timeline
    ├── Notes
    ├── Comments
    └── Attachments
```

This is substantially cleaner than mixing Development, Studio, medical, safeguarding, and provider-specific concepts together.

---

# 31. Implementation Priority

Open work for these phases lives only in `cbc6fc6270:docs/history/REMAINING-TASKS.md`: Development / performance IA, assessments, goals and skills 12.29;
injury lifecycle 12.5; activity 12.28; OCR 12.13; journeys 12.14; Studio AI 12.12; AI insights, scouting and predictive
development 2.22 (AI engine M0–M6). The list below is the priority order, not a task list.

### Phase 1 — Correct architecture

- Development IA
- Performance domain
- Medical domain
- Safeguarding domain
- Activity system
- Document/OCR architecture
- User Journey architecture

### Phase 2 — Core UX

- Development dashboard
- Assessments
- Goals
- Skills
- Injury lifecycle
- Credential lifecycle
- Consent system

### Phase 3 — Intelligence

- Performance integrations
- Scouting recommendations
- AI development insights
- OCR
- Journey analytics

### Phase 4 — Advanced experiences

- AI Coach Studio
- Predictive development
- Advanced scouting
- Automated recommendations
- Cross-domain intelligence

---

# 32. Final Principle

The key rule for this area is:

> **Academrix should organize the user's work around business concepts, not around the source of the data or the implementation behind it.**

A coach should see:

**Performance → Team Load**

not:

**Foodbar → Team Load**

An administrator should see:

**Documents → Passport**

not:

**OCR → Passport**

A coach should see:

**Development → Assessment**

not:

**Assessment Card**

And a user should see:

**Coach Studio → Create Drill**

not:

**Development → Boards → Studio**

The underlying providers, services, integrations, OCR engines, AI models, and technical infrastructure should remain invisible unless the user needs to configure them.