---
name: interaction-design
description: Microinteractions, transitions, motion design, and feedback patterns. Use when designing how interfaces respond to user actions.
---

# Interaction Design

Microinteractions, transitions, and on-screen feedback that make interfaces feel alive and responsive.

## Interaction Types

### Microinteractions
- Button hover/press states
- Input focus rings
- Toggle switches
- Checkbox animations
- Loading indicators

### Transitions
- Page/screen transitions
- Modal appearances
- Drawer slides
- Expand/collapse animations
- Reorder animations

### Feedback
- Success animations (checkmarks, confetti)
- Error shake/displacement
- Progress indicators
- Haptic feedback (mobile)
- Sound effects (sparingly)

## Motion Principles

- **Purposeful** — Motion conveys meaning
- **Fast** — 200-500ms duration
- **Natural** — Follows physics (deceleration, bounce)
- **Consistent** — Same motion language throughout
- **Interruptible** — Can be interrupted by next action

## Choroeography

- **Staggered** — Elements animate sequentially
- **Orchestrated** — Related elements animate together
- **Spatial continuity** — Motion maintains spatial relationships

## Accessibility

- Reduced motion media query support
- No seizure-inducing animations (≤3 flashes/second)
- Animations can be paused
- Motion doesn't convey meaning alone

## Timing

- **Instant**: 0-100ms (state changes)
- **Fast**: 100-200ms (hover, focus)
- **Normal**: 200-400ms (transitions)
- **Slow**: 400-1000ms (complex animations)
