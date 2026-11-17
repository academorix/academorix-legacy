import { beforeEach, describe, expect, it, vi } from "vitest";

const haptics = vi.hoisted(() => ({
  notificationAsync: vi.fn(async () => undefined),
  NotificationFeedbackType: { Success: "success", Warning: "warning", Error: "error" },
}));
vi.mock("./haptics", () => haptics);
// The shared core without the whole hooks barrel (no React in this node test).
vi.mock("@academorix/api/react", async () => ({
  ...(await import("../../../packages/academorix/api/src/react/run-mutation")),
}));

import { ApiError } from "@academorix/api";

import { runMutation } from "./run-mutation";

/* Plan F23: the app's one write helper (haptic + toast), twin of the console's. */

const t = ((key: string) => key) as never;
const toast = { show: vi.fn() };

beforeEach(() => {
  toast.show.mockClear();
  haptics.notificationAsync.mockClear();
});

describe("runMutation", () => {
  it("feels and shows a success, and returns the value", async () => {
    const r = await runMutation(toast, t, async () => 5, {
      success: "mobile.feedback.wentWrong",
      failure: "mobile.feedback.wentWrong",
    });
    expect(r).toEqual({ ok: true, value: 5 });
    expect(haptics.notificationAsync).toHaveBeenCalledWith("success");
    expect(toast.show).toHaveBeenCalledWith({
      variant: "success",
      label: "mobile.feedback.wentWrong",
      description: undefined,
    });
  });

  it("shows the server's words for an API refusal, with the error haptic", async () => {
    const error = new ApiError("invalid_argument", "Enter a name.");
    const r = await runMutation(toast, t, () => Promise.reject(error), {
      success: "mobile.feedback.wentWrong",
      failure: "mobile.feedback.changedMeanwhile",
    });
    expect(r).toEqual({ ok: false, error });
    expect(haptics.notificationAsync).toHaveBeenCalledWith("error");
    expect(toast.show).toHaveBeenCalledWith({
      variant: "danger",
      label: "mobile.feedback.changedMeanwhile",
      description: "Enter a name.",
    });
  });

  it("says the record changed in the meantime for aborted", async () => {
    await runMutation(toast, t, () => Promise.reject(new ApiError("aborted", "version")), {
      success: "mobile.feedback.wentWrong",
      failure: "mobile.feedback.wentWrong",
      describe: () => "never used for a reload",
    });
    expect(toast.show.mock.calls[0]![0].description).toBe("mobile.feedback.changedMeanwhile");
  });

  it("uses the generic line for anything else, and a screen's own words when given", async () => {
    await runMutation(toast, t, () => Promise.reject(new TypeError("Network request failed")), {
      success: "mobile.feedback.wentWrong",
      failure: "mobile.feedback.wentWrong",
    });
    expect(toast.show.mock.calls[0]![0].description).toBe("mobile.feedback.wentWrong");
    await runMutation(toast, t, () => Promise.reject(new ApiError("failed_precondition", "x")), {
      success: "mobile.feedback.wentWrong",
      failure: "mobile.feedback.wentWrong",
      describe: () => "Friendly words",
    });
    expect(toast.show.mock.calls[1]![0].description).toBe("Friendly words");
  });
});
