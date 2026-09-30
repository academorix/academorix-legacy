---
name: design-system
description: Design system architecture, component design, pattern libraries, and governance. Use when designing, building, or maintaining design systems.
---

# Design System

Architecture and governance for reusable design components and tokens.

## When to Apply

- Creating or extending design system
- Defining component APIs
- Documenting patterns
- Managing design system evolution

## Layers

1. **Tokens** — Foundational values (color, typography, spacing, radius, motion, elevation)
2. **Atoms** — Primitive components (Button, Input, Badge, Icon)
3. **Molecules** — Component combinations (Card, Search Field, List Item)
4. **Organisms** — Complex components (Header, Form, Table, Modal)
5. **Templates** — Page layouts
6. **Patterns** — Common interactions (Auth, CRUD, Search)

## Component Design Process

1. **Audit** — Does component exist? Is it justified?
2. **Define API** — Props, variants, states
3. **Design** — All variants and states
4. **Document** — Description, usage, examples
5. **Review** — Submit for design critique
6. **Map** — Create Code Connect mapping

## Governance

- **Minor changes** — Design Systems Designer can ship directly
- **Moderate changes** — Requires Senior Product Designer review
- **Major changes** — Requires Design Director + ADR

## Quality Standards

- ✅ Token usage 100%
- ✅ All variants documented
- ✅ Accessibility reviewed
- ✅ Code Connect complete
- ✅ Used in ≥2 products (for system components)

## Integration

Aligns with `@figentra/figentra-brand` token system.
