---
name: design-qa
description: Quality assurance for designs ensuring consistency, design system compliance, and brand alignment.
---

# Design QA

Quality assurance and consistency checking for designs.

## When to Apply

Before handoff to engineering, after design review.

## Checks

### Design System Compliance
- [ ] Components from design system used
- [ ] No duplicate components created
- [ ] Component usage correct

### Token Usage
- [ ] Colors use tokens (no hardcoded hex)
- [ ] Spacing uses tokens
- [ ] Typography uses type scale
- [ ] Border radius uses tokens

### Consistency
- [ ] Same patterns used for same actions
- [ ] Spacing consistent across screens
- [ ] Typography consistent
- [ ] Component variants used correctly

### Brand Alignment
- [ ] Colors match brand palette
- [ ] Typography matches brand guidelines
- [ ] Iconography style consistent
- [ ] Voice/tone in copy

### Completeness
- [ ] All screens designed
- [ ] All breakpoints covered
- [ ] All states designed
- [ ] Annotations complete

## Output

`QA_REPORT.md` with:
- Pass/fail per category
- Specific violations found
- Recommendations for fixes

## Severity

- **CRITICAL**: Blocks handoff
- HIGH: Should fix before handoff
- MEDIUM: Should fix when possible
- LOW: Nice to have
