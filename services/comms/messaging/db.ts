// Academorix file contract:
// Purpose: db, part of this unit.
// Boundary: what db declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { SQLDatabase } from "encore.dev/storage/sqldb";

export const db = new SQLDatabase("messaging", { migrations: "./migrations" });
