// repo-check adapter: the agent and rule projections match their one source (F27).
// Report-only: nothing here is blocking. Rules:
//   missing            a projection of a source has not been written
//   hand-edited        a generated file differs from what its source renders
//   unmarked           a hand-written file stands where a source projects
//   orphan             a generated file whose source no longer projects there
//   bad-source         an agent source whose front matter or bodies cannot be used
//   bad-rule           a rule whose front matter cannot be read
//   rule-front-matter  a rule without neutral title and description (info)
import { diskOptions, findingsFor, loadTree } from "../agents-sync.mjs";

export async function run({ root }) {
  return findingsFor(loadTree(root), diskOptions(root));
}
