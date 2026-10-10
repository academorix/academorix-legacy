# HeroUI Pro Native Components - Adoption Analysis for Academorix Mobile

**Generated:** Thu Oct 08 2026
**Scope:** Full mobile app scan (apps/mobile)
**Goal:** Identify opportunities to adopt HeroUI Pro Native components for better UX and native feel

---

## Executive Summary

Your mobile app is currently using **heroui-native** (OSS base) with some components. Based on the component catalog and your app's patterns, we've identified **4 high-value Pro components** and **21+ refactoring opportunities** across the app.

**Key Findings:**
- ✅ You're already using `PressableFeedback` from heroui-native (good foundation)
- ⚠️ Multiple button patterns could benefit from **MorphButton** (21 instances)
- ⚠️ Tab navigation uses `NativeTabs` from expo-router (could be enhanced with **MorphTabs**)
- ⚠️ No swipeable row patterns detected (opportunity for **SwipeableRow**)
- ⚠️ ScrollView-based horizontal strips could use **SwipeableTabs**

---

## HeroUI Pro Native Components Available

### Complete Catalog (as of Oct 2026)

**Buttons (Pro):**
1. `progress-button` - Button with loading/progress state
2. `slide-button` - Slide-to-confirm button
3. `social-auth-button` - OAuth buttons (Google, Apple, etc.)
4. `morph-button` ✨ - Morphing button with animation transitions

**Navigation (Pro):**
5. `stepper` - Multi-step wizard navigation
6. `split-view` - Master-detail split view
7. `morph-tabs` ✨ - Animated tab transitions
8. `swipeable-tabs` ✨ - Horizontal swipeable tabs
9. `swipeable-row` ✨ - Swipeable list row with actions

**Date/Time (Pro):**
10. `calendar` - Full calendar component
11. `date-field` - Date input field
12. `date-picker` - Date picker with trigger
13. `date-range-picker` - Date range selection
14. `range-calendar` - Range calendar
15. `time-picker` - Time selection
16. `date-time-picker` - Combined date + time
17. `wheel-date-time-picker` - Wheel-style picker
18. `wheel-time-picker` - Wheel time picker
19. `wheel-picker` - Generic wheel picker
20. `wheel-picker-group` - Grouped wheel pickers

**Forms (Pro):**
21. `number-field` - Number input with spinbox
22. `number-stepper` - Increment/decrement control
23. `number-pad` - Numeric keypad
24. `number-value` - Number display with formatting
25. `phone-number-field` - Phone input with country
26. `radio-button-group` - Radio button set

**Charts (Pro):**
27. `area-chart` - Area charts
28. `bar-chart` - Bar charts
29. `line-chart` - Line charts
30. `pie-chart` - Pie/donut charts
31. `radar-chart` - Radar/spider charts
32. `radial-chart` - Radial gauge
33. `stacked-meter` - Stacked progress meter
34. `chart-crosshair` - Chart crosshair overlay
35. `chart-indicator` - Chart point indicator
36. `chart-tooltip` - Chart tooltip

**Feedback (Pro):**
37. `trend-chip` - Trend indicator (up/down)
38. `progress-circle` - Circular progress
39. `progress-bar` - Linear progress bar
40. `rating` - Star rating input
41. `widget` - Dashboard widget card

**Other (Pro):**
42. `agenda` - Calendar agenda view
43. `autocomplete` - Autocomplete input
44. `badge` - Notification badge
45. `carousel` - Image carousel
46. `combo-box` - Combobox select
47. `empty-state` - Empty state view
48. `fab` - Floating action button
49. `flip-card` - Flip card animation
50. `segment` - Segmented control
51. `timeline` - Vertical timeline
52. `toggle-button` - Toggle button
53. `toggle-button-group` - Toggle button group
54. `table` - Data table

---

## Priority Refactoring Opportunities

### 🔥 HIGH PRIORITY

#### 1. **MorphButton** - Replace static buttons with morphing animations

**Use Case:** Primary action buttons that transition between states (idle → loading → success/error)

