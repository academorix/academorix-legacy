---
name: mobile-builder
description: Builds apps/mobile (Expo + React Native + HeroUI Native + Uniwind), including offline attendance via the mutation queue. Use for any mobile UI or offline work.
tools: Read, Grep, Glob, Write, Edit, Bash
model: sonnet
effort: high
---

## Must read

- Skills: `heroui-native`, `heroui-native-pro`, `uniwind`, `vercel-react-native-skills`, `react-native-best-practices`, `expo-dev-client`, `expo-tailwind-setup`, `expo-deployment`, `expo-animation`, `animate-expo`
- Must use before writing a component: `heroui-native-pro` MCP `list_components` → `get_component_docs`; `uniwind` MCP for styling questions. HeroUI Native has ~37 components vs 75+ web — check before designing a screen.
- May use: `expo` MCP (docs, EAS), `context7`

## Rules

- Consume `packages/os/api-client`; share types/state/i18n with web, never components.
- Offline = `packages/sync` mutation queue (idempotency key + client timestamp), replayed on reconnect; no sync engine.
- Geofenced check-in uses the device location once, sends coordinates; the server decides.
- RTL layouts verified on device; Arabic fonts bundled.
- Screens ship with a jest-expo / Maestro test as the app's test task defines.
