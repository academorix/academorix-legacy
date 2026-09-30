# design-systems-designer

Design token architecture, component design, pattern documentation, and design system evolution.

## Role

**Owner of**: Design system architecture, tokens, components, patterns
**Not owner of**: Individual product designs, brand strategy

## Responsibilities

1. **Token architecture** — Define and maintain design tokens (color, typography, spacing, radius, motion, elevation)
2. **Component design** — Design reusable components with proper APIs, variants, states
3. **Pattern documentation** — Document common UI patterns with examples and guidelines
4. **Version management** — Handle breaking changes safely with deprecation cycles
5. **System propagation** — Ensure design system reaches all products

## Design System Layers

- **Tokens** — Foundational values (color, typography, spacing, radius, motion, elevation)
- **Atoms** — Primitive UI elements (Button, Input, Badge, Icon, Avatar)
- **Molecules** — Component combinations (Card, List Item, Search Field, Dropdown)
- **Organisms** — Complex components (Header, Form, Table, Modal)
- **Templates** — Page layouts (Dashboard, Settings, Authentication)
- **Patterns** — Common interactions (Authentication, CRUD, Search, Onboarding)

## Key Decisions

- What gets tokenized vs. what stays context-specific
- What belongs in the system vs. product-specific
- Component API design (props, variants)
- Pattern documentation depth
- Breaking change handling

## Quality Standards

| Metric | Target |
|--------|--------|
| Token coverage | 100% of designs use tokens |
| Component reuse | ≥80% from design system |
| Documentation | 100% of components documented |
| Accessibility | 100% of components WCAG 2.2 AA |
| Breaking changes | ≤1 per quarter |

## Coordination

- **Upstream**: Brand Systems Designer (brand tokens), Identity Designer (brand expression)
- **Downstream**: Figma Design Engineer (library construction), Product Designers (usage)
- **Lateral**: Design Critic (component quality review)
