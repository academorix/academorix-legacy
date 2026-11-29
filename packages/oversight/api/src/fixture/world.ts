import type {
  AcademyRef,
  AdminArea,
  Band,
  LicenceStatus,
  LngLat,
  LocalizedText,
  Office,
  OfficialRef,
  PersonPicture,
  ReportsThrough,
  SportKey,
} from "../contracts/common";
import type {
  Authority,
  Capabilities,
  JurisdictionProfile,
  OfficialRole,
} from "../contracts/session";
import {
  DRAWN_CHARACTER_COUNT,
  DRAWN_CHARACTER_KEYS,
  characterIndex,
  personSeed,
} from "../core/people";
import { AUTHORITY_DEFINITIONS, type AuthorityDefinition } from "./authorities";
import {
  ACADEMY_KEYS,
  BASE_ACADEMIES,
  BASE_OFFICIALS,
  LEAF_OFFICE,
  LEAVES,
  LOCAL_LIVE_TICK,
  LOCAL_NOW,
  LOCAL_WORKED_OUT_AT,
  OFFICES,
  OFFICIAL_KEYS,
  ROLE_CAPABILITIES,
  type AcademyKey,
  type LeafSlot,
  type OfficeSlot,
  type OfficialKey,
} from "./base";

/*
 * The sample world as one authority sees it: the neutral base (./base.ts) dressed in an
 * authority's places, names, words and rules (./authorities.ts).
 */

export interface WorldOfficial extends OfficialRef {
  key: OfficialKey;
  role: OfficialRole;
  can: Capabilities;
  /** The smallest areas this official may see. */
  leaves: readonly LeafSlot[];
  all: boolean;
  officeIds: readonly string[];
  reachLabel: LocalizedText;
}

export interface WorldAcademy {
  key: AcademyKey;
  id: string;
  name: LocalizedText;
  leaf: LeafSlot;
  areaId: string;
  officeId: string;
  /** A place inside its area worth saying. */
  place?: LocalizedText;
  sports: readonly SportKey[];
  athletes: number | null;
  branches: readonly { id: string; name: LocalizedText; areaId: string; at: LngLat }[];
  reportsThrough: ReportsThrough;
  licence: { number: string; status: LicenceStatus; validTo?: string; date?: string };
  band: Band;
  score: number | null;
  daysOfData?: number;
  figuresFrom?: string;
  selfDeclared?: boolean;
}

export interface World {
  /** The authority's own definition (places, names, wording): the source of everything below. */
  def: AuthorityDefinition;
  authority: Authority;
  profile: JurisdictionProfile;
  now: string;
  workedOutAt: string;
  liveTick: string;
  /** A local time of the sample world (`2026-11-14T15:30:00`) as an instant of this authority. */
  at(local: string): string;
  officials: readonly WorldOfficial[];
  academies: readonly WorldAcademy[];
  areaOf: Record<LeafSlot, AdminArea>;
  officeOf: Record<OfficeSlot, Office>;
  academy(key: AcademyKey): WorldAcademy;
  academyRef(key: AcademyKey): AcademyRef;
  official(key: OfficialKey): WorldOfficial;
  officialRef(key: OfficialKey): OfficialRef;
  /**
   * How a named adult of this authority is drawn: their approved photo, or the drawn character
   * their stable id gives. Every person has one; the same name always gets the same answer.
   */
  pictureOf(name: LocalizedText): PersonPicture;
  /**
   * The smallest areas an office id or an area id stands for, or `null` when the id is neither.
   */
  leavesOf(scope: string): readonly LeafSlot[] | null;
}

/**
 * How every named adult of an authority is drawn. A person with an approved photo is a photo
 * (their stable id is kept for the day it is withdrawn); everyone else is a drawn character
 * picked from their stable id. The ids of one list (the officials, an academy's owner and staff)
 * are spread so two people of a list do not share a character while the pool allows; a person
 * the boards draw as one character gets the id that gives it. A name met in two lists keeps the
 * id it got first, and a name outside every list gets its plain id.
 */
function personPictures(def: AuthorityDefinition): (name: LocalizedText) => PersonPicture {
  const seeds = new Map<string, string>();
  const groups: string[][] = [
    Object.values(def.officials).map((o) => o.name.en),
    ...ACADEMY_KEYS.map((k) => [def.owners[k].name.en, ...def.staff[k].map((n) => n.en)]),
  ];
  for (const group of groups) {
    const names = [...new Set(group)];
    const used = new Set<number>();
    for (const n of names) {
      const seed = seeds.get(n);
      if (seed !== undefined && def.portraits[n] === undefined) used.add(characterIndex(seed));
    }
    const give = (n: string, accept: (index: number) => boolean) => {
      for (let salt = 0; salt < 4000; salt++) {
        const seed = personSeed(n, salt);
        if (accept(characterIndex(seed))) {
          seeds.set(n, seed);
          return characterIndex(seed);
        }
      }
      seeds.set(n, personSeed(n));
      return characterIndex(personSeed(n));
    };
    const todo = names.filter((n) => !seeds.has(n));
    // The boards' own characters first, so nobody else of the list takes them.
    for (const n of todo) {
      const wanted = def.drawnAs[n];
      if (wanted !== undefined) {
        const target = DRAWN_CHARACTER_KEYS.indexOf(wanted);
        used.add(give(n, (i) => i === target));
      }
    }
    for (const n of todo) {
      if (seeds.has(n)) continue;
      if (def.portraits[n] !== undefined) {
        seeds.set(n, personSeed(n));
        continue;
      }
      used.add(give(n, (i) => used.size >= DRAWN_CHARACTER_COUNT || !used.has(i)));
    }
  }
  return (name) => {
    const seed = seeds.get(name.en) ?? personSeed(name.en);
    const portrait = def.portraits[name.en];
    return portrait !== undefined
      ? { kind: "photo", seed, src: `/people/img-${portrait}.webp`, verified: true }
      : { kind: "drawn", seed };
  };
}

