---
name: responsive-design
description: Breakpoint strategy and multi-device design. Use when establishing responsive approach or reviewing designs across breakpoints.
---

# Responsive Design

Breakpoint strategy and cross-device design methodology.

## Breakpoints

- **Mobile**: 375px (min)
- **Tablet**: 768px
- **Desktop**: 1280px
- **Large**: 1920px

## Workflow

### 1. Choose Approach
- **Mobile-first**: Start at mobile, scale up (recommended)
- **Desktop-first**: Start at desktop, scale down
- **Content-first**: Design for content, adapt to device

### 2. Design All Breakpoints
- Each screen at all relevant breakpoints
- Content reflows (not just shrinks)
- Navigation adapts (hamburger vs. visible)

### 3. Define Responsive Behavior
- How layout changes between breakpoints
- Which elements hide/show
- Touch vs. pointer interactions

### 4. Test in Browser
- Use browser dev tools
- Test at each breakpoint
- Verify touch targets on mobile

## Quality Standards

- ✅ No horizontal scroll at any breakpoint
- ✅ Touch targets ≥44×44px on mobile
- ✅ Text readable at all sizes (≤75 characters/line)
- ✅ Images adapt appropriately
- ✅ Navigation works on all devices

## Common Issues

- Horizontal scroll (content too wide)
- Too small touch targets
- Text too small on mobile
- Images not responsive
- Fixed-width layouts
