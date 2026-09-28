import type {
  Account,
  BusinessEntity,
  BusinessEntityId,
  BusinessEntityStatus,
  BusinessEntityType,
  Id,
} from "@academorix/domain";

/*
 * FIXTURE adapter for the settings area — the account, its business entities, its
 * academies, and per-scope settings values. In memory, like the fixture API: a reload
 * resets it. Served to screens through Refine's data provider (resources `account`,
 * `business-entities`, `academies`, `scope-settings`), so swapping in the real service
 * later changes the provider, not the pages. No network.
 */

export type AcademyStatus = "active" | "setup" | "suspended";

export interface AcademyRow {
  id: Id<"tenant">;
  slug: string;
  name: string;
  businessType: string;
  status: AcademyStatus;
  brandColor: string;
}

export type SettingsValues = Record<string, string | number | boolean | readonly string[] | null>;

const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
const clone = <T>(v: T): T => structuredClone(v);

let account: Account = { id: "acc_elite", name: "Elite Sports Group", tenantIds: ["ten_elite"] };

let entities: BusinessEntity[] = [
  {
    id: "ent_elite_llc",
    accountId: "acc_elite",
    legalName: "Elite Sports Academy LLC",
    country: "AE",
    type: "company",
    vatNumber: "100234567800003",
    crNumber: "CN-2231456",
    address: "Al Wasl Rd, Dubai",
    status: "active",
    assignedScopeIds: ["scp_org_sport"],
  },
  {
    id: "ent_aquatics_ksa",
    accountId: "acc_elite",
    legalName: "Elite Aquatics Arabia Co.",
    country: "SA",
    type: "company",
    vatNumber: null,
    crNumber: "1010987654",
    address: "King Fahd Rd, Riyadh",
    status: "active",
    assignedScopeIds: ["scp_org_aquatics"],
  },
  {
    id: "ent_haddad",
    accountId: "acc_elite",
    legalName: "Omar Haddad",
    country: "AE",
    type: "individual",
    vatNumber: null,
    crNumber: null,
    address: "Dubai",
    status: "archived",
    assignedScopeIds: [],
  },
];

const academies: AcademyRow[] = [
  {
    id: "ten_elite",
    slug: "elite",
    name: "Elite Sports Academy",
    businessType: "Multi-sport academy",
    status: "active",
    brandColor: "#0E7C66",
  },
  {
    id: "ten_elite_tennis",
    slug: "elite-tennis",
    name: "Elite Tennis Academy",
    businessType: "Single-sport academy",
    status: "setup",
    brandColor: "#B45309",
  },
];

const settings = new Map<string, SettingsValues>();
let seq = 1;

export const fixtureSettings = {
  async account(): Promise<Account> {
    await wait();
    return clone(account);
  },
  async renameAccount(name: string): Promise<Account> {
    await wait();
    if (!name.trim()) throw Object.assign(new Error("Enter an account name."), { statusCode: 400 });
    account = { ...account, name: name.trim() };
    return clone(account);
  },
  async entities(): Promise<BusinessEntity[]> {
    await wait();
    return clone(entities);
  },
  async createEntity(input: {
    legalName: string;
    country: string;
    type: BusinessEntityType;
    vatNumber: string | null;
    crNumber: string | null;
    address: string;
  }): Promise<BusinessEntity> {
    await wait();
    const e: BusinessEntity = {
      id: `ent_${Date.now().toString(36)}${seq++}` as BusinessEntityId,
      accountId: account.id,
      status: "active",
      assignedScopeIds: [],
      ...input,
    };
    entities = [...entities, e];
    return clone(e);
  },
  async updateEntity(
    id: string,
    patch: Partial<Omit<BusinessEntity, "id" | "accountId">>,
  ): Promise<BusinessEntity> {
    await wait();
    const e = entities.find((x) => x.id === id);
    if (!e) throw Object.assign(new Error("Entity not found."), { statusCode: 404 });
    const next = { ...e, ...patch };
    entities = entities.map((x) => (x.id === id ? next : x));
    return clone(next);
  },
  async setEntityStatus(id: string, status: BusinessEntityStatus) {
    return fixtureSettings.updateEntity(id, { status });
  },
  async academies(): Promise<AcademyRow[]> {
    await wait();
    return clone(academies);
  },
  /** `key` = `<scopeId|tenant>:<page>`. */
  async settings(key: string): Promise<SettingsValues> {
    await wait(80);
    return clone(settings.get(key) ?? {});
  },
  async saveSettings(key: string, values: SettingsValues): Promise<SettingsValues> {
    await wait();
    const next = { ...(settings.get(key) ?? {}), ...values };
    settings.set(key, next);
    return clone(next);
  },
};
