// Academorix file contract:
// Purpose: the few path edits the generic worker rewrite cannot make (the Python src layout, a depth below the repo root).
// Boundary: data only; each entry names the file by its NEW path; applied once (an entry whose `to` is already present counts as applied).
// Runtime: node
// Governing contract: .generated/structure/worker.json

const W = "workers/vision/video-analysis";

/** @type {{ file: string, from: string, to: string, note: string, all?: boolean }[]} */
export const workerFixups = [
  {
    file: `${W}/pyproject.toml`,
    from: '[tool.setuptools.packages.find]\ninclude = ["worker*"]',
    to: '[tool.setuptools.packages.find]\nwhere = ["src"]\ninclude = ["worker*"]',
    note: "the package lives in src/ (src layout)",
  },
  {
    file: `${W}/pyproject.toml`,
    from: 'pythonpath = ["."]',
    to: 'pythonpath = ["src"]',
    note: "pytest imports the package from src/",
  },
  ...["Dockerfile", "Dockerfile.cpu", "Dockerfile.gpu"].map((f) => ({
    file: `${W}/${f}`,
    from: "COPY worker ./worker",
    to: "COPY src ./src",
    all: true,
    note: "the images copy the src folder",
  })),
  {
    file: `${W}/runway.yaml`,
    from: "$schema=../../packages/academorix/cli/",
    to: "$schema=../../../packages/academorix/cli/",
    note: "one folder deeper",
  },
  {
    file: `${W}/tests/test_build_context.py`,
    from: '"worker", "tests", "./"',
    to: '"src", "tests", "./"',
    note: "the images copy src/, not worker/",
  },
  ...[
    '"worker/.env.local"',
    '"worker/detectors/rfdetr.onnx"',
    '"worker/batch.py"',
    '"worker/detectors/weights.py"',
    '"worker/skills/run.py"',
  ].map((lit) => ({
    file: `${W}/tests/test_build_context.py`,
    from: lit,
    to: lit.replace('"worker/', '"src/worker/'),
    all: true,
    note: "the context holds src/worker/",
  })),
  ...["test_clips", "test_goal_save_events", "test_skills_counters", "test_schema_fixture"].map(
    (t) => ({
      file: `${W}/tests/${t}.py`,
      from: "Path(__file__).parents[3]",
      to: "Path(__file__).parents[4]",
      note: "the worker is one folder deeper (workers/vision/video-analysis)",
    }),
  ),
  {
    file: `${W}/tests/test_fake_pipeline.py`,
    from: "HERE.parents[2]",
    to: "HERE.parents[3]",
    note: "same",
  },
  {
    file: `${W}/README.md`,
    from: " ../../packages/",
    to: " ../../../packages/",
    all: true,
    note: "the worker is one folder deeper",
  },
  {
    file: `${W}/README.md`,
    from: "(cd ../.. &&",
    to: "(cd ../../.. &&",
    note: "same",
  },
];
