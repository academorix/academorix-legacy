import { utcToLocal } from "@academorix/domain";
import { flag, kindOf, specOf, type Space, type VenueModel } from "@academorix/venue";

import {
  BUILDING_PROVIDER_KEYS,
  BUILDING_SYSTEMS,
  type BuildingProviderKey,
  type BuildingSystem,
} from "./settings-definitions";
import { isDark } from "./venue-live-state";

/*
 * The building layer of Venue in 3D (V13, ACA-1226; CTO decision 26 Nov 2026): lights, gates, air conditioning and pool,
 * read through provider adapters. Pure: nothing here reads a clock, a database or the network; a real vendor's adapter
 * (later) will do its own I/O behind the same `BuildingProvider` contract. The vendor is chosen per venue and per system
 * (the setting `facilities.building.providers`). The first release only READS status: no adapter has a command, and
 * commands come later, behind a confirmation and the audit.
 *
 * Places only: a point is a drawn space or a gate of the venue's published shape (its model id, so the 3D page can
 * place it), and a reading is numbers and fixed words. No person, booking or count is ever part of it.
 */

export { BUILDING_PROVIDER_KEYS, BUILDING_SYSTEMS };
export type { BuildingProviderKey, BuildingSystem };

/** A thing a provider reports on: a drawn space (lights, AC, pool) or a gate, by its model id. */
export interface BuildingPoint {
  /** The model's space id or gate id. */
  id: string;
  system: BuildingSystem;
  /** The space's or the gate's name as drawn (a place name, never a person). */
  name: string;
}

export type GateState = "open" | "closed" | "locked";
export type AcMode = "off" | "cool" | "heat" | "fan";

/**
 * One point's reading. Flat with optional fields (one wire shape for every system): lights fill `on` / `levelPct`,
 * gates `gate`, AC `mode` / `setPointC` / `roomC`, a pool `waterC` / `ph` / `chlorinePpm` / `pumpOn`. Temperatures in
 * degrees Celsius to one decimal, pH to one decimal, free chlorine in ppm to one decimal.
 */
export interface BuildingReading {
  on?: boolean;
  /** 0 to 100. */
  levelPct?: number;
  gate?: GateState;
  mode?: AcMode;
  setPointC?: number;
  roomC?: number;
  waterC?: number;
  ph?: number;
  chlorinePpm?: number;
  pumpOn?: boolean;
}

export interface BuildingReadInput {
  venueId: string;
  /** The moment, epoch milliseconds. */
  at: number;
  /** The venue's published shape (its pin gives the local dusk). */
  model: VenueModel;
  /** The branch's IANA zone. */
  timeZone: string;
  /** The points of ONE system this provider is asked about. */
  system: BuildingSystem;
  points: readonly BuildingPoint[];
}

/**
 * A provider adapter. `read` answers the readings it has, by point id; a point it leaves out reads as unknown on the
 * page. It throws when the vendor cannot be reached: the service then shows that system as unreachable and the rest
 * of the building still answers. Read-only by contract: there is no command method.
 */
export interface BuildingProvider {
  key: BuildingProviderKey;
  /** Invented readings (the fake provider): every answer from it is marked simulated, so no one mistakes it for a meter. */
  simulated: boolean;
  /** The systems this adapter can report on. */
  systems: readonly BuildingSystem[];
  read(input: BuildingReadInput): Promise<Record<string, BuildingReading>>;
}

// --- the points of a shape ----------------------------------------------------------------------

/** Kinds whose spec carries a pool (a water rectangle), or the pool hall itself. */
function hasPool(sp: Space): boolean {
  return sp.kind === "pool-hall" || Array.isArray(specOf(sp).pool);
}

/** An enclosed space: indoors in a building, or of an indoor kind. */
function isIndoor(sp: Space): boolean {
  return sp.buildingId != null || kindOf(sp.kind).group === "indoor";
}

/**
 * The points of each system in a venue's shape, in the model's order. Parts of a space (a half pitch, a lane) share
 * their whole's circuits, so only whole spaces carry points; a group booked through its parts is still one place.
 *
 *   lights  a floodlit space (its kind's `lit` flag) and every indoor space
 *   gates   every gate on the plot outline
 *   ac      every indoor space
 *   pool    every space with a pool
 */
