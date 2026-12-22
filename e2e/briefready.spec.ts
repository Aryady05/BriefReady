import { expect, test, type Page } from "playwright/test";

async function checkContrast(page: Page) {
  const pairs = [
    ["--text", "--page", 4.5],
    ["--muted", "--surface", 4.5],
    ["--on-action", "--action", 4.5],
    ["--approved", "--approved-bg", 4.5],
    ["--uncertain", "--uncertain-bg", 4.5],
    ["--missing", "--missing-bg", 4.5],
    ["--text", "--marked", 4.5],
    ["--focus", "--surface", 3],
    ["--line-strong", "--inset", 3],
  ] as const;
  const results = await page.locator(".app").evaluate((app, tokens) => {
    const colors = getComputedStyle(app);
    function luminance(color: string) {
      const hex =
        color.length === 4
          ? `#${[...color.slice(1)].map((digit) => digit + digit).join("")}`
          : color;
      const linear = [1, 3, 5].map((index) => {
        const channel = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
        return channel <= 0.04045
          ? channel / 12.92
          : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
    }
    return tokens.map(([foreground, background, minimum]) => {
      const front = luminance(colors.getPropertyValue(foreground).trim());
      const back = luminance(colors.getPropertyValue(background).trim());
      return {
        foreground,
        background,
        minimum,
        ratio: (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05),
      };
    });
  }, pairs);

  for (const { foreground, background, minimum, ratio } of results) {
    expect(ratio, `${foreground} against ${background}`).toBeGreaterThanOrEqual(
      minimum,
    );
  }
}

test("reviews a redacted request, traces a quote, and copies an edited draft", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.route("**/api/analyze", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      spans: [
        { id: "S1", text: "Build a modern website quickly" },
        { id: "S2", text: "Email [EMAIL]" },
      ],
    });
    await route.fulfill({
      json: {
        checkerMode: "required",
        items: [
          {
            spanId: "S1",
            slot: "deliverables",
            label: "confirmed",
            valueStart: 15,
            valueEnd: 22,
            supported: "yes",
            reason: "explicit requirement",
          },
        ],
      },
    });
  });

  await page.goto("/");
  await checkContrast(page);
  await page.getByRole("button", { name: "Try example" }).click();
  const request = page.getByRole("textbox", { name: "Client request" });
  await expect(request).toHaveValue("Build a modern website quickly");
  await request.fill("Build a modern website quickly. Email test@example.com.");
  await page.getByRole("button", { name: "Analyze request" }).click();

  const review = page.getByRole("tabpanel", { name: "Review" });
  await expect(review.getByText("1 Confirmed")).toBeVisible();
  const deliverables = review.getByRole("listitem").filter({
    has: page.getByRole("heading", { name: "Deliverables", exact: true }),
  });
  await deliverables.getByText("Why this label", { exact: true }).click();
  await expect(
    deliverables.getByText("Concrete pattern", { exact: true }),
  ).toBeVisible();
  await expect(deliverables.getByText("Yes", { exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "Review" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Brief" })).toBeFocused();
  const original = page.getByRole("region", { name: "Original request" });
  await page.getByRole("button", { name: "Show quote" }).click();
  const quote = original.getByRole("button", { name: /^website\./u });
  await expect(quote).toBeFocused();
  await quote.press("Enter");

  const field = page.getByRole("textbox", { name: "Deliverables" });
  await expect(field).toBeFocused();
  await field.fill("Website and migration");
  await expect(page.getByText("Differs from client wording")).toBeVisible();
  await expect(quote).toHaveClass(/source-active/u);
  await page.getByRole("tab", { name: "Checklist" }).click();
  await expect(page.getByRole("textbox", { name: "Deliverables" })).toHaveValue(
    "Website and migration",
  );
  await expect(
    page.getByText("Entered by you (not from client)"),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Copy format" })
    .selectOption("markdown");
  await page.getByRole("button", { name: "Copy all" }).click();
  await expect(page.getByText("All outputs copied.")).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("## Questions for the client");
  expect(copied).toContain("Added by you, not from the client request");
  expect(copied).not.toContain("test@example.com");

  await page.setViewportSize({ width: 320, height: 780 });
  await page.getByRole("button", { name: "Switch color theme" }).click();
  await expect(page.locator(".app")).toHaveAttribute("data-theme", "dark");
  await checkContrast(page);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});