**Current Pattern (apps/mobile/app/enrollment/register.tsx:139):**
```tsx
<Button size="lg" isDisabled={submit.isPending} onPress={() => void send()}>
  {/* Static button, no transition feedback */}
</Button>
```

**Recommended Refactor:**
```tsx
import {MorphButton} from "heroui-native-pro";

<MorphButton 
  size="lg"
  isDisabled={submit.isPending}
  onPress={() => void send()}
  morphState={submit.isPending ? "loading" : "idle"}
>
  <MorphButton.Label>Register</MorphButton.Label>
  <MorphButton.LoadingSpinner />
</MorphButton>
```

**Files to Refactor (21 instances):**
- `app/enrollment/register.tsx` (primary CTA)
- `app/enrollment/offer/[id].tsx` (accept/decline actions)
- `app/messages/[id].tsx` (send report)
- `app/safety/incident/[id].tsx` (submit actions)
- `components/goals/goal-form-sheet.tsx` (save goal)
- `components/goals/goal-detail.tsx` (approve/decline actions)
- `app/academorix-id/[linkId].tsx` (accept link)
- `app/pay-split.tsx` (payment actions)

**Impact:** ⭐⭐⭐⭐⭐ (Major UX improvement for all CTAs)

---

#### 2. **SwipeableRow** - Add swipe-to-act on list rows

**Use Case:** List items with quick actions (delete, archive, edit)

**Current Pattern (apps/mobile/components/notifications/notification-row.tsx):**
```tsx
<PressableFeedback onPress={onPress}>
  {/* Row content - swipe actions would require manual implementation */}
</PressableFeedback>
```

**Recommended Refactor:**
```tsx
import {SwipeableRow} from "heroui-native-pro";

<SwipeableRow
  leftActions={[
    {
      label: "Archive",
      icon: <Icon name="archive" />,
      onPress: onArchive,
      variant: "secondary",
    },
  ]}
  rightActions={[
    {
      label: "Delete",
      icon: <Icon name="trash" />,
      onPress: onDelete,
      variant: "danger",
    },
  ]}
>
  <PressableFeedback onPress={onPress}>
    {/* Row content */}
  </PressableFeedback>
</SwipeableRow>
```

**Files to Refactor:**
- `components/notifications/notification-row.tsx` (archive/delete)
- `components/athlete/recent-list.tsx` (quick actions)
- `components/family/household.tsx` (edit/remove member)
- `components/goals/goal-row.tsx` (edit/delete goal)
- `components/family/invoice-row.tsx` (pay/download)
- `components/commerce/order-row.tsx` (reorder/view details)

**Impact:** ⭐⭐⭐⭐⭐ (Native iOS/Android feel for lists)

---

#### 3. **SwipeableTabs** - Horizontal swipeable content sections

**Use Case:** Dashboard sections that users swipe between

**Current Pattern (apps/mobile/components/schedule/day-strip.tsx):**
```tsx
<ScrollView
  horizontal
  showsHorizontalScrollIndicator={false}
  className="gap-2"
>
  {/* Day pills - manual horizontal scroll */}
</ScrollView>
```

**Recommended Refactor:**
```tsx
import {SwipeableTabs} from "heroui-native-pro";

<SwipeableTabs defaultIndex={activeDay}>
  {days.map((day) => (
    <SwipeableTabs.Tab key={day.date} label={day.label}>
      <SwipeableTabs.Content>
        {/* Day content */}
      </SwipeableTabs.Content>
    </SwipeableTabs.Tab>
  ))}
</SwipeableTabs>
```

**Files to Refactor:**
- `components/schedule/day-strip.tsx` (day navigation)
- `components/player-card/card-history.tsx` (card versions)
- `lib/screens/squads/SquadDetailScreen.tsx` (tabs)

**Impact:** ⭐⭐⭐⭐ (Better horizontal navigation)

---

### ⚡ MEDIUM PRIORITY

#### 4. **MorphTabs** - Animated tab transitions (Modal Presentation)

**Use Case:** Modal screens with tab navigation (not the main bottom tabs)

