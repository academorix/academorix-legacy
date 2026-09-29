/**
 * The fixture adapter's Memberships module (Finance › Memberships): every membership with
 * its plan, payer, renewal date and open balance, and the desk's state changes — pause,
 * resume, cancel (now or at period end), change plan (from the next period). Nothing is
 * charged or refunded; each change is audited (`membership.*`, financial retention).
 */
import type { Id, Membership, User } from "@academorix/domain";

import { ApiError } from "../errors";
import type { MembershipRow, MembershipsApi } from "../memberships";
import { auditSnapshot } from "./audit";
import { pageAccess, type PageModuleContext } from "./page-access";

type Methods = Pick<MembershipsApi, keyof MembershipsApi>;

const OPEN = new Set(["issued", "partially_paid", "overdue"]);

export function membershipsModule(ctx: PageModuleContext): { methods: Methods } {
  const { world, now, currentUser, run, idempotent, recordAudit } = ctx;
  const access = pageAccess(world);
  /** membershipId → plan taking over at the next period. */
  const pending = new Map<string, Id<"plan">>();

  const canManage = (u: User) => access.isWorkspace(u) && access.can(u, "orders.manage");

  function row(m: Membership, u: User): MembershipRow {
    const plan = world.plans.find((p) => p.id === m.planId)!;
    const a = world.athletes.find((x) => x.id === m.athleteId);
    const en = world.enrollments.find((e) => e.athleteId === m.athleteId && e.endedOn === null);
    const team = en ? world.teams.find((t) => t.id === en.teamId) : undefined;
    const payer = world.users.find((x) => x.id === m.payerUserId);
    const owed = world.invoices
      .filter((i) => i.membershipId === m.id && OPEN.has(i.status))
      .reduce((n, i) => n + i.amountDue.amountMinor, 0);
    const next = pending.get(m.id);
    const manage = canManage(u);
    const live = m.status !== "cancelled";
    return {
      membership: { ...m },
      plan: {
        id: plan.id,
        name: plan.name,
        cadence: plan.cadence,
        price: plan.price,
        teamId: plan.teamId,
      },
      athlete: { id: m.athleteId, name: a ? `${a.firstName} ${a.lastName}` : "Unknown" },
      teamName: team?.name ?? null,
      branchName: team ? access.branchName(team.branchScopeId) : null,
      payer: {
        userId: m.payerUserId,
        name: payer ? `${payer.firstName} ${payer.lastName}` : "Unknown",
        email: payer?.email ?? "",
      },
      renewalOn: !live
        ? null
        : m.cancelAtPeriodEnd || m.status === "paused"
          ? m.currentPeriodEnd
          : m.nextBillOn,
      balance: owed > 0 ? { amountMinor: owed, currency: plan.price.currency } : null,
      pendingPlan: next
        ? { id: next, name: world.plans.find((p) => p.id === next)?.name ?? "Plan" }
        : null,
      can: {
        pause: manage && ["active", "trialing", "past_due"].includes(m.status),
        resume: manage && m.status === "paused",
        cancel: manage && live,
        changePlan: manage && live,
      },
    };
  }

  const membershipOr404 = (id: string) => {
    const m = world.memberships.find((x) => x.id === id);
    if (!m) throw new ApiError("not_found", "Membership not found");
    return m;
  };

  const methods: Methods = {
    adminMemberships: (query) =>
      run(() => {
        const u = currentUser();
        access.requireWorkspace(u);
        return {
          rows: world.memberships
            .filter((m) => !query?.status || m.status === query.status)
            .map((m) => row(m, u))
            .sort((a, b) => a.athlete.name.localeCompare(b.athlete.name)),
          plans: world.plans.map((p) => ({
            id: p.id,
            name: p.name,
            cadence: p.cadence,
            price: p.price,
            teamId: p.teamId,
          })),
          can: { manage: canManage(u) },
        };
      }),

    adminUpdateMembership: (input) =>
      idempotent("adminUpdateMembership", input.idempotencyKey, () => {
        const u = currentUser();
        access.requireWorkspace(u);
        if (!canManage(u))
          throw new ApiError("permission_denied", "Your role can't change memberships");
        const m = membershipOr404(input.membershipId);
        const can = row(m, u).can;
        const before = auditSnapshot(m);
        const c = input.change;
        const today = now().toISOString().slice(0, 10);
        let action:
          | "membership.paused"
          | "membership.resumed"
          | "membership.cancelled"
          | "membership.plan_changed";
        let reason: string | null = null;
        const bad = (why: string) => new ApiError("failed_precondition", why);
        switch (c.kind) {
          case "pause":
            if (!can.pause) throw bad(`A ${m.status.replace("_", " ")} membership can't be paused`);
            if (!c.reason.trim())
              throw new ApiError("invalid_argument", "Give a reason", [
                { field: "reason", message: "Required" },
              ]);
            m.status = "paused";
            m.pausedAt = now().toISOString();
            m.nextBillOn = null;
            action = "membership.paused";
            reason = c.reason.trim();
            break;
          case "resume":
            if (!can.resume) throw bad("Only a paused membership can be resumed");
            m.status = "active";
            m.pausedAt = null;
            m.nextBillOn = m.currentPeriodEnd >= today ? m.currentPeriodEnd : today;
            action = "membership.resumed";
            break;
          case "cancel":
            if (!can.cancel) throw bad("This membership is already cancelled");
            if (!c.reason.trim())
              throw new ApiError("invalid_argument", "Give a reason", [
                { field: "reason", message: "Required" },
              ]);
            if (c.atPeriodEnd) m.cancelAtPeriodEnd = true;
            else {
              m.status = "cancelled";
              m.nextBillOn = null;
              m.cancelAtPeriodEnd = false;
              pending.delete(m.id);
            }
            action = "membership.cancelled";
            reason = `${c.atPeriodEnd ? "At period end" : "Now"} — ${c.reason.trim()}`;
            break;
          case "change_plan": {
            if (!can.changePlan) throw bad("A cancelled membership can't change plan");
            const plan = world.plans.find((p) => p.id === c.planId);
            if (!plan)
              throw new ApiError("invalid_argument", "Choose a plan", [
                { field: "planId", message: "Required" },
              ]);
            if (plan.id === m.planId) {
              pending.delete(m.id);
            } else {
              const teams = new Set(
                world.enrollments
                  .filter((e) => e.athleteId === m.athleteId && e.endedOn === null)
                  .map((e) => e.teamId as string),
              );
              if (plan.teamId && !teams.has(plan.teamId))
                throw new ApiError("failed_precondition", `${plan.name} is for another team`, [
                  { field: "planId", message: "Not this athlete's team" },
                ]);
              pending.set(m.id, plan.id);
            }
            action = "membership.plan_changed";
            reason = `From the next period: ${plan.name}`;
            break;
          }
        }
        recordAudit({
          action,
          target: {
            type: "membership",
            id: m.id,
            label: `${access.athleteName(m.athleteId)} · ${world.plans.find((p) => p.id === m.planId)?.name ?? ""}`,
            parent: { type: "athlete", id: m.athleteId },
          },
          before,
          after: { ...m, pendingPlanId: pending.get(m.id) ?? null },
          reason,
          idempotencyKey: input.idempotencyKey,
        });
        return row(m, u);
      }),
  };
  return { methods };
}
