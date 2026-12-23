import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "playwright/test";

for (const theme of ["light", "dark"] as const) {
  for (const state of [
    "empty",
    "results",
    "error",
    "incomplete",
    "limited",
  ] as const) {
    test(`axe ${state} ${theme}`, async ({ page }, testInfo) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.route("**/api/analyze", async (route) => {
        if (state === "error")
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: "invalid JSON",
          });
        if (state === "limited")
          return route.fulfill({
            status: 503,
            json: { error: "Injected provider outage" },
          });
        return route.fulfill({
          json: {
            checkerMode: "required",
            items:
              state === "results"
                ? [
                    {
                      spanId: "S1",
                      slot: "pages_screens",
                      label: "confirmed",
                      valueStart: 6,
                      valueEnd: 14,
                      reason: "explicit requirement",
                      supported: "yes",
                    },
                  ]
                : [],
          },
        });
      });
      await page.goto("/");
      if (state !== "empty") {
        await page
          .getByRole("textbox", { name: "Client request" })
          .fill("Build 15 pages");
        await page.getByRole("button", { name: "Analyze request" }).click();
        if (state === "error") {
          await expect(
            page
              .getByRole("region", { name: "Original request" })
              .getByRole("alert"),
          ).toHaveText("The request could not be analyzed. Please try again.");
          await expect(
            page.getByRole("button", { name: "Analyze request" }),
          ).toBeEnabled();
        } else {
          await expect(
            page.getByRole("button", { name: "Edit request" }),
          ).toBeVisible();
        }
        if (state === "limited")
          await expect(
            page.getByText("Limited mode: pattern rules only"),
          ).toBeVisible();
        if (state === "incomplete")
          await expect(page.getByText(/Incomplete AI analysis/u)).toBeVisible();
        if (state === "results")
          await expect(
            page
              .getByRole("group", { name: "Review status" })
              .locator(".status-confirmed"),
          ).toHaveText(/1 Confirmed/u);
      }
      const audit = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      console.log(
        `${state} ${theme}: ${audit.violations.length} axe violations; ${
          audit.violations
            .filter(({ impact }) => impact === "moderate")
            .map(({ id }) => id)
            .join(", ") || "no moderate violations"
        }`,
      );
      expect(audit.violations).toEqual([]);
      expect(await page.locator("h1").count()).toBe(1);
      for (const width of [1440, 768, 375]) {
        await page.setViewportSize({ width, height: 960 });
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
        const overlaps = await page.evaluate(() => {
          const pairs: [Element, Element][] = [];
          const panels = document.querySelectorAll(".workspace > .panel");
          if (panels.length === 2) pairs.push([panels[0], panels[1]]);
          for (const row of document.querySelectorAll(".review-item")) {
            const heading = row.querySelector("h3");
            const status = row.querySelector(".status");
            if (heading && status) pairs.push([heading, status]);
          }
          return pairs.filter(([first, second]) => {
            const a = first.getBoundingClientRect();
            const b = second.getBoundingClientRect();
            return (
              a.width > 0 &&
              b.width > 0 &&
              a.left < b.right &&
              b.left < a.right &&
              a.top < b.bottom &&
              b.top < a.bottom
            );
          }).length;
        });
        expect(overlaps).toBe(0);
        await page.screenshot({
          path: testInfo.outputPath(`${state}-${theme}-${width}.png`),
          fullPage: true,
        });
      }
      const controls = page.locator(
        '.app button:not(:disabled), .app textarea, .app select:not(:disabled), .app summary, .app [tabindex="0"]',
      );
      const expected = await controls.evaluateAll((elements) =>
        elements
          .filter((element) => {
            const html = element as HTMLElement;
            return html.tabIndex >= 0 && html.getClientRects().length > 0;
          })
          .map((element) => [...elements].indexOf(element)),
      );
      const visited = new Set<number>();
      for (
        let step = 0;
        step < expected.length * 3 + 20 && visited.size < expected.length;
        step++
      ) {
        await page.keyboard.press("Tab");
        const index = await controls.evaluateAll((elements) =>
          elements.findIndex((element) => element === document.activeElement),
        );
        if (expected.includes(index)) {
          visited.add(index);
          const focused = controls.nth(index);
          const outline = await focused.evaluate(
            (element) => getComputedStyle(element).outlineStyle,
          );
          expect(outline).not.toBe("none");
        }
      }
      expect([...visited].sort((a, b) => a - b)).toEqual(
        [...expected].sort((a, b) => a - b),
      );
    });
  }
}
