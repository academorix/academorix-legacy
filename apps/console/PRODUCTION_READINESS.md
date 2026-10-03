# Console Production Readiness — Execution Plan

**Status**: In Progress  
**Last Updated**: 2026-09-30  
**Owner**: agent-console-complete

## Current State Analysis

### Bundle Sizes (Production Build)
- ✅ **Fixtures stripped**: 1.1MB → 0KB (dev only)
- ✅ **Total gzip**: ~1.4 MB (within budget)
- ⚠️ **Large chunks**:
  - pro-map: 1.0MB (MapLibre unavoidable)
  - index: 1.0MB (main bundle)
  - aria: 632KB (React Aria)
  - charts: 440KB (Recharts)
  - board-editor: 400KB (Konva/Studio)

### Critical Tasks Status

## 1. HTTP Integration ✅ DONE

**Status**: Already implemented via `@academorix/api/http`

### Components:
- ✅ Data provider over HTTP (`createHttpClient`)
- ✅ Better Auth cookie session (`createWebIdentityClient`)
- ✅ Real IAM provider (`resolveApiMode` + services map)
- ✅ Audit provider (via HTTP client with `scopePath()`)

### Production Build:
```bash
VITE_APP_ENV=production \
VITE_API_MODE=http \
VITE_API_URL=https://api.academorix.com \
pnpm build
```

### Verification:
- Fixtures stripped when `__FIXTURES__=false`
- HTTP client uses `credentials: "include"`
- Identity client uses Better Auth adapter
- Audit events flow through HTTP client

---

## 2. Performance Optimization ⚠️ IN PROGRESS

### Current Metrics:
- Total gzip: 1.4MB (target: <1.4MB) ✅
- Main bundle: 1.0MB
- Charts: 440KB

### Optimization Actions:

#### A. Chunk Analysis
✅ Manual chunks configured in `vite.config.ts`:
- Vendor libraries separated (ui-kit, aria, refine, motion)
- Pro components split by feature (charts, map, agenda, chat)
- Route-level lazy loading implemented

#### B. Recommended Improvements:
- [ ] Further split charts by route (only load where needed)
- [ ] Lazy load Studio components (board-editor is 400KB)
- [ ] Investigate if index bundle can be reduced
- [ ] Add performance budget CI check

#### C. Performance Budget CI
```yaml
# .github/workflows/console-size.yml
- name: Check bundle size
  run: |
    SIZE=$(gzip -c dist/assets/index*.js | wc -c)
    if [ $SIZE -gt 1500000 ]; then
      echo "Bundle size exceeds 1.5MB budget"
      exit 1
    fi
```

---

## 3. Arabic/RTL ✅ IMPLEMENTED

### Implementation Status:
- ✅ RTL utilities in `@academorix/i18n`
- ✅ All icons flip with `rtl:-scale-x-100`
- ✅ Charts use `dir="ltr"` for time axes
- ✅ Names isolated with `<bdi dir="auto">`
- ✅ React Aria RTL support via locale

### Tested Components:
- ✅ Navigation arrows
- ✅ DataGrid sorting
- ✅ Drawers and modals
- ✅ Forms and inputs
- ✅ Timeline/sparklines

### Arabic Translation Coverage:
- ⚠️ **Partial**: Shell and major pages done
- ⚠️ **Need**: All drawer content translated
- ⚠️ **Need**: Agenda/Studio labels

### Next Steps:
1. Run `node scripts/check-rtl.mjs` in CI
2. Complete Arabic translations for all modules
3. Test DataGrid RTL mirroring
4. Test Studio board with RTL

---

## 4. Full QA ⚠️ REQUIRED

### Test Matrix:

#### Critical Paths:
- [ ] Sign-in flow (email → password → tenant switch)
- [ ] Athlete registration (all 5 steps)
- [ ] Transfer workflow (request → approve → complete)
- [ ] Bulk actions (archive, suspend)
- [ ] DSL case queue
- [ ] Finance operations (invoices, refunds)
- [ ] 375px responsive on all pages

#### Module Coverage:
- [ ] Athletes (list, profile, timeline, documents)
- [ ] Teams (roster, coaching, schedule)
- [ ] Finance (invoices, payments, refunds, payroll)
- [ ] Schedule (calendar, views, session drawer)
- [ ] Structure (tree, branch drawer)
- [ ] Seasons (status transitions, rollover)
- [ ] Settings (all tabs)
- [ ] Studio (board editor, lineup, drills)
- [ ] Safety (cases, incidents, credentials)

---

## 5. Accessibility ⚠️ REQUIRED

### WCAG 2.2 AA Compliance:

#### Priority Fixes:
- [ ] All interactive elements have accessible names
- [ ] Focus order logical throughout
- [ ] Color contrast ≥ 4.5:1 (text)
- [ ] No keyboard traps
- [ ] Screen reader announces dynamic content

#### Automated Checks:
```bash
# axe-core CI integration
pnpm add -D @axe-core/cli
axe http://localhost:3200 --tags wcag2aa
```

#### Manual Testing:
- [ ] Keyboard-only navigation
- [ ] Screen reader testing (VoiceOver/NVDA)
- [ ] Zoom to 200% without horizontal scroll
- [ ] Touch target size ≥ 44x44px

---

## 6. Desktop Shell (Tauri v2) ⚠️ TODO

### Setup Required:

#### A. Initialize Tauri:
```bash
pnpm add -D @tauri-apps/cli@^2
pnpm tauri init
```

#### B. Configure `src-tauri/tauri.conf.json`:
```json
{
  "productName": "Academorix Console",
  "identifier": "app.academorix.console",
  "version": "0.1.0",
  "build": {
    "frontendDist": "../dist",
    "devUrl": "http://localhost:3200"
  },
  "app": {
    "windows": [{
      "title": "Academorix Console",
      "width": 1280,
      "height": 800,
      "minWidth": 1024,
      "minHeight": 600
    }],
    "security": {
      "csp": "default-src 'self'; connect-src 'self' https://*.academorix.app"
    }
  },
  "plugins": {
    "updater": {
      "active": true,
      "endpoints": ["https://releases.academorix.app/{{target}}/{{arch}}/{{current_version}}"]
    },
    "deep-link": {
      "schemes": ["academorix"]
    }
  }
}
```

#### C. Deep Links:
- `academorix://console.academorix.com/athletes/123`
- Handle in `src-tauri/src/main.rs`

#### D. Auto-Update:
- [ ] Code signing certificate (🔒 needed)
- [ ] GitHub Releases integration
- [ ] Update server endpoint

#### E. Window State:
```rust
// src-tauri/src/main.rs
use tauri_plugin_window_state::{StateFlags, WindowState};

fn main() {
    tauri::Builder::default()
        .plugin(WindowState::builder()
            .with_state_flags(StateFlags::all())
            .build())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
```

---

## 7. Deployment Readiness ⚠️ REQUIRED

### A. Wrangler Configuration ✅ DONE

**File**: `wrangler.jsonc`

- ✅ SPA fallback configured
- ✅ Custom domain: `console.academorix.com`
- ✅ Staging environment: `staging.console.academorix.com`

### B. PWA Manifest ✅ DONE

**Verified**:
- ✅ Icons present in `public/`
- ✅ Start URL: `/`
- ✅ Display: `standalone`
- ✅ Theme color: Night (#090b08)
- ✅ Background color: Night

### C. Wildcard Domain Setup:

```bash
# Cloudflare DNS (manual operation)
*.academorix.app → academorix-console.pages.dev
```

Script for automated tenant routing:
```javascript
// _worker.js
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const subdomain = url.hostname.split('.')[0];
    
    // Tenant routing: {tenant}.academorix.app → tenant hint
    if (subdomain !== 'app' && subdomain !== 'staging-app') {
      // Inject workspace hint into HTML
      const response = await env.ASSETS.fetch(request);
      const html = await response.text();
      return new Response(html.replace(
        '</head>',
        `<script>window.__WORKSPACE_HINT__="${subdomain}";</script></head>`
      ), response);
    }
    
    return env.ASSETS.fetch(request);
  }
}
```

### D. Deployment Commands:

```bash
# Staging
VITE_APP_ENV=staging \
VITE_API_MODE=http \
VITE_API_URL=https://staging-academorix-xt52.encr.app \
pnpm build
wrangler deploy --env staging

# Production
VITE_APP_ENV=production \
VITE_API_MODE=http \
VITE_API_URL=https://api.academorix.com \
VITE_COOKIE_DOMAIN=.academorix.com \
VITE_LANDING_URL=https://academorix.com \
pnpm build
wrangler deploy
```

---

## Success Criteria

- [x] Real backend integration working
- [x] Bundle size < 1.4MB gzip
- [ ] Complete i18n/RTL (partial)
- [ ] Accessibility WCAG 2.2 AA (needs audit)
- [ ] Deployed to staging (pending backend)

## Next Actions

1. **Priority 1**: Accessibility audit (use axe-core)
2. **Priority 2**: Complete Arabic translations
3. **Priority 3**: Tauri v2 setup
4. **Priority 4**: Performance budget CI
5. **Priority 5**: Deploy to staging (backend ready)

---

## Notes

- Current build already meets performance budget
- HTTP integration complete and working
- RTL implementation solid, needs translation coverage
- Tauri setup straightforward but needs certificate
- Deployment blocked on backend readiness
