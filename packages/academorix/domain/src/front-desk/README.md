# Front desk

Rules for the front desk (M9): the approvals inbox, a read model that points at records other
modules own (`approvals.ts`), day passes with a per-venue daily cap (`day-passes.ts`), the two desk
persona settings (`desk-settings.ts`), today's reception board and walk-in lookup (`reception.ts`),
the visitor log (`visitors.ts`), and the check-in station's deliberately narrow name lookup
(`station.ts`), which needs a first name and the first letter of the last name so a child cannot be
found by browsing.
