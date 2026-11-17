# Add-ons

The add-on manifest (ADR 0049, narrowed by ADR 0053): the decisions a person writes for each add-on,
as data. `manifest.ts` holds the type, `manifests.ts` the first manifests (e-signatures are built in
on every plan, so they have none). Nothing reads these at run time; the add-on generator and its
check read them, and the facts about an add-on's code come from the catalogues, not from here.
