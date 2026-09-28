import { Service } from "encore.dev/service";

/**
 * attendance — one register per session: marks (present / late / absent / excused), draft →
 * submitted → confirmed (locked), optimistic locking, and durable idempotency so the mobile
 * offline queue can replay writes safely.
 */
export default new Service("attendance");