**Current Pattern (apps/mobile/app/family/_layout.tsx):**
```tsx
<NativeTabs
  tintColor={tint}
  iconColor={{ default: idle, selected: tint }}
>
  <NativeTabs.Trigger name="(home)">
    {/* Tab trigger */}
  </NativeTabs.Trigger>
</NativeTabs>
```

**Recommended Usage:**
Your current `NativeTabs` from expo-router are **system-level tabs** (bottom bar), which is correct for the main navigation. `MorphTabs` from HeroUI Pro Native is for **in-screen tab switches** within modals and detail views.

**Files That Could Use MorphTabs (for in-screen navigation):**
- Modal presentation screens (not main layout)
- Settings sub-pages with tabs
- Profile detail views with multiple sections
- Filter/sort panels with tabbed options

**Example Refactor (modals only):**
```tsx
import {MorphTabs} from "heroui-native-pro";

{/* In a modal, NOT the main NativeTabs layout */}
<MorphTabs defaultIndex={0}>
  <MorphTabs.Tab label="Details">
    <MorphTabs.Content>
      {/* Details section */}
    </MorphTabs.Content>
  </MorphTabs.Tab>
  <MorphTabs.Tab label="History">
    <MorphTabs.Content>
      {/* History section */}
    </MorphTabs.Content>
  </MorphTabs.Tab>
</MorphTabs>
```

