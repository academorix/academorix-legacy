import { expect, test, type Page } from "@playwright/test";

import { mockForms, openLanding } from "../support/landing";
import { chooseFirstByKeyboard, setChecked } from "../support/ui";

async function fillDemo(page: Page) {
  await page.getByRole("textbox", { name: /Full name/ }).fill("Mariam Test");
  await page.getByRole("textbox", { name: /Work email/ }).fill("mariam@academy.example");
  await page.getByRole("textbox", { name: /Academy name/ }).fill("Test Academy");
  for (const label of ["Your role", "Academy size", "Country"]) {
    await chooseFirstByKeyboard(
      page,
      page.getByRole("button", { name: new RegExp(`${label}\\*$`) }),
    );
  }
  await setChecked(page.getByRole("checkbox", { name: "Football" }));
  await setChecked(page.getByRole("checkbox", { name: /Academorix may contact me/ }));
}

/* Form journeys with /api/forms/* intercepted — Resend is never called. */
test.describe("demo form", () => {
  test("empty submit shows inline errors and sends nothing", async ({ page }) => {
    const posts = await mockForms(page);
    await openLanding(page, "/demo");
    await page.getByRole("button", { name: "Book my demo" }).click();
    await expect(page.getByRole("textbox", { name: /Full name/ })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(page.getByRole("textbox", { name: /Work email/ })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(page.getByRole("textbox", { name: /Full name/ })).toBeFocused();
    expect(posts).toHaveLength(0);
  });

  test("an invalid email is refused client-side", async ({ page }) => {
    const posts = await mockForms(page);
    await openLanding(page, "/demo");
    await page.getByRole("textbox", { name: /Work email/ }).fill("not-an-email");
    await page.getByRole("button", { name: "Book my demo" }).click();
    await expect(page.getByRole("textbox", { name: /Work email/ })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(posts).toHaveLength(0);
  });

  test("a complete form posts once and thanks the visitor", async ({ page }) => {
    const posts = await mockForms(page);
    await openLanding(page, "/demo");
    await fillDemo(page);
    await page.getByRole("button", { name: "Book my demo" }).click();

    await expect(page.getByRole("status").filter({ hasText: "Thanks, Mariam" })).toBeVisible();
    expect(posts).toHaveLength(1);
    expect(posts[0]!.kind).toBe("demo");
    expect(posts[0]!.body).toMatchObject({ email: "mariam@academy.example" });
    expect(posts[0]!.body.website ?? "").toBe(""); // honeypot left empty
  });

  test("a server-side failure shows the alert and keeps the input", async ({ page }) => {
    await mockForms(page, () => ({ status: 503, json: { ok: false, error: "delivery_failed" } }));
    await openLanding(page, "/demo");
    await fillDemo(page);
    await page.getByRole("button", { name: "Book my demo" }).click();
    // FormAlert announces politely (role=status).
    await expect(
      page.getByRole("status").filter({ hasText: "We couldn't send that just now" }),
    ).toBeVisible();
    await expect(page.getByRole("textbox", { name: /Full name/ })).toHaveValue("Mariam Test");
  });
});

test.describe("AI waitlist form", () => {
  test("validates, then joins the list", async ({ page }) => {
    const posts = await mockForms(page);
    await openLanding(page, "/ai");
    const form = page
      .locator("form")
      .filter({ has: page.getByRole("textbox", { name: /Work email/ }) })
      .last();
    await form.scrollIntoViewIfNeeded();
    await form
      .getByRole("button", { name: /waitlist|Join|list/i })
      .last()
      .click();
    await expect(form.getByRole("textbox", { name: /^Name/ })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(form.getByRole("checkbox", { name: /Academorix may email me/ })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(posts).toHaveLength(0);

    await form.getByRole("textbox", { name: /^Name/ }).fill("Omar Test");
    await form.getByRole("textbox", { name: /Work email/ }).fill("omar@academy.example");
    await chooseFirstByKeyboard(page, form.getByRole("button", { name: /Your role/ }));
    await setChecked(form.getByRole("checkbox", { name: "Coach brief" }));
    await setChecked(form.getByRole("checkbox", { name: /Academorix may email me/ }));
    await form
      .getByRole("button", { name: /waitlist|Join|list/i })
      .last()
      .click();
    await expect(
      page.getByRole("status").filter({ hasText: "You're on the list, Omar" }),
    ).toBeVisible();
    expect(posts.map((p) => p.kind)).toEqual(["waitlist"]);
  });
});

test.describe("Start free", () => {
  test("without a console URL, Start free opens the demo form for the Free plan", async ({
    page,
  }) => {
    await openLanding(page, "/");
    const start = page.locator("header").first().getByRole("link", { name: "Start free" });
    const href = await start.getAttribute("href");
    test.skip(!href?.startsWith("/demo"), "this build points Start free at the console sign-up");
    await start.click();
    await expect(page).toHaveURL(/\/demo\?plan=free$/);
    await expect(page.getByRole("button", { name: "Book my demo" })).toBeVisible();
  });
});
