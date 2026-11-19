/*
 * The Academorix blocks in the page editor. One block per widget (blocks/<slug>/block.json registers
 * them on the server, which also renders them). The editor shows a quiet placeholder and the block's
 * settings. It never loads a widget, so editing a page makes no request to Academorix.
 * Plain ES5: there is no build step.
 */
(function (wp, cfg) {
  "use strict";
  if (!wp || !cfg) {
    return;
  }
  const el = wp.element.createElement;
  const useBlockProps = wp.blockEditor.useBlockProps;
  const InspectorControls = wp.blockEditor.InspectorControls;
  const PanelBody = wp.components.PanelBody;
  const SelectControl = wp.components.SelectControl;
  const TextControl = wp.components.TextControl;
  const Button = wp.components.Button;
  const t = cfg.strings;

  function themeButtons(value, onChange) {
    const options = [
      ["auto", t.visitor],
      ["light", t.light],
      ["dark", t.dark],
    ];
    return el(
      "div",
      { className: "academorix-seg", role: "group", "aria-label": t.theme },
      options.map(function (o) {
        return el(
          Button,
          {
            key: o[0],
            variant: value === o[0] ? "primary" : "secondary",
            "aria-pressed": value === o[0],
            onClick: function () {
              onChange(o[0]);
            },
          },
          o[1],
        );
      }),
    );
  }

  function languageOptions() {
    const out = [{ value: "auto", label: t.followPage }];
    Object.keys(cfg.languages).forEach(function (code) {
      out.push({ value: code, label: cfg.languages[code] });
    });
    return out;
  }

  /* The board's warnings: a key that does not fit says so, with the way to fix it. */
  function warning(status) {
    let text = "";
    if ("unconfigured" === status) {
      text = t.unconfigured;
    } else if ("moved" === status || "not_listed" === status) {
      text = t.notListed;
    } else if ("revoked" === status) {
      text = t.revoked.replace("%s", cfg.revokedAt || "");
    }
    if (!text) {
      return null;
    }
    const toKeys = "moved" === status || "not_listed" === status;
    return el(
      "p",
      {
        className:
          "academorix-warning academorix-warning-" + ("revoked" === status ? "bad" : "warn"),
        role: "note",
      },
      text + " ",
      el(
        "a",
        toKeys
          ? { href: cfg.keysUrl, target: "_blank", rel: "noopener noreferrer" }
          : { href: cfg.settingsUrl },
        toKeys ? t.fixInAcademorix : t.connect,
      ),
    );
  }

  /* The block's edit component, one for every widget (the block's name says which). */
  function Edit(props) {
    const slug = String(props.name).replace("academorix/", "");
    const label = cfg.kinds[slug] || slug;
    const a = props.attributes;
    const set = props.setAttributes;
    const blockProps = useBlockProps({ className: "academorix-block" });
    return el(
      "div",
      blockProps,
      el(
        InspectorControls,
        null,
        el(
          PanelBody,
          { title: label, initialOpen: true },
          el(TextControl, {
            label: t.branch,
            value: a.branch,
            onChange: function (v) {
              set({ branch: v.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) });
            },
            __nextHasNoMarginBottom: true,
          }),
          el(
            "div",
            { className: "academorix-field" },
            el("span", { className: "academorix-label" }, t.theme),
            themeButtons(a.theme, function (v) {
              set({ theme: v });
            }),
          ),
          el(SelectControl, {
            label: t.language,
            value: a.lang,
            options: languageOptions(),
            onChange: function (v) {
              set({ lang: v });
            },
            __nextHasNoMarginBottom: true,
          }),
        ),
      ),
      el("span", { className: "academorix-block-label" }, t.brand + " · " + label),
      warning(cfg.status),
    );
  }

  Object.keys(cfg.kinds).forEach(function (slug) {
    wp.blocks.registerBlockType("academorix/" + slug, {
      edit: Edit,
      save: function () {
        return null;
      },
    });
  });
})(window.wp, window.academorixWidgets);