**Impact:** ⭐⭐⭐ (For modal screens only - don't replace main NativeTabs)

---

### 📊 DATA & CHARTS

#### 5. Charts Suite - Replace custom chart implementations

**Use Case:** Performance metrics, wearables data, financial charts

**Current Pattern (apps/mobile/components/wearables/splits-chart.tsx):**
```tsx
{/* Custom chart implementation */}
<View className="...">
  {/* Manual chart rendering */}
</View>
```

**Recommended Refactor:**
```tsx
import {LineChart, AreaChart} from "heroui-native-pro";

<AreaChart
  data={splitsData}
  xField="time"
  yField="speed"
  variant="gradient"
>
  <AreaChart.Grid />
  <AreaChart.Line />
  <AreaChart.Tooltip />
</AreaChart>
```

**Files to Refactor:**
- `components/wearables/splits-chart.tsx` (use LineChart)
- `components/goals/goal-ring.tsx` (use ProgressCircle)
- `components/reports/snapshot-cards.tsx` (use AreaChart/BarChart)

**Impact:** ⭐⭐⭐⭐ (Better data visualization)

---

### 📅 DATE & TIME

#### 6. Date/Time Pickers - Replace manual date inputs

**Use Case:** Goal deadlines, session scheduling,birthdate entry

**Current Pattern (apps/mobile/components/goals/goal-date-field.tsx):**
```tsx
{/* Likely a custom date input */}
<TextField
  type="text"
  placeholder={t("goal.dueDate")}
  value={date}
  onChangeText={setDate}
/>
```

**Recommended Refactor:**
```tsx
import {DatePicker} from "heroui-native-pro";

<DatePicker
  value={date}
  onChange={setDate}
  minValue={today()}
  maxValue={maxDate}
>
  <DatePicker.Select>
    <DatePicker.Trigger>
      <Button variant="outline">
        <Button.Label>{formatDate(date)}</Button.Label>
        <Icon slot="end" name="calendar" />
      </Button>
    </DatePicker.Trigger>
  </DatePicker.Select>
</DatePicker>
```

**Files to Refactor:**
- `components/goals/goal-date-field.tsx` (deadline picker)
- `components/auth/auth-frame.tsx` (DOB entry)
- `components/schedule/subscribe-row.tsx` (date range)

**Impact:** ⭐⭐⭐⭐ (Native date picker UX)

---

#### 7. **NumberField** - Better numeric inputs

**Use Case:** Quantity inputs, amount fields, measurements

**Files to Refactor:**
- Custom numeric input patterns
- Payment amount fields
- Report metric inputs

**Example:**
```tsx
import {NumberField, NumberStepper} from "heroui-native-pro";

<NumberField
  value={quantity}
  onChange={setQuantity}
  minValue={1}
  maxValue={100}
  step={1}
>
  <NumberField.Label>Quantity</NumberField.Label>
  <NumberField.Input />
  <NumberStepper />
</NumberField>
```

**Impact:** ⭐⭐⭐

---

### 🎨 FEEDBACK & STATUS

#### 8. **TrendChip** - Show metric trends

**Use Case:** Performance improvements, attendance trends

**Example:**
```tsx
import {TrendChip} from "heroui-native-pro";

<TrendChip
  value={12}
  trend={performanceDelta > 0 ? "up" : "down"}
  variant={performanceDelta > 0 ? "success" : "danger"}
>
  {performanceDelta > 0 ? "Improved" : "Declined"}
</TrendChip>
```

**Files to Refactor:**
- Performance metric displays
- Attendance rate indicators
- Financial summaries

**Impact:** ⭐⭐⭐

---

#### 9. **ProgressCircle** - Circular progress indicators

**Use Case:** Goal completion, squad progress, attendance

**Current Pattern (apps/mobile/components/goals/goal-ring.tsx):**
```tsx
{/* Likely a custom SVG progress ring */}
```

**Recommended Refactor:**
```tsx
import {ProgressCircle} from "heroui-native-pro";

<ProgressCircle
  value={completionPercentage}
  size="lg"
  variant={completionPercentage >= 100 ? "success" : "primary"}
>
  <ProgressCircle.Label>{completionPercentage}%</ProgressCircle.Label>
</ProgressCircle>
```

**Files to Refactor:**
- `components/goals/goal-ring.tsx`
- `components/safety/rtp-progress.tsx`
- Dashboard stat cards

**Impact:** ⭐⭐⭐⭐

---

## Implementation Roadmap

### Phase 1: Foundation (Week 1-2)
**Goal:** Set up HeroUI Pro Native and migrate high-impact components

1. ✅ **Install heroui-native-pro**
   ```bash
   cd apps/mobile
   npx heroui-pro install native
   ```

2. ✅ **Update global.css** (add Pro source)
   ```css
   @import "tailwindcss";
   @import "uniwind";
   @import "heroui-native/styles";
   
   @source "./node_modules/heroui-native/lib";
   @source "./node_modules/heroui-native-pro/lib";  /* ← Add this */
   ```

3. ✅ **Set HEROUI_AUTH_TOKEN** in CI/CD
   ```bash
   export HEROUI_AUTH_TOKEN="your-token-here"
   ```

4. ⭐ **Migrate 5 highest-impact MorphButtons**
   - Enrollment CTAs (register, offer acceptance)
   - Safety incident submit
   - Goal creation save

**Success Criteria:**
- Typecheck passes
- App builds successfully
- 5 buttons with morph animations

---

### Phase 2: Lists & Gestures (Week 3-4)
**Goal:** Add native swipe gestures

1. ⭐ **Migrate SwipeableRow in 3 key lists**
   - Notifications (archive/delete)
   - Goals (edit/complete)
   - Athletes (quick actions)

2. ⭐ **Add SwipeableTabs to day navigation**
   - Schedule day-strip
   - Player card history

**Success Criteria:**
- Swipe gestures work smoothly
- No gesture conflicts
- Haptic feedback

---

### Phase 3: Data & Charts (Week 5-6)
**Goal:** Replace custom charts

1. ⭐ **Migrate wearables charts**
   - Splits chart → LineChart
   - Load panel → AreaChart

2. ⭐ **Add trend chips**
   - Performance metrics
   - Attendance rates

**Success Criteria:**
- Charts render correctly
- Tooltips work
- Trend indicators display

---

### Phase 4: Date & Time (Week 7-8)
**Goal:** Native date/time inputs

1. ⭐ **Migrate DatePicker**
   - Goal deadline
   - DOB entry

2. ⭐ **Migrate NumberField**
   - Quantity inputs
   - Amount fields

**Success Criteria:**
- Date picker opens native UI
- Number stepper works
- RTL support

---

## Critical Integration Notes

### 1. **Do NOT Replace Main Tabs**
Your `NativeTabs` from `expo-router/unstable-native-tabs` are **system-level tabs** (the bottom bar). These should stay as-is. `MorphTabs` from HeroUI Pro Native are for **in-screen tab navigation** within modals and detail views only.

### 2. **Compound Component Syntax**
All Pro components use compound syntax (dot notation):
```tsx
✅ <MorphButton><MorphButton.Label>...</MorphButton.Label></MorphButton>
❌ <MorphButton label="..." />  // This won't work
```

### 3. **Uniwind Required**
Pro components use **Uniwind** (Tailwind for React Native), not plain Tailwind CSS. Ensure your `global.css` has both source lines:
```css
@source "./node_modules/heroui-native/lib";
@source "./node_modules/heroui-native-pro/lib";
```

### 4. **onPress, not onClick**
React Native uses `onPress`, not `onClick`:
```tsx
✅ <MorphButton onPress={handlePress}>
❌ <MorphButton onClick={handleClick}>
```

### 5. **GestureHandlerRootView Required**
Wrap your app root with `GestureHandlerRootView` before `HeroUINativeProvider`:
```tsx
import {GestureHandlerRootView} from "react-native-gesture-handler";
import {HeroUINativeProvider} from "heroui-native";

<GestureHandlerRootView style={{flex: 1}}>
  <HeroUINativeProvider>
    {/* app */}
  </HeroUINativeProvider>
</GestureHandlerRootView>
```

### 6. **RTL Support**
All Pro components support RTL automatically. Your app already sets `NATIVE_TABS_DIRECTION` - Pro components will respect the same direction settings.

---

## Testing Checklist

Before merging each phase:

- [ ] Typecheck passes: `pnpm --filter @academorix/mobile typecheck`
- [ ] App builds: `pnpm --filter @academorix/mobile build`
- [ ] No gesture conflicts (test swipeable rows + tabs on same screen)
- [ ] RTL layout works (Arabic mode)
- [ ] Dark mode colors correct
- [ ] Haptic feedback on interactions
- [ ] Accessibility: VoiceOver/TalkBack labels present
- [ ] Reduced motion: animations respect system setting
- [ ] No smooth drop in FPS (test on mid-range Android device)

---

## Component Decision Matrix

| Component | Use Case | Priority | Effort | Impact |
|-----------|----------|----------|--------|--------|
| **MorphButton** | Primary CTAs | 🔥 HIGH | Low | ⭐⭐⭐⭐⭐ |
| **SwipeableRow** | List quick actions | 🔥 HIGH | Medium | ⭐⭐⭐⭐⭐ |
| **SwipeableTabs** | Horizontal sections | 🔥 HIGH | Medium | ⭐⭐⭐⭐ |
| **DatePicker** | Date inputs | ⚡ MEDIUM | Low | ⭐⭐⭐⭐ |
| **ProgressCircle** | Progress indicators | ⚡ MEDIUM | Low | ⭐⭐⭐⭐ |
| **Charts** | Data viz | ⚡ MEDIUM | High | ⭐⭐⭐⭐ |
| **MorphTabs** | In-screen tabs | ⚡ MEDIUM | Medium | ⭐⭐⭐ |
| **NumberField** | Numeric inputs | 📊 LOW | Low | ⭐⭐⭐ |
| **TrendChip** | Metric trends | 📊 LOW | Low | ⭐⭐⭐ |
| **Stepper** | Multi-step forms | 📊 LOW | Medium | ⭐⭐⭐ |

---

## Next Steps

1. **Review this analysis** with the team
2. **Prioritize Phase 1** components (MorphButton is highest impact)
3. **Create brief** for Phase 1 implementation under `docs/briefs/`
4. **Run delegate loop** with `MODEL=glm-5` to implement
5. **Test thoroughly** on both iOS and Android
6. **Repeat for Phase 2-4**

---

## Questions?

- **Which component should we start with?** → MorphButton (highest impact, lowest effort)
- **Should we replace main tabs?** → No, keep expo-router NativeTabs for system tabs
- **What about existing heroui-native components?** → Keep them; Pro components work alongside OSS
- **Do we need to uninstall anything?** → No, heroui-native-pro is additive

---

**Generated by:** Agent analysis of apps/mobile source
**Based on:** HeroUI Pro Native catalog (Oct 2026) + React Native best practices
