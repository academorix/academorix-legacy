import type { HttpRoutes } from "./routes";

/*
 * The hand-written half of the Coach Studio route table. `routes-studio.ts` is generated (from
 * tools/scripts/data/contract-parts/studio.json); these routes stay by hand because they do not
 * fit its forms: the two archive routes answer a constant (`{ archived: true }`) and the formation
 * route calls create or update by whether the input has an id. Spread into `HTTP_ROUTES`
 * (routes.ts) beside `STUDIO_ROUTES`.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const STUDIO_CUSTOM_ROUTES: HttpRoutes = {
  saveStudioFormation: {
    service: "studio",
    endpoint: "POST /studio/formations",
    impl: (c) => (i) => {
      const fields = {
        idempotencyKey: i.idempotencyKey,
        name: i.name,
        area: i.area,
        phase: i.phase,
        slots: i.slots.map((s) => ({ ...s })),
      };
      return wire(
        i.id
          ? c.enc.studio.updateStudioFormation(i.id, { ...fields, version: i.version ?? 0 })
          : c.enc.studio.createStudioFormation({
              ...fields,
              sportKey: i.sportKey,
              format: i.format,
            }),
      );
    },
  },
  archiveStudioProp: {
    service: "studio",
    endpoint: "PUT /studio/props/:id/archive",
    impl: (c) => async (i) => {
      await c.enc.studio.archiveStudioProp(i.id, { idempotencyKey: i.idempotencyKey });
      return { archived: true } as const;
    },
  },
  archiveStudioItem: {
    service: "studio",
    endpoint: "PUT /studio/items/:kind/:id/archive",
    impl: (c) => async (i) => {
      await c.enc.studio.archiveStudioItem(i.kind, i.id, { idempotencyKey: i.idempotencyKey });
      return { archived: true } as const;
    },
  },
};
