import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { branchForm, type BranchFormContext } from "@academorix/forms/schemas";

import { defineResource, scalarOf, type CatalogueRow } from "./define-resource";

/* Plan F19: a resource declared from catalogue rows and a form definition. */

interface BranchRow {
  id: string;
  name: string;
  city: string;
  capacity: number | null;
  active: boolean;
}

const row = (key: string, write: boolean, permission: string[] = []): CatalogueRow => ({
  key,
  resource: "branches",
  permission,
  write,
});

const ctx: BranchFormContext = {
  organizations: [
    { organization: { scopeId: "org_1", name: "Main" } },
    { organization: { scopeId: "org_2", name: "Second" } },
  ],
  regions: [{ id: "reg_1", name: "Dubai", currency: "AED" }],
};

const hooksModule = {
  useBranches: () => null,
  useCreateBranch: () => null,
  useSaveBranch: () => null,
  useOther: () => null,
  notAHook: 3,
};

const sample = () =>
  defineResource<BranchRow, typeof branchForm, typeof hooksModule>({
    resource: "branches",
    noun: "branch",
    plural: "branches",
    catalogue: {
      list: row("structure.listBranches", false),
      create: row("structure.createBranch", true, ["structure.branch.create"]),
      update: row("structure.updateBranch", true, ["structure.branch.edit"]),
    },
    columns: [
      { id: "name", header: "Name" },
      { id: "city", header: "City", sortable: false },
      { id: "capacity", header: "Capacity", align: "end" },
      { id: "active", header: "Active", value: (r) => (r.active ? "Yes" : "No") },
    ],
    filters: [
      {
        id: "city",
        label: "City",
        allLabel: "All cities",
        options: [
          { id: "Dubai", label: "Dubai" },
          { id: "Doha", label: "Doha" },
        ],
      },
    ],
    form: branchForm,
    hooks: { list: "useBranches", create: "useCreateBranch", update: "useSaveBranch" },
  });

const rows: BranchRow[] = [
  { id: "b1", name: "Marina", city: "Dubai", capacity: 120, active: true },
  { id: "b2", name: "West", city: "Doha", capacity: null, active: false },
];

describe("defineResource columns", () => {
  it("reads each column's value from the row, and keeps an explicit one", () => {
    const { columns } = sample();
    assert.deepEqual(
      columns.map((c) => c.value?.(rows[0]!)),
      ["Marina", "Dubai", 120, "Yes"],
    );
    assert.equal(columns[2]!.value?.(rows[1]!), null);
  });

  it("makes the first column primary unless the page picked one", () => {
    const { columns } = sample();
    assert.deepEqual(
      columns.map((c) => c.isPrimary === true),
      [true, false, false, false],
    );
    const picked = defineResource<BranchRow>({
      resource: "branches",
      noun: "branch",
      plural: "branches",
      catalogue: { list: row("structure.listBranches", false) },
      columns: [
        { id: "name", header: "Name" },
        { id: "city", header: "City", isPrimary: true },
      ],
      hooks: { list: "useBranches" },
    });
    assert.deepEqual(
      picked.columns.map((c) => c.isPrimary === true),
      [false, true],
    );
  });

  it("hands the table its props", () => {
    const props = sample().tableProps();
    assert.equal(props.csvFilename, "branches");
    assert.equal(props.tableId, "branches");
    assert.equal(props.columns.length, 4);
  });
});

describe("defineResource filters", () => {
  it("matches the row's field against the chosen option", () => {
    const [city] = sample().filters;
    assert.deepEqual(
      rows.filter((r) => city!.match!(r, "Doha")).map((r) => r.id),
      ["b2"],
    );
  });
});

