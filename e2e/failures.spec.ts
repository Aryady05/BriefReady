import { expect, test } from "playwright/test";

const item = {
  spanId: "S1",
  slot: "pages_screens",
  label: "confirmed",
  valueStart: 6,
  valueEnd: 14,
  reason: "explicit requirement",
  supported: "yes",
};
for (const scenario of [
  "timeout",
  "malformed",
  "invalid schema",
  "unknown span",
  "invalid offsets",
  "checker failure",
  "offline",
] as const) {
  test(`safe UI after ${scenario}`, async ({ page }) => {
    await page.goto("/");
    await page.route("**/api/analyze", async (route) => {
      switch (scenario) {
        case "offline":
          return route.abort("internetdisconnected");
        case "timeout":
          return route.fulfill({
            status: 503,
            json: { error: "Injected timeout" },
          });
        case "malformed":
          return route.fulfill({ contentType: "application/json", body: "{" });
        case "invalid schema":
          return route.fulfill({ json: { items: "invalid" } });
        default:
          return route.fulfill({
            json: {
              checkerMode: "required",
              items: [
                {
                  ...item,
                  ...(scenario === "unknown span" ? { spanId: "S999" } : {}),
                  ...(scenario === "invalid offsets" ? { valueEnd: 9999 } : {}),
                  ...(scenario === "checker failure"
                    ? { supported: "unavailable" }
                    : {}),
                },
              ],
            },
          });
      }
    });
    await page
      .getByRole("textbox", { name: "Client request" })
      .fill("Build 15 pages");
    await page.getByRole("button", { name: "Analyze request" }).click();
    if (scenario === "malformed" || scenario === "invalid schema") {
      await expect(
        page
          .getByRole("region", { name: "Original request" })
          .getByRole("alert"),
      ).toHaveText("The request could not be analyzed. Please try again.");
      await expect(
        page.getByRole("textbox", { name: "Client request" }),
      ).toHaveValue("Build 15 pages");
      await expect(
        page.getByRole("button", { name: "Analyze request" }),
      ).toBeEnabled();
      await expect(
        page.getByText("Limited mode: pattern rules only"),
      ).toHaveCount(0);
      return;
    }
    await expect(
      page.getByRole("button", { name: "Edit request" }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("group", { name: "Review status" })
        .locator(".status-confirmed"),
    ).toHaveText("✓0 Confirmed");
    if (scenario === "timeout" || scenario === "offline")
      await expect(
        page.getByText("Limited mode: pattern rules only"),
      ).toBeVisible();
    if (scenario === "checker failure")
      await expect(
        page.getByText("checker unavailable", { exact: true }),
      ).toBeVisible();
    if (scenario === "unknown span" || scenario === "invalid offsets") {
      await expect(
        page.getByRole("button", { name: "15 pages", exact: true }),
      ).toHaveCount(1);
      await expect(
        page.getByText("Incomplete AI analysis.", { exact: false }),
      ).toBeVisible();
      await expect(
        page.getByText(
          "The AI did not return this evidence. A local pattern found it for review.",
          { exact: true },
        ),
      ).toBeVisible();
    }
    await page.getByRole("tab", { name: "Brief" }).click();
    await expect(
      page.getByRole("textbox", { name: "Pages and screens" }),
    ).toHaveValue("To be confirmed");
  });
}

test("empty and short requests retain a usable interface", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/analyze", async (route) => {
    calls++;
    await route.fulfill({ json: { checkerMode: "required", items: [] } });
  });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Analyze request" }),
  ).toBeDisabled();
  expect(calls).toBe(0);
  await page.getByRole("textbox", { name: "Client request" }).fill("Need app");
  await page.getByRole("button", { name: "Analyze request" }).click();
  await expect(
    page.getByText("Request names almost nothing concrete"),
  ).toBeVisible();
  await expect(page.locator(".review-list .status-missing")).toHaveCount(9);
  expect(calls).toBe(1);
});
