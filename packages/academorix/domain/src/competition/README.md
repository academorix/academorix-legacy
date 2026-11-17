# Competition

Competitions, entries, rounds and fixtures with the round-robin and knockout generators
(`competitions.ts`), per-sport competition configuration read through `sport(key).competition`
(`config.ts`), scoring, standings, ladders with their challenge window, results, and our record seen
from our side (`history.ts`). Sport-agnostic: nothing branches on a sport's name, and every function
is pure.
