/**
 * Upload the downloadable template files and attach each one to its `template` document.
 *
 *   npx sanity exec scripts/upload-templates.ts --with-user-token -- <dir>
 *
 * <dir> holds academorix-<slug>.docx (English) and academorix-<slug>-ar.docx (Arabic).
 * Runs with the logged-in user's token (never printed). Safe to re-run: it replaces the file.
 */
import { createReadStream, existsSync } from "node:fs";
import { basename, join } from "node:path";
import { getCliClient } from "sanity/cli";

const dir = process.argv.at(-1);
if (!dir || !existsSync(dir)) throw new Error("Pass the folder that holds the .docx files.");

const client = getCliClient({ apiVersion: "2025-08-15" });
const docs = await client.fetch<{ _id: string; language: string; slug: string }[]>(
  `*[_type == "template" && !(_id in path("drafts.**"))]{_id, language, "slug": slug.current}`,
);

for (const doc of docs) {
  const file = join(dir, `academorix-${doc.slug}${doc.language === "ar" ? "-ar" : ""}.docx`);
  if (!existsSync(file)) {
    console.log(`skip  ${doc._id}  (no ${basename(file)})`);
    continue;
  }
  const asset = await client.assets.upload("file", createReadStream(file), {
    filename: basename(file),
    contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  await client
    .patch(doc._id)
    .set({ file: { _type: "file", asset: { _type: "reference", _ref: asset._id } } })
    .commit();
  console.log(`done  ${doc._id}  ←  ${basename(file)}`);
}