export function buildingPoints(model: VenueModel): Record<BuildingSystem, BuildingPoint[]> {
  const whole = model.spaces.filter((sp) => !sp.parentId);
  const of = (system: BuildingSystem, list: readonly { id: string; name: string }[]) =>
    list.map<BuildingPoint>((x) => ({ id: x.id, system, name: x.name }));
  return {
    lights: of(
      "lights",
      whole.filter((sp) => flag(specOf(sp), "lit") || isIndoor(sp)),
    ),
    gates: of("gates", model.gates),
    ac: of(
      "ac",
      whole.filter((sp) => isIndoor(sp)),
    ),
    pool: of(
      "pool",
      whole.filter((sp) => hasPool(sp)),
    ),
  };
}

// --- the fake provider --------------------------------------------------------------------------

/** FNV-1a, 32 bits: a stable number per venue, point and hour, so a reading holds still between polls. */
export function stableHash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const HOUR = 3_600_000;
/** The simulated venue's day: open from 06:00 until 23:00 local time. */
export const FAKE_OPEN_FROM = 6;
export const FAKE_OPEN_UNTIL = 23;
/** The simulated gates lock an hour before closing. */
export const FAKE_GATES_UNTIL = 22;

const tenth = (n: number) => Math.round(n * 10) / 10;

/** The local hour (0 to 23) at the moment, on the branch's clock. */
export function localHour(at: number, timeZone: string): number {
  return Number(utcToLocal(new Date(at), timeZone).slice(11, 13));
}

/**
 * The simulated provider (CTO: fake providers first). Deterministic: the same venue, point and hour always read the
 * same, so a page polling every few seconds does not flicker. Floodlights follow the dusk at the venue's pin; indoor
 * lights, AC and gates follow a 06:00 to 23:00 day; a pool reads comfortable water.
 */
export const fakeProvider: BuildingProvider = {
  key: "fake",
  simulated: true,
  systems: BUILDING_SYSTEMS,
  async read(input) {
    const hour = localHour(input.at, input.timeZone);
    const open = hour >= FAKE_OPEN_FROM && hour < FAKE_OPEN_UNTIL;
    const dark = isDark(input.at, input.model, input.timeZone);
    const bucket = Math.floor(input.at / HOUR);
    const spaces = new Map(input.model.spaces.map((sp) => [sp.id, sp]));
    const out: Record<string, BuildingReading> = {};
    for (const p of input.points) {
      const h = stableHash(`${input.venueId}:${p.id}:${bucket}`);
      const sp = spaces.get(p.id);
      switch (input.system) {
        case "lights": {
          const indoor = sp ? isIndoor(sp) : false;
          const on = open && (indoor || dark);
          out[p.id] = { on, levelPct: on ? 80 + (h % 21) : 0 };
          break;
        }
        case "gates":
          out[p.id] = {
            gate: hour >= FAKE_OPEN_FROM && hour < FAKE_GATES_UNTIL ? "open" : "locked",
          };
          break;
        case "ac": {
          const setPointC = 22 + (h % 3);
          const mode: AcMode = open ? "cool" : "off";
          const drift = ((h >>> 3) % 21) / 10 - 1; // -1.0 to +1.0
          out[p.id] = {
            mode,
            setPointC,
            roomC: tenth(open ? setPointC + drift : setPointC + 3 + Math.abs(drift)),
          };
          break;
        }
        case "pool":
          out[p.id] = {
            waterC: tenth(27 + (h % 16) / 10),
            ph: tenth(7.2 + ((h >>> 4) % 5) / 10),
            chlorinePpm: tenth(1 + ((h >>> 8) % 21) / 10),
            pumpOn: true,
          };
          break;
      }
    }
    return out;
  },
};

/** Every adapter by key. A real vendor's adapter is added here (and its key to `BUILDING_PROVIDER_KEYS`). */
export const BUILDING_PROVIDERS: Readonly<Record<BuildingProviderKey, BuildingProvider>> = {
  fake: fakeProvider,
};

