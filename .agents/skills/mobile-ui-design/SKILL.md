---
name: mobile-ui-design
description: Mobile UX and UI design method for the management app — user flows, screen states, ASCII wireframes, design tokens, component specs, data-dense list/table/form patterns and WCAG 2.2 AA accessibility for iOS/Android. Use when designing screens or flows, defining the design system, or reviewing UI consistency and accessibility. Complements expo-design-system, expo-native-ui and ui-ux-pro-max.
---

# Mobile UI Design

## Procedure
1. **Flow**: map the task as a Mermaid flowchart, from entry point to success and failure exits.
2. **Screen inventory**: route path, purpose, data needed (from the API contract only), actions, permissions.
3. **States per screen**: loading (skeleton), empty (with a primary action), error (with a retry and a `requestId`), offline, partial data, permission denied, success feedback.
4. **Wireframe** each screen (ASCII), annotated with tokens and components.
5. **Specify components**: variants, sizes, states (default, pressed, disabled, loading, error), accessibility.
6. **Review** against the checklist.

## Wireframe example
```
┌─────────────────────────────┐
│ ‹ Back      Records     ⊕  │  header: title.lg, icon buttons 44pt
├─────────────────────────────┤
│ 🔍 Search…           [⚙]   │  SearchField, FilterButton (badge = count)
├─────────────────────────────┤
│ Item title          Status ›│  ListRow: title.md / caption, StatusBadge
│ secondary · date            │  min height 56, divider token
│ …                           │  FlatList, pull-to-refresh, infinite scroll
└─────────────────────────────┘
Empty: illustration + "No records yet" + [Create record]
Error: "Couldn't load records" + [Retry] + small "Ref: <requestId>"
```

## Design tokens (`mobile/src/theme/tokens.ts`)
```ts
export const tokens = {
  color: { light: { bg: '#FFFFFF', surface: '#F6F7F9', text: '#0F172A', textMuted: '#475569', primary: '#…', danger: '#…', border: '#E2E8F0' },
           dark:  { /* every key mirrored */ } },
  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },
  radius: { sm: 6, md: 10, lg: 16, full: 999 },
  font: { size: { caption: 12, body: 15, md: 17, lg: 20, xl: 28 }, weight: { regular: '400', medium: '500', bold: '700' } },
  motion: { fast: 150, normal: 250 },
} as const;
```
Pick brand colors with the user. Don't invent a brand identity. Placeholder values must be marked.

## Management-app patterns
- **Lists over tables** on phones: primary label, secondary metadata, status badge, chevron. Use detail screens for full records.
- **Filters** in a bottom sheet. Show the active-filter count on the trigger. Persist the filters in a Zustand UI store.
- **Forms**: one column, labels above fields, inline validation after blur, a sticky primary action, keyboard-aware, destructive actions confirmed.
- **Bulk actions**: long-press to select, with a contextual action bar.
- **Status**: color plus text or icon, never color alone.

## Accessibility checklist (WCAG 2.2 AA plus platform guidance)
- [ ] Text contrast ≥ 4.5:1 (≥ 3:1 for large text and UI components).
- [ ] Touch targets ≥ 44×44pt on iOS and 48×48dp on Android.
- [ ] `accessibilityRole`, `accessibilityLabel` and `accessibilityState` (disabled, selected, checked, busy) on interactive elements.
- [ ] Layout survives font scaling up to 200% (no clipped text, wrapping allowed).
- [ ] Focus or reading order is logical. Headers use `accessibilityRole="header"`.
- [ ] Reduce motion is respected. No information conveyed only through motion or color.
- [ ] Errors are announced (`AccessibilityInfo.announceForAccessibility`) and associated with fields.

## Consistency checklist
- [ ] Only tokens (no stray hex or spacing numbers).
- [ ] Same action, same component, same wording everywhere.
- [ ] Platform conventions respected (back navigation, sheets, haptics used sparingly).
- [ ] Dark mode verified.

## Acceptance criteria
Every screen in scope has a flow, all its states and a wireframe. Every new component has a spec. The accessibility checklist passes, with contrast values listed.