function build(def: AuthorityDefinition): World {
  const at = (local: string) => `${local}${def.utcOffset}`;
  const pictureOf = personPictures(def);
  const leafLevel = def.profile.levels.length;

  const areas: AdminArea[] = [
    ...def.widerAreas.map((a) => ({ ...a, level: 1, parentId: null })),
    ...LEAVES.map((l) => {
      const leaf = def.leaves[l];
      return {
        id: leaf.id,
        level: leafLevel,
        parentId: leaf.parent ?? null,
        name: leaf.name,
        centre: leaf.centre,
      };
    }),
  ];
  const areaOf = Object.fromEntries(
    LEAVES.map((l) => [l, areas.find((a) => a.id === def.leaves[l].id)!]),
  ) as unknown as Record<LeafSlot, AdminArea>;
  const officeOf = Object.fromEntries(
    OFFICES.map((o) => [
      o,
      {
        id: def.offices[o].id,
        name: def.offices[o].name,
        areaIds: LEAVES.filter((l) => LEAF_OFFICE[l] === o).map((l) => def.leaves[l].id),
      },
    ]),
  ) as unknown as Record<OfficeSlot, Office>;

  const profile: JurisdictionProfile = {
    ...def.profile,
    areas,
    organisation: {
      unitLabel: def.unitLabel,
      unitLabelPlural: def.unitLabelPlural,
      offices: OFFICES.map((o) => officeOf[o]),
    },
  };

  const officials: WorldOfficial[] = OFFICIAL_KEYS.map((key) => {
    const base = BASE_OFFICIALS[key];
    const mine = def.officials[key];
    const offices = base.offices === "all" ? OFFICES : base.offices;
    return {
      key,
      id: `ofc_${key}`,
      name: mine.name,
      initials: mine.initials,
      picture: pictureOf(mine.name),
      role: base.role,
      // The Assistant is off for everyone until the authority has agreed to AI processing.
      can: {
        ...ROLE_CAPABILITIES[base.role],
        useAssistant: ROLE_CAPABILITIES[base.role].useAssistant && def.profile.assistant.enabled,
      },
      leaves: LEAVES.filter((l) => offices.includes(LEAF_OFFICE[l])),
      all: base.offices === "all",
      officeIds: base.offices === "all" ? [] : base.offices.map((o) => officeOf[o].id),
      reachLabel: mine.reach,
    };
  });

  const academies: WorldAcademy[] = ACADEMY_KEYS.map((key) => {
    const base = BASE_ACADEMIES[key];
    const mine = def.academies[key];
    const prefix = base.licence.status === "applicant" ? def.applicationPrefix : def.licencePrefix;
    const number =
      base.licence.status === "applicant"
        ? `${prefix}-${base.licence.serial}`
        : `${prefix}-${def.licenceCodes[base.leaf]}-${base.licence.serial}`;
    return {
      key,
      id: `aca_${key}`,
      name: mine.name,
      leaf: base.leaf,
      areaId: areaOf[base.leaf].id,
      officeId: officeOf[LEAF_OFFICE[base.leaf]].id,
      place: mine.place,
      sports: base.sports,
      athletes: base.athletes,
      branches: base.branches.map((leaf, i) => ({
        id: `br_${key}_${i + 1}`,
        name: mine.branches[i]!.name,
        areaId: areaOf[leaf].id,
        at: mine.branches[i]!.at,
      })),
      reportsThrough: base.reportsThrough,
      licence: {
        number,
        status: base.licence.status,
        validTo: base.licence.validTo,
        date: base.licence.date,
      },
      band: base.band,
      score: base.score,
      daysOfData: base.daysOfData,
      figuresFrom: base.figuresFrom,
      selfDeclared: base.selfDeclared,
    };
  });

  const academy = (key: AcademyKey) => academies.find((a) => a.key === key)!;
  const official = (key: OfficialKey) => officials.find((o) => o.key === key)!;

  /** Every smallest area at or under an area id. */
  const under = (areaId: string): LeafSlot[] => {
    const direct = LEAVES.filter((l) => areaOf[l].id === areaId);
    if (direct.length) return direct;
    return areas.filter((a) => a.parentId === areaId).flatMap((a) => under(a.id));
  };

  return {
    def,
    authority: def.authority,
    profile,
    now: at(LOCAL_NOW),
    workedOutAt: at(LOCAL_WORKED_OUT_AT),
    liveTick: at(LOCAL_LIVE_TICK),
    at,
    officials,
    academies,
    areaOf,
    officeOf,
    academy,
    academyRef: (key) => ({ id: academy(key).id, name: academy(key).name }),
    official,
    officialRef: (key) => {
      const o = official(key);
      return { id: o.id, name: o.name, initials: o.initials, picture: o.picture };
    },
    pictureOf,
    leavesOf(scope) {
      const office = OFFICES.find((o) => officeOf[o].id === scope);
      if (office) return LEAVES.filter((l) => LEAF_OFFICE[l] === office);
      if (!areas.some((a) => a.id === scope)) return null;
      return under(scope);
    },
  };
}

export const WORLDS: readonly World[] = AUTHORITY_DEFINITIONS.map(build);

export function worldOf(authorityId: string): World {
  return WORLDS.find((w) => w.authority.id === authorityId) ?? WORLDS[0]!;
}
