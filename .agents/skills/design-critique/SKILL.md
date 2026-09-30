---
name: design-critique
description: Design review methodology with 15-dimension checklist. Use for structured design review before handoff.
---

# Design Critique

Structured design review with actionable findings.

## 15 Dimensions

1. **Visual hierarchy** — Most important element most prominent?
2. **Spacing** — Consistent with spacing scale?
3. **Alignment** — Pixel-perfect alignment?
4. **Typography** — Type scale used correctly?
5. **Contrast** — Meets WCAG requirements?
6. **Density** — Appropriate for context?
7. **Consistency** — Same action = same pattern?
8. **Responsive** — Works at all breakpoints?
9. **States** — All states designed?
10. **Transient states** — Loading, empty, error states?
11. **Accessibility** — WCAG 2.2 AA compliant?
12. **RTL** — Works for right-to-left?
13. **Localization** — Text expansion accommodated?
14. **Components** — Correct component used?
15. **Brand** — Matches brand expression?

## Finding Format

```markdown
### [SEVERITY]: [Title]

**Location**: Screen / Section / Breakpoint
**Screenshot**: `path/to/screenshot.png`
**Expected**: What it should be
**Actual**: What it is
**Recommendation**: Specific fix
```

**Severities**: CRITICAL (blocks) / HIGH / MEDIUM / LOW

## Output

`DESIGN_REVIEW.md` with:
- Summary (2-3 sentences)
- Critical issues (blocks handoff)
- High priority (should fix)
- Medium/Low priority (could fix)
- What works well
