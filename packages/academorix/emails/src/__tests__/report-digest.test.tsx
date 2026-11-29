import { describe, expect, it } from "vitest";

import { renderEmail, ReportDigestEmail, type ReportDigestEmailProps } from "../index";

const base = (ReportDigestEmail as unknown as { PreviewProps: ReportDigestEmailProps })
  .PreviewProps;

describe("report-digest", () => {
  it("shows the headline figures, the preview rows and how many more", async () => {
    const out = await renderEmail("report-digest", base);
    expect(out.subject).toBe("Weekly attendance by team · Elite Sports Academy");
    expect(out.html).toContain("U12 Girls");
    expect(out.text).toContain("And 2 more rows in the full report.");
    expect(out.text).toContain("Every Monday at 07:00");
  });

  it("says when nothing happened, and mentions an attached CSV", async () => {
    const out = await renderEmail("report-digest", {
      ...base,
      preview: { columns: [], rows: [] },
      totalRows: 0,
      attachmentName: "attendance-2026-09-01-to-2026-09-28.csv",
    });
    expect(out.text).toContain("Nothing to report for this period.");
    expect(out.text).toContain("attached as attendance-2026-09-01-to-2026-09-28.csv");
  });
});
