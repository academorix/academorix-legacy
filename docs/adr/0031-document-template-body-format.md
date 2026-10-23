# 0031 — Document template body format: plain text with a small Markdown subset

- Status: Accepted
- Date: 2026-10-23
- Deciders: agent-care (row 15.24, ACA-223)
- Refines: `services/care/documents` (versioned templates, `signingCanonical`)

## Context

Row 15.24 asks for a rich-text (Tiptap) template editor. A template body is SHA-256-hashed into
`signingCanonical` for every e-signature, and the same text is rendered on the console preview and the
mobile signing screen. Storing HTML or ProseMirror JSON would change what is hashed, need a sanitiser on
every renderer and a second rich-text renderer on React Native, and make old signed versions read
differently from new ones.

## Decision

1. The body stays **plain text**. Three marks are recognised: a line starting `# ` is a heading, a line
   starting `- ` is a bullet, `**words**` is bold. Blank lines separate paragraphs. Anything else renders
   literally.
2. One parser, `templateBlocks` in `@academorix/domain`, feeds every renderer (console `TemplateText`,
   mobile `components/care/template-text.tsx`). Renderers emit text nodes only — no HTML injection.
3. The console editor is the existing textarea plus a toolbar (heading, bullet, bold, insert field at the
   cursor) built on pure edit helpers (`toggleLinePrefix`, `toggleBold`, `insertAtSelection`).
4. No new dependency. A WYSIWYG editor (Tiptap with its Markdown extension) can replace the textarea later
   without a migration, as long as it reads and writes this subset.

## Consequences

- `signingCanonical`, stored versions and existing signatures are unchanged; old bodies render as before
  (paragraphs only).
- The signer agrees to the exact characters stored, including the `#`, `-` and `**` marks; the rendered
  view is presentation only.
- More formatting (links, tables, numbered lists) needs this ADR amended and every renderer updated.