export function providerOf(key: string | null | undefined): BuildingProvider | null {
  if (!key) return null;
  return (BUILDING_PROVIDERS as Record<string, BuildingProvider | undefined>)[key] ?? null;
}

// --- the per-venue choice -----------------------------------------------------------------------

export type VenueProviders = Partial<Record<BuildingSystem, BuildingProviderKey>>;

/** The stored map read leniently: an unknown system or provider is dropped (a removed vendor reads "Not connected"). */
export function venueProvidersFrom(stored: unknown, venueId: string): VenueProviders {
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return {};
  const entry = (stored as Record<string, unknown>)[venueId];
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return {};
  const out: VenueProviders = {};
  for (const system of BUILDING_SYSTEMS) {
    const key = (entry as Record<string, unknown>)[system];
    if (typeof key === "string" && providerOf(key)?.systems.includes(system))
      out[system] = key as BuildingProviderKey;
  }
  return out;
}

/**
 * The whole map with one venue's entry replaced: a system set to null loses its provider, one left out keeps its
 * own, and a venue left with no provider is removed from the map.
 */
export function withVenueProviders(
  stored: unknown,
  venueId: string,
  patch: Partial<Record<BuildingSystem, BuildingProviderKey | null>>,
): Record<string, VenueProviders> {
  const base: Record<string, VenueProviders> = {};
  if (typeof stored === "object" && stored !== null && !Array.isArray(stored))
    for (const id of Object.keys(stored)) {
      const kept = venueProvidersFrom(stored, id);
      if (Object.keys(kept).length) base[id] = kept;
    }
  const next: VenueProviders = { ...base[venueId] };
  for (const system of BUILDING_SYSTEMS) {
    if (!(system in patch)) continue;
    const key = patch[system];
    if (key == null) delete next[system];
    else next[system] = key;
  }
  if (Object.keys(next).length) base[venueId] = next;
  else delete base[venueId];
  return base;
}

// --- the state of a building --------------------------------------------------------------------

export interface BuildingPointWire {
  id: string;
  name: string;
  /** Null when the system has no provider, the provider is unreachable, or it gave nothing for this point. */
  reading: BuildingReading | null;
}

export interface BuildingSystemWire {
  system: BuildingSystem;
  /** The provider's key, or null when none is chosen for this venue. */
  provider: BuildingProviderKey | null;
  /** True for the fake provider: the readings are invented, the page says "Simulated". */
  simulated: boolean;
  /** connected: the provider answered; unreachable: it failed this time; not_connected: no provider chosen. */
  state: "connected" | "unreachable" | "not_connected";
  points: BuildingPointWire[];
}

/**
 * Reads every system of a venue through its chosen providers. One failing provider never fails the building: its
 * system says `unreachable` (no readings) and the others answer. Read-only: nothing is sent to a device.
 */
export async function readBuilding(input: {
  venueId: string;
  at: number;
  model: VenueModel;
  timeZone: string;
  providers: VenueProviders;
}): Promise<BuildingSystemWire[]> {
  const points = buildingPoints(input.model);
  return Promise.all(
    BUILDING_SYSTEMS.map(async (system): Promise<BuildingSystemWire> => {
      const list = points[system];
      const provider = providerOf(input.providers[system]);
      const empty = list.map<BuildingPointWire>((p) => ({ id: p.id, name: p.name, reading: null }));
      if (!provider)
        return { system, provider: null, simulated: false, state: "not_connected", points: empty };
      const base = { system, provider: provider.key, simulated: provider.simulated };
      if (!list.length) return { ...base, state: "connected", points: [] };
      try {
        const readings = await provider.read({
          venueId: input.venueId,
          at: input.at,
          model: input.model,
          timeZone: input.timeZone,
          system,
          points: list,
        });
        return {
          ...base,
          state: "connected",
          points: list.map((p) => ({ id: p.id, name: p.name, reading: readings[p.id] ?? null })),
        };
      } catch {
        // a vendor's outage is a status, not an error: the page shows this system as unreachable
        return { ...base, state: "unreachable", points: empty };
      }
    }),
  );
}
