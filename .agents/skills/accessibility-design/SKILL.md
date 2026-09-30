---
name: accessibility-design
description: WCAG 2.2 AA compliance audit during design phase, before code. Focuses on design-level accessibility checks.
---

# Accessibility Design

WCAG 2.2 AA compliance verification during design phase.

## When to Apply

After high-fidelity designs complete, before handoff to engineering.

## Checks

### Color & Contrast
- [ ] Body text contrast ≥4.5:1
- [ ] Large text contrast ≥3:1
- [ ] UI components contrast ≥3:1
- [ ] Color not sole conveyor of meaning

### Keyboard Navigation
- [ ] All interactive elements reachable (Tab key)
- [ ] Focus order logical
- [ ] Focus visible (focus ring)
- [ ] Focus trap in modals
- [ ] Escape closes modals

### Screen Reader
- [ ] All images have alt text
- [ ] Icons have accessible labels
- [ ] Form inputs have associated labels
- [ ] Headings in order (h1→h6)

### Touch (Mobile)
- [ ] Touch targets ≥44×44px
- [ ] Adequate spacing ≥8px
- [ ] No reliance on hover alone

### Motion
- [ ] Reduced motion media query exists
- [ ] No seizure-inducing animations

## Blocking Criterion

- **CRITICAL** findings block handoff
- HIGH findings should be addressed before handoff but don't block

## Output

- `A11Y_AUDIT.md` with findings
- Specific WCAG criteria cited
- Actionable recommendations per finding
