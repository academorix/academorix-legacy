/*
 * The whole package is product-free: id kinds arrive as a prefix map. A product binds the id-aware
 * helpers once (`definePublicIds`, `defineEntityIds`, `defineTenantContext`) in its own code and
 * imports them from there.
 */
export * from "./core";
