---
name: design-tokens
description: Token specification, naming, theming, and pipeline from brand to code. Use when managing token systems.
---

# Design Tokens

Foundational values that ensure design consistency across platforms.

## Token Types

- **Color** — Base, paper, ink, primary, semantic, action
- **Typography** — Font families, sizes, weights, line heights
- **Spacing** — Scale (0, 1, 2, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96)
- **Radius** — Border radius scale (none, sm, md, lg, xl, full)
- **Motion** — Duration, easing
- **Elevation** — Shadow scale

## Naming Convention

**Semantic vs. Functional**:
- ✅ `color-primary` (semantic)
- ✅ `color-success` (semantic)
- ❌ `color-blue-500` (functional, avoid)

## Pipeline

```
@figentra/figentra-brand (brand package)
      ↓
  Figma Variables
      ↓
  CSS Custom Properties
      ↓
  Tailwind / HeroUI config
```

## Theming

- **Light/Dark modes** — Color mode tokens
- **Multi-brand** — Brand-specific token sets
- **Platform** — Same tokens across web/mobile

## Non-Negotiable

- **No hardcoded values** — 100% token usage
- All colors, spacing, radius from tokens
- Typography from type scale
