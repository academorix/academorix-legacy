import { defineStrings } from "../../functions/website/i18n.function";

/* The sidebar's own Website words (the labels themselves are in the shared catalog: `ops.nav.website*`). */
export const navStrings = defineStrings(
  {
    waiting:
      "{count, plural, one {# change waiting for approval} other {# changes waiting for approval}}",
    readOnly: "Read only",
    readOnlyItem: "{page}, read only",
    openGroup: "Show the pages of {group}",
  },
  {
    waiting:
      "{count, plural, zero {لا تغييرات بانتظار الموافقة} one {تغيير واحد بانتظار الموافقة} two {تغييران بانتظار الموافقة} few {# تغييرات بانتظار الموافقة} many {# تغييرًا بانتظار الموافقة} other {# تغيير بانتظار الموافقة}}",
    readOnly: "للقراءة فقط",
    readOnlyItem: "{page}، للقراءة فقط",
    openGroup: "اعرض صفحات {group}",
  },
);
