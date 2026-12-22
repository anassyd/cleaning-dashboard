---
name: performance-optimization
description: Measure-first performance work for PostgreSQL/Supabase queries, Fastify endpoints and React Native screens — EXPLAIN ANALYZE, indexes, N+1, pagination, payload size, caching decisions, list virtualization, re-render control, Reanimated UI-thread animation and startup time. Use when something is slow, before releases with heavy screens/endpoints, or when reviewing performance-sensitive code.
---

# Performance Optimization

**Rule zero: measure, change one thing, measure again.** No optimization without a baseline number.

## Database / Supabase
1. Find slow queries: use `pg_stat_statements` (available in Supabase) or the Supabase Studio query performance view on the local stack.
2. Run `EXPLAIN (ANALYZE, BUFFERS) <sql>` on a realistic data volume. Look for `Seq Scan` on large tables, high `rows removed by filter`, and nested loops with large outer sets.
3. Common fixes:
   - Add or adjust indexes (composite order = equality columns first, then range or sort columns).
   - Use `.select('col_a, col_b')` with only the needed columns. Avoid deep embedded selects (`.select('*, rooms(*, schedules(*))')`); prefer a SQL view or RPC that returns exactly the shape needed.
   - **N+1**: a query inside a loop, so replace it with one `.from(...).select(...).in('id', ids)` query or one RPC.
   - Cursor pagination for deep pages (`OFFSET` grows linearly).
   - `count()` on huge tables is expensive. Consider an estimate or skip `total` for feeds (contract decision).
4. Connection pool: size it relative to the replicas and Postgres `max_connections`. Supabase clients go through PostgREST, so pooling is handled by the platform. Direct `pg` connections (scripts) should use the pooler port.

## API
- Set p95 latency targets in the NFRs (if the PRD specifies them).
- Paginate everything. Cap `pageSize`.
- Compress responses (`compression` middleware, if approved, or at the reverse proxy).
- Cache only measured hot paths. Any cache layer needs approval and an ADR for the store and invalidation.
- Move heavy work off the request path into a queue, which needs an ADR (a job queue would be a stack addition).

## Mobile (React Native / Expo)
- **Lists**: `FlatList` with a stable `keyExtractor`, memoized `renderItem`, `getItemLayout` for fixed heights, and sensible `initialNumToRender` and `windowSize`. FlashList (`@shopify/flash-list`) is an option if approved.
- **Re-renders**: Zustand selectors (`useStore(s => s.x)`), `React.memo` for list rows, stable callbacks. Profile with React DevTools Profiler.
- **React Query**: set `staleTime` to avoid refetch storms. Use `select` to subscribe to derived slices. Use `placeholderData: keepPreviousData` for paginated lists.
- **Animations**: Reanimated worklets on the UI thread. Animate `transform` and `opacity`. Avoid `runOnJS` in hot paths.
- **Images**: `expo-image` with caching and correctly sized sources.
- **Startup**: keep the splash screen until auth bootstrap completes (`expo-splash-screen` `preventAutoHideAsync` / `hideAsync`). Lazy-load heavy screens. Avoid large synchronous work in the root layout.
- Test on a **release build on a low-end Android device**. Dev mode is not representative.

## Checklist
- [ ] A baseline metric was recorded (ms, renders, FPS, bundle size).
- [ ] The root cause was identified with evidence (EXPLAIN output, a profiler trace).
- [ ] One change at a time, re-measured.
- [ ] No regression in correctness (the tests pass).
- [ ] The trade-offs were documented (index write cost, cache staleness).

## Acceptance criteria
The report includes before and after numbers from real measurements, along with the evidence for each change.
