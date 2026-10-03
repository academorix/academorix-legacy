import type { AcademorixClient } from "../client";
import type Client from "../generated/encore-client";

/*
 * Type-level drift check for the integrations lane's routes (calendar sync, person registry,
 * shares, finance actions): the contract result must fit the wire the endpoint returns. Same
 * rules as `routes.fit.ts`.
 */

type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends (...args: never[]) => unknown
    ? T
    : T extends readonly (infer U)[]
      ? Writable<U>[]
      : T extends object
        ? { -readonly [K in keyof T]: Writable<T[K]> }
        : T;
type Fits<C, W> = [Writable<C>] extends [W] ? true : false;
type Out<K extends keyof AcademorixClient> = Awaited<ReturnType<AcademorixClient[K]>>;
type Wire<S extends keyof Client, M extends keyof Client[S]> = Client[S][M] extends (
  ...a: never[]
) => Promise<infer R>
  ? R
  : never;
const fits = <T extends true>(v: T) => v;

/** The calendar state as the route serves it: the wire without `links[].mine` (the route drops it). */
type CalendarState = Wire<"calendar_sync", "calendarSync">;
type ServedCalendarState = Omit<CalendarState, "links"> & {
  links: Omit<CalendarState["links"][number], "mine">[];
};

export const INTEGRATION_FITS = {
  // `authorizeUrl` is route-only (connectCalendar over http).
  calendarSync: fits<Fits<Out<"calendarSync">, ServedCalendarState>>(true),
  connectCalendar: fits<Fits<Out<"connectCalendar">, ServedCalendarState & { authorizeUrl?: string }>>(
    true,
  ),
  setCalendarSyncPrefs: fits<Fits<Out<"setCalendarSyncPrefs">, ServedCalendarState>>(true),
  myAcademorixIds: fits<Fits<Out<"myAcademorixIds">, Wire<"person_registry", "myAcademorixIds">>>(
    true,
  ),
  lookupAcademorixId:
    fits<Fits<Out<"lookupAcademorixId">, Wire<"person_registry", "lookupPerson">>>(true),
};
