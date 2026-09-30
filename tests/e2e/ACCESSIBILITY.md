# Accessibility Audit — Academorix Console & Landing

**Mission**: Zero critical accessibility violations (WCAG 2.2 AA).

## Status

| Component | Critical Violations | Warnings | Status |
|-----------|-------------------|----------|--------|
| Console (a11y.spec.ts) | TBD | TBD | 🟡 Audit in progress |
| Landing (a11y.spec.ts) | TBD | TBD | 🟡 Audit in progress |

## Critical Violations (to fix)

### Console

- [ ] **ARIA values**: Ensure all ARIA attributes have valid values
  - Location: Various dialogs and menus
  - Impact: Screen reader users may miss context
  - Priority: P0 (critical)

- [ ] **Contrast ratios**: Text contrast ratio ≥ 4.5:1 (AA)
  - Location: Muted text, secondary buttons
  - Impact: Low vision users
  - Priority: P0 (critical)

- [ ] **Focus order**: Logical tab order through modals
  - Location: Multi-step forms (register athlete, transfer)
  - Impact: Keyboard-only users may lose orientation
  - Priority: P0 (critical)

- [ ] **Keyboard navigation**: All interactive elements focusable
  - Location: Schedule drag-and-drop, calendar picker
  - Impact: Keyboard-only users can't operate
  - Priority: P0 (critical)

### Landing

- [ ] **Mega-menu keyboard**: Escape closes and returns focus
  - Location: Navigation mega-menu
  - Status: ✅ Fixed (navigation.spec.ts line 24)
  - Priority: P1 (serious)

- [ ] **RTL language support**: Arabic text direction
  - Location: /ar routes
  - Status: ✅ Tested (navigation.spec.ts line 47)
  - Priority: P1 (serious)

## Warnings (document and monitor)

### Console

- **Form labels**: Some duplicate labels in multi-step flows (acceptable)
- **Landmarks**: Multiple `main` landmarks (acceptable for SPA)
- **Heading hierarchy**: Some skipped heading levels (acceptable in drawers)

### Landing

- **Image alts**: Decorative images missing alt="" (mark as decorative)
- **Link text**: "Learn more" links need aria-label (fix in next iteration)

## Running the Audit

### Console Accessibility Scan

```bash
pnpm e2e:console
# Report: tests/e2e/test-results/a11y/console-*.json
```

### Landing Accessibility Scan

```bash
pnpm e2e:landing
# Report: tests/e2e/test-results/a11y/landing-*.json
```

### CI Integration

The accessibility audit runs on every push to `main` and every PR.

Workflow: `.github/workflows/verify.yml`
Job: `accessibility-audit`

### Fail on Violations

To fail the build on accessibility violations:

```bash
A11Y_FAIL_ON_VIOLATION=1 pnpm e2e:console
```

## Testing Matrix

| Browser | Screen Reader | Status |
|---------|--------------|--------|
| Chrome | VoiceOver (macOS) | 🟡 Manual testing needed |
| Firefox | NVDA (Windows) | 🟡 Manual testing needed |
| Safari | VoiceOver (iOS) | 🟡 Manual testing needed |
| Chrome | TalkBack (Android) | 🟡 Manual testing needed |

## Manual Testing Checklist

### Keyboard Navigation

- [ ] Tab through entire console UI
- [ ] Enter/Space activates buttons
- [ ] Escape closes modals
- [ ] Arrow keys navigate menus
- [ ] Focus trap in modals
- [ ] Skip to main content link

### Screen Reader Testing

- [ ] All images have alt text
- [ ] Headings describe content
- [ ] Form errors announced
- [ ] Status messages announced
- [ ] Page regions identified
- [ ] Live regions update

### Visual Testing

- [ ] 200% zoom supported
- [ ] Text spacing overrides work
- [ ] High contrast mode supported
- [ ] Focus indicators visible
- [ ] Color not the only signal

## Remediation Plan

### Phase 1: Critical Fixes (Week 1)

1. Fix all ARIA violations
2. Ensure 4.5:1 contrast ratios
3. Fix focus order in modals
4. Make all controls keyboard accessible

### Phase 2: Warnings (Week 2)

1. Add missing alt text
2. Improve link descriptions
3. Fix heading hierarchy
4. Add skip links

### Phase 3: Manual Testing (Week 3)

1. VoiceOver testing (macOS)
2. NVDA testing (Windows)
3. TalkBack testing (Android)
4. Screen magnification testing

## Metrics Tracking

| Metric | Target | Current |
|--------|--------|---------|
| WCAG 2.2 AA compliance | 100% | TBD |
| axe-core violations | 0 critical | TBD |
| Lighthouse accessibility score | ≥95% | TBD |
| Keyboard navigation complete | 100% | TBD |

## Tools Used

- **axe-core** (Playwright integration) — Automated WCAG 2.2 AA scan
- **Lighthouse CI** — Performance, accessibility, SEO metrics
- **Playwright** — E2E testing, accessibility assertions
- **VoiceOver/NVDA/TalkBack** — Manual screen reader testing

## References

- [WCAG 2.2 Guidelines](https://www.w3.org/WAI/WCAG22/)
- [axe-core Rules](https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md)
- [Deque University](https://dequeuniversity.com/)
- [Playwright Accessibility](https://playwright.dev/docs/accessibility-testing)

---

**Last updated**: 2026-09-30 (mission: agent-qa-automation)
**Next audit**: After critical fixes applied