describe("defineResource form fields", () => {
  it("derives the kit's fields from the form definition", () => {
    const fields = sample().fields(ctx);
    assert.deepEqual(
      fields.map((f) => `${f.name}:${f.kind}`),
      [
        "name:text",
        "organizationScopeId:select",
        "city:text",
        "address:text",
        "regionId:select",
        "sports:multiselect",
        "capacity:number",
        "facilities:textarea",
      ],
    );
    const name = fields.find((f) => f.name === "name")!;
    assert.equal(name.required, true);
    assert.equal(name.wide, true);
    const capacity = fields.find((f) => f.name === "capacity")!;
    assert.equal(capacity.kind === "number" && capacity.min, 1);
  });

  it("takes each field's rule from the schema", () => {
    const fields = sample().fields(ctx);
    const values = {
      name: "",
      organizationScopeId: "org_1",
      city: "Dubai",
      address: "",
      regionId: "reg_1",
      sports: ["football"],
      capacity: 0,
      facilities: "",
    };
    const rule = (name: string) => fields.find((f) => f.name === name)!.validate!(null, values);
    assert.equal(rule("name"), "Enter name.");
    assert.equal(rule("capacity"), "Must be at least 1.");
    assert.equal(rule("city"), null);
  });

  it("has no fields without a form", () => {
    const readOnly = defineResource<BranchRow>({
      resource: "branches",
      noun: "branch",
      plural: "branches",
      catalogue: { list: row("structure.listBranches", false) },
      columns: [{ id: "name", header: "Name" }],
      hooks: { list: "useBranches" },
    });
    assert.deepEqual(readOnly.fields(undefined as never), []);
  });
});

describe("defineResource hooks, permissions and options", () => {
  it("finds the named hooks in the hooks module", () => {
    const found = sample().hooksFrom(hooksModule);
    assert.equal(found.list, hooksModule.useBranches);
    assert.equal(found.create, hooksModule.useCreateBranch);
    assert.equal(found.update, hooksModule.useSaveBranch);
    assert.equal(found.remove, undefined);
  });

  it("refuses a name the module does not export as a hook", () => {
    const def = defineResource<BranchRow, typeof branchForm, typeof hooksModule>({
      resource: "branches",
      noun: "branch",
      plural: "branches",
      catalogue: { list: row("structure.listBranches", false) },
      columns: [{ id: "name", header: "Name" }],
      hooks: { list: "notAHook" },
    });
    assert.throws(() => def.hooksFrom(hooksModule), /not a hook/);
  });

  it("reads each slot's permissions from its catalogue row", () => {
    assert.deepEqual(sample().permissions, {
      list: [],
      create: ["structure.branch.create"],
      update: ["structure.branch.edit"],
    });
  });

  it("leaves out a write the catalogue has no row for, or the person does not hold", () => {
    const def = sample();
    const noop = async () => undefined;
    const handlers = {
      list: { data: rows, isPending: false, isError: false, error: null, refetch: noop },
      create: noop,
      update: noop,
      remove: noop,
    };
    const all = def.options(handlers);
    assert.deepEqual(Object.keys(all).sort(), ["create", "list", "noun", "plural", "update"]);
    const some = def.options(handlers, (p) => p === "structure.branch.create");
    assert.deepEqual(Object.keys(some).sort(), ["create", "list", "noun", "plural"]);
  });
});

describe("defineResource declaration checks", () => {
  const base = {
    resource: "branches",
    noun: "branch",
    plural: "branches",
    columns: [{ id: "name", header: "Name" }],
    hooks: { list: "useBranches" },
  } as const;

  it("refuses a catalogue row of another resource", () => {
    assert.throws(
      () =>
        defineResource<BranchRow>({
          ...base,
          catalogue: { list: { ...row("x.list", false), resource: "venues" } },
        }),
      /belongs to venues/,
    );
  });

  it("refuses a list row that is a write and a write row that is a read", () => {
    assert.throws(
      () => defineResource<BranchRow>({ ...base, catalogue: { list: row("x.list", true) } }),
      /is a write/,
    );
    assert.throws(
      () =>
        defineResource<BranchRow, typeof branchForm>({
          ...base,
          form: branchForm,
          catalogue: { list: row("x.list", false), create: row("x.create", false) },
          hooks: { list: "useBranches", create: "useCreate" },
        }),
      /is a read/,
    );
  });

  it("refuses a write row without a form, and two columns of one id", () => {
    assert.throws(
      () =>
        defineResource<BranchRow>({
          ...base,
          catalogue: { list: row("x.list", false), create: row("x.create", true) },
        }),
      /need a form/,
    );
    assert.throws(
      () =>
        defineResource<BranchRow>({
          ...base,
          columns: [
            { id: "name", header: "Name" },
            { id: "name", header: "Again" },
          ],
          catalogue: { list: row("x.list", false) },
        }),
      /two columns are called name/,
    );
  });
});

describe("scalarOf", () => {
  it("passes strings and numbers, spells booleans and drops the rest", () => {
    assert.equal(scalarOf("a"), "a");
    assert.equal(scalarOf(3), 3);
    assert.equal(scalarOf(true), "true");
    assert.equal(scalarOf(null), null);
    assert.equal(scalarOf({ a: 1 }), null);
  });
});
