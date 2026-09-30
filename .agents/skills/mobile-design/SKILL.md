---
name: mobile-design
description: Platform conventions for iOS and Android. Use when designing native apps or mobile web experiences.
---

# Mobile Design

Platform-specific conventions for iOS and Android applications.

## Platform Conventions

### iOS (Human Interface Guidelines)
- **Navigation**: Tab bar (bottom), navigation bar (top)
- **Back**: Left chevron, swipe from edge
- **Actions**: Share sheet, action sheets
- **Gestures**: Swipe, tap, long press, 3D touch

### Android (Material Design)
- **Navigation**: Navigation drawer, bottom nav, top app bar
- **Back**: System back button, up arrow
- **Actions**: Floating action button (FAB), snackbars, toasts
- **Gestures**: Swipe, tap, long press

## Touch Targets

- **Minimum**: 44×44px (iOS), 48×48dp (Android)
- **Spacing**: ≥8px between targets
- **Hit area**: Visual size can be smaller, hit area must meet minimum

## Mobile-Specific Patterns

- Pull-to-refresh
- Infinite scroll
- Swipe actions
- Bottom sheets
- Modal presentations
- Full-screen interactions

## Viewport Considerations

- Safe areas (notch, home indicator)
- Keyboard behavior
- Offline states
- Network indicators
- App lifecycle (background/foreground)

## Quality Standards

- ✅ Touch targets ≥44×44px
- ✅ Platform conventions followed
- ✅ Safe areas respected
- ✅ Offline considerations
- ✅ Performance-optimized
