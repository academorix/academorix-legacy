/** The goal actions that open as the `/goals/action` formSheet (`action` route param). */
export const GOAL_ACTIONS = ["checkIn", "cheer", "decline", "drop", "extend"] as const;
export type GoalAction = (typeof GOAL_ACTIONS)[number];

/** Narrows an untrusted route param; anything else shows the "can't open this" state. */
export const isGoalAction = (value: unknown): value is GoalAction =>
  typeof value === "string" && (GOAL_ACTIONS as readonly string[]).includes(value);
