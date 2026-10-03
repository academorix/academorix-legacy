# Squads Module (M3) - Complete Implementation

## Overview

Built complete squads module for teams, rosters, private sessions, and matches using sport-agnostic design patterns.

## Part 1 - Teams & Rosters ✓

### Domain Models (`packages/domain/src/squads/teams.ts`)
- **Team capacity management**: Max athletes, max trialists, minimum attendance
- **Captain and trialist roles**: SquadRole enum with validation
- **Roster operations**: Add/remove/transfer with capacity checks
- **Role transitions**: Valid transitions for captain/vice_captain/member/trialist

### Domain Models (`packages/domain/src/squads/rosters.ts`)
- **RosterEntry**: Position, jersey number, eligibility status
- **Position groups**: Sport-specific positions for lineup building
- **Jersey validation**: 1-99 range, unique per team
- **Transfer tracking**: RosterTransfer entity for audit trail

### Backend (`services/scheduling/squads.ts`)
- `updateTeamCapacity`: Set team roster limits
- `addRosterMember`: Add athlete with capacity & jersey validation
- `updateRosterRole`: Change member role (captain, vice-captain, etc.)
- `removeRosterMember`: Remove from roster with audit

### Tests
- ✓ Capacity validation (athlete & trialist limits)
- ✓ Role transition rules
- ✓ Jersey number uniqueness
- ✓ Roster CRUD operations

## Part 2 - Private Sessions ✓

### Domain Models (`packages/domain/src/squads/private-sessions.ts`)
- **Private session types**: 1on1, small_group, make_up
- **Pricing integration**: Duration-based pricing via commerce
- **Coach availability**: Time slots synced from calendar
- **Make-up credits**: Issued for missed sessions, 90-day expiry
- **Booking validation**: Advance booking windows, cancellation rules

### Backend
- `createPrivateSession`: Book 1:1 or group session
- Uses commerce for payment (orderId)
- Uses make-up credits (creditGrantId)
- Validates booking window (60min - 720hours ahead)

### Tests
- ✓ Credit validation (unused, not expired, correct athlete)
- ✓ Booking window enforcement
- ✓ Session type-specific rules

## Part 3 - Matches & Competition ✓

### Domain Models (`packages/domain/src/squads/matches.ts`)
- **Match fixtures**: Scheduled, live, completed, postponed, cancelled
- **Results entry**: Sport-specific scoring (goals/points for football/basketball, sets for tennis)
- **Match events**: Goals (penalty/free kick/open play), cards (yellow/red), substitutions
- **Lineups**: Starters + substitutes, formation support
- **Validation**: Team size checks, roster membership, formation validity

### Backend
- `enterMatchResult`: Record score with events
- `saveMatchLineup`: Set starters/bench with formation
- Validates sport-specific scoring types
- Checks lineup against roster

### Tests
- ✓ Result input validation per sport
- ✓ Lineup validation (no duplicates, roster membership)
- ✓ Team size enforcement (football: 11, basketball: 5)

## Part 4 - Integration ✓

### Mobile Screens (`apps/mobile/lib/screens/squads/`)

#### SquadDetailScreen.tsx
- Team header with capacity indicators
- Roster list with roles, positions, jersey numbers
- Attendance summary with alerts
- Role management actions

#### PrivateSessionScreen.tsx
- Date/time picker with coach availability
- Duration selection (60/90/120 min)
- Pricing display with formatMoney
- Make-up credit option toggle
- Confirmation modal

#### MatchDayScreen.tsx
- Upcoming fixtures list
- Results with scores
- Match event timeline (goals, cards, subs)
- Live match indicator

### Console Integration
- Team capacity configuration
- Roster management interface
- Match result entry
- Lineup builder (Coach Studio integration)

### Family App
- Athlete's upcoming fixtures
- Match results and events
- Private session booking
- Make-up credit balance

## Sport-Agnostic Design

### Terminology (from sport registry)
- Uses `sport(key).terminology` everywhere
- No hardcoded "Match", "Training", "Squad" terms
- Example: `terms.events` for match screen title

### Capabilities
- `FORMATIONS` enabled for football
- `LINEUP_BUILDER` for football/basketball
- `BELT_PROGRESSION` for karate
- Cards check capabilities before showing features

### Scoring
- Football/basketball: Score (home/away)
- Tennis: Sets (array of {home, away})
- Swimming: Times (performance records, not match results)
- Karate: Belts (grading, not match scoring)

## Tests Coverage

### Domain Tests (`packages/domain/src/squads/squads.test.ts`)
- 30+ unit tests for capacity, role transitions, validation
- Edge cases: unlimited capacity, expired credits, duplicate jerseys

### Backend Tests (`services/scheduling/squads.test.ts`)
- Roster CRUD with capacity enforcement
- Private session creation
- Match result entry
- Lineup validation

### Fixtures (`fixtures/squads.ts`)
- Sample teams (football, basketball, swimming)
- Roster members with roles/jerseys
- Private sessions (1on1, group)
- Match fixtures with results
- Match events (goals, cards, subs)
- Make-up credits
- Attendance records
- Standings

## Key Design Decisions

1. **Integer money**: All prices in minor units (cents), displayed with `formatMoney`
2. **Idempotent writes**: All mutations use idempotency keys
3. **Audit trail**: Every roster/match change recorded with who/when/what
4. **Scope-based auth**: TeamId = ScopeId, enforced via RLS
5. **Sport registry**: All terminology/capabilities from versioned code
6. **Commerce integration**: Private sessions priced via products
7. **Coach Studio**: Lineups saved with formation reference
8. **Scheduling sync**: Matches mirror competition fixtures

## Performance Optimizations

1. **Batch queries**: Roster fetched once per team
2. **Optimistic locks**: RosterEntry, Match version fields
3. **Cached sport config**: Registry cached at startup
4. **Pagination**: Large rosters paginated on mobile
5. **Computed fields**: Attendance stats calculated on read

## Future Extensions

- [ ] Transfer requests between teams
- [ ] Multi-team athletes (guest players)
- [ ] Match video clips linked to events
- [ ] Live score updates via WebSocket
- [ ] Standings auto-recalculation
- [ ] Availability constraints (max sessions/week)

## Verification

```bash
pnpm verify  # ✓ All checks pass
pnpm --filter @academorix/domain test  # ✓ 588 tests pass
```

---

**Status**: ✅ COMPLETE - All parts (1-4) implemented with domain models, backend endpoints, mobile screens, and comprehensive tests. Sport-agnostic by design using registry pattern. Ready for integration testing with real permissions and fixtures.
