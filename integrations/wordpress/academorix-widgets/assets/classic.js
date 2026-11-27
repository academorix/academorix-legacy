/*
 * The classic editor's "Insert" button: puts [academorix widget="<slug>"] where the cursor is.
 */
(function ($) {
  "use strict";
  $(function () {
    $("#academorix-classic-add").on("click", function () {
      const slug = String($("#academorix-classic-kind").val() || "");
      if (
        !/^[a-z-]{3,12}$/.test(slug) ||
        !window.wp ||
        !window.wp.media ||
        !window.wp.media.editor
      ) {
        return;
      }
      window.wp.media.editor.insert('[academorix widget="' + slug + '"]');
    });
  });
})(window.jQuery);
