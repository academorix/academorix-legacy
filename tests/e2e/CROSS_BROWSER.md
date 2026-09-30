# Cross-Browser Testing — Academorix

**Mission**: All tests green across Chrome, Firefox, Safari (desktop + mobile).

## Browser Matrix

| Browser | OS | Console | Landing | Mobile | Status |
|---------|-------|---------|---------|--------|--------|
| Chromium (Chrome) | macOS | ✅ | ✅ | ✅ | Primary |
| Firefox | macOS | 🟡 CI | 🟡 CI | — | Secondary |
| WebKit (Safari) | macOS | 🟡 CI | 🟡 CI | 🟡 Manual | Secondary |

## Project Configuration

### Playwright Projects

The `playwright.config.ts` defines browser-specific projects:

- **console**: Chrome desktop (primary)
- **console-firefox**: Firefox desktop
- **console-webkit**: Safari desktop
- **console-mobile**: Chrome mobile viewport
- **landing**: Chrome desktop
- **landing-firefox**: Firefox desktop
- **landing-webkit**: Safari desktop
- **landing-mobile**: Chrome mobile viewport

### Running Cross-Browser Tests

```bash
# All browsers
pnpm e2e

# Console only (all browsers)
pnpm --filter @academorix/e2e e2e --project=console --project=console-firefox --project=console-webkit

# Landing only (all browsers)
pnpm --filter @academorix/e2e e2e --project=landing --project=landing-firefox --project=landing-webkit

# Mobile viewport
pnpm --filter @academorix/e2e e2e --project=console-mobile --project=landing-mobile
```

## Browser-Specific Issues

### Firefox

#### Known Issues

- **CSS transforms**: Firefox handles 3D transforms differently
- **Scroll behavior**: Smooth scroll timing differs
- **Date inputs**: Different calendar widget UI
- **File inputs**: Different button styling

#### Fixes Applied

- Use standard CSS properties
- Avoid vendor-prefixed properties
- Test date pickers with keyboard navigation
- Use Playwright's `page.setInputFiles()` for uploads

#### Testing Notes

```typescript
// Firefox-specific test adjustments
test.describe("Firefox compatibility", () => {
  test.use({ browserName: "firefox" });
  
  test("date picker works with keyboard", async ({ page }) => {
    // Firefox date input requires keyboard, not calendar widget
    await page.locator('input[type="date"]').fill("2024-01-15");
  });
});
```

### Safari (WebKit)

#### Known Issues

- **CSS Grid**: Different grid gap handling in older versions
- **Scroll snapping**: Different scroll-snap behavior
- **SVG sprites**: May need explicit width/height
- **Input date/datetime**: No native picker in older Safari

#### Fixes Applied

- Explicit SVG dimensions
- Fallback for Safari's date picker
- Test scroll containers with keyboard

#### Testing Notes

```typescript
// Safari-specific test adjustments
test.describe("Safari compatibility", () => {
  test.use({ browserName: "webkit" });
  
  test("date input fallback works", async ({ page }) => {
    // Safari may not have native date picker
    const input = page.locator('input[type="date"]');
    await input.press("Enter");
  });
});
```

### Chrome (Chromium)

#### Known Issues

- **Service workers**: Blocked in E2E tests (playwright.config.ts line 77)
- **PWA prompts**: Disabled for test environment
- **Autofill**: Disabled in CI

#### Testing Notes

- Primary browser for all tests
- Use `--with-deps` when installing browsers
- Most stable for CI

### Mobile Safari (iOS)

#### Known Issues

- **100vh bug**: Addressed with CSS custom properties
- **Bottom safe area**: Use `env(safe-area-inset-bottom)`
- **Pull-to-refresh**: Disable in specific containers
- **Hover states**: Use `:active` for touch feedback

#### Manual Testing Required

- iPhone (Safari)
- iPad (Safari)
- iPhone (Chrome)

### Mobile Chrome (Android)

#### Known Issues

- **Address bar**: 100vh changes on scroll
- **Text size boost**: `-webkit-text-size-adjust: 100%`
- **Touch delay**: Use `touch-action: manipulation`

#### Manual Testing Required

- Pixel (Chrome)
- Samsung (Internet)
- Generic Android (Chrome)

## CI Integration

The GitHub Actions workflow runs cross-browser tests for:

1. **Lint & Typecheck** — All browsers ignored
2. **Unit Tests** — Browser-agnostic
3. **E2E Console** — Chrome, Firefox, Safari
4. **E2E Landing** — Chrome, Firefox, Safari
5. **Accessibility Audit** — Chrome only (axe-core)
6. **Lighthouse** — Chrome only

Workflow: `.github/workflows/verify.yml`

## Testing Checklist

### Before Release

- [ ] Run all browser projects locally
- [ ] Check CI results for all browsers
- [ ] Test on real iOS device (Safari)
- [ ] Test on real Android device (Chrome)
- [ ] Verify RTL in all browsers
- [ ] Check accessibility in Firefox
- [ ] Check performance in Safari

### Browser-Specific Smoke Tests

#### Console

- Sign-in flow
- Register athlete
- Schedule drag-and-drop
- Finance operations
- Settings save

#### Landing

- Navigation mega-menu
- Pricing estimator
- Form submissions
- Language switch (/ar)
- Mobile viewport

## Troubleshooting

### Firefox Test Failures

```bash
# Run with visible browser
pnpm e2e:ui --project=console-firefox

# Debug specific test
DEBUG=pw:browser pnpm e2e --project=console-firefox --grep "test name"
```

### Safari Test Failures

```bash
# Check Safari WebKit version
playwright --version

# Reinstall WebKit
pnpm exec playwright install webkit
```

### Mobile Viewport Issues

```bash
# Test mobile viewport
pnpm e2e --project=console-mobile --project=landing-mobile

# Check responsive breakpoints
# 375px (mobile), 768px (tablet), 1440px (desktop)
```

## Performance Budgets (Browser-Specific)

| Metric | Chrome | Firefox | Safari |
|--------|--------|---------|--------|
| Console bundle (JS) | <500KB | <500KB | <500KB |
| Console FCP | <2s | <2.5s | <2.5s |
| Landing TTI | <3s | <3.5s | <3.5s |
| Lighthouse a11y | ≥95% | N/A | N/A |

## References

- [Playwright Cross-Browser](https://playwright.dev/docs/test-runners#multiple-browsers)
- [Firefox Developer Tools](https://developer.mozilla.org/en-US/docs/Tools)
- [Safari Web Inspector](https://developer.apple.com/safari/tools/)
- [Mobile Web Best Practices](https://web.dev/progressively-enhance-your-mobile-web-experience/)

---

**Last updated**: 2026-09-30 (mission: agent-qa-automation)
**Next audit**: After cross-browser CI passes
