---
name: design-discovery
description: User research synthesis and competitive analysis for design projects. Use during Discovery phase to understand users, domain, and competitive landscape before design.
---

# Design Discovery

Systematic research synthesis that grounds design decisions in evidence, not assumptions.

## When to Apply

**Mandatory** when:
- Starting a new project or major feature
- Entering an unfamiliar domain
- Divergent user feedback without synthesis

**Skip** when:
- Recent valid discovery exists (≤6 months)
- Incrementing existing feature with well-understood users

## Workflow

### 1. Audit Existing Knowledge (30 min)
- Read design brief
- Check analytics data
- Review support tickets/feedback
- Search for prior research

### 2. Competitive Analysis (1-4 hours)
- Audit 3-5 direct competitors + 2-3 analogous solutions
- Capture: core flow, IA, key interactions, visual approach, strengths/weaknesses
- Save screenshots to `.design/<project>/discovery/screenshots/competitors/`

### 3. User Research Synthesis (2-8 hours)
If new research needed:
- User interviews (5-8 users, 30 min each)
- Survey (50-200 responses)
- Usability testing (5 users)

If synthesizing existing:
- Review transcripts
- Affinity mapping (FigJam)
- Pattern identification

### 4. Document Findings
Create `DISCOVERY.md` with:
- User needs matrix (priority, evidence, design implication)
- Pain points (severity × frequency)
- Competitive landscape
- Domain model
- Recommendations

## Output

- `DISCOVERY.md` at `.design/<project>/discovery/`
- Competitive screenshots
- Research artifacts

## Handoff

Feeds directly into `ux-strategy` (Phase 03).
