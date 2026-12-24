import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Home from "./page";
import {
  EXAMPLE_REQUEST,
  MOBILE_UI_EXAMPLE_REQUEST,
  SHOPIFY_EXAMPLE_REQUEST,
} from "@/lib/review/example";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("loads each built-in example without invoking analysis", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  render(<Home />);
  const choice = screen.getByRole("combobox", { name: "Example request" });
  const input = screen.getByRole("textbox", { name: "Client request" });
  const loadExample = screen.getByRole("button", { name: "Try example" });
  fireEvent.change(choice, { target: { value: "shopify" } });
  expect(input).toHaveValue("");
  fireEvent.click(loadExample);
  expect(input).toHaveValue(SHOPIFY_EXAMPLE_REQUEST);
  fireEvent.change(choice, { target: { value: "mobile-ui" } });
  expect(input).toHaveValue(SHOPIFY_EXAMPLE_REQUEST);
  fireEvent.click(loadExample);
  expect(input).toHaveValue(MOBILE_UI_EXAMPLE_REQUEST);
  fireEvent.change(choice, { target: { value: "vague" } });
  fireEvent.click(loadExample);
  expect(input).toHaveValue(EXAMPLE_REQUEST);
  expect(fetch).not.toHaveBeenCalled();
});

async function openExample() {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      Response.json({
        checkerMode: "required",
        items: [
          {
            spanId: "S1",
            slot: "deliverables",
            label: "confirmed",
            valueStart: 15,
            valueEnd: 22,
            reason: "explicit requirement",
            supported: "yes",
          },
        ],
      }),
    ),
  );
  render(<Home />);
  fireEvent.click(screen.getByRole("button", { name: "Try example" }));
  expect(screen.getByRole("textbox", { name: "Client request" })).toHaveValue(
    "Build a modern website quickly",
  );
  fireEvent.click(screen.getByRole("button", { name: "Analyze request" }));
  await screen.findByRole("button", { name: "Edit request" });
}

it("opens the example and navigates between verbatim source quotes and brief fields", async () => {
  await openExample();
  const original = screen.getByRole("region", { name: "Original request" });
  const review = screen.getByRole("tabpanel", { name: "Review" });
  expect(within(review).getByText("0 Confirmed")).toBeVisible();
  expect(within(review).getByRole("button", { name: "modern" })).toBeVisible();
  expect(within(review).getByRole("button", { name: "quickly" })).toBeVisible();

  fireEvent.click(within(original).getByRole("button", { name: /^modern\./u }));
  const design = screen.getByRole("textbox", { name: "Design direction" });
  await waitFor(() => expect(design).toHaveFocus());
  expect(design).toHaveValue("To be confirmed");
  expect(
    within(original).getByRole("button", { name: /^modern\./u }),
  ).toHaveClass("source-active");

  fireEvent.click(screen.getByRole("tab", { name: "Review" }));
  fireEvent.click(
    within(screen.getByRole("tabpanel", { name: "Review" })).getByRole(
      "button",
      { name: /^website$/u },
    ),
  );
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Deliverables" })).toHaveFocus(),
  );
  expect(screen.getByRole("textbox", { name: "Deliverables" })).toHaveValue(
    "To be confirmed",
  );
  expect(
    within(original).getByRole("button", { name: /^website\./u }),
  ).toHaveClass("source-active");
});

it("shares a user answer with the checklist and restores its question on undo", async () => {
  await openExample();
  fireEvent.click(screen.getByRole("tab", { name: "Brief" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Deadline" }), {
    target: { value: "21 July" },
  });
  expect(
    screen.getByText("Added by you, not from the client request"),
  ).toBeVisible();

  fireEvent.click(screen.getByRole("tab", { name: "Checklist" }));
  expect(screen.getByRole("textbox", { name: "Deadline" })).toHaveValue(
    "21 July",
  );
  expect(screen.getByText("Entered by you (not from client)")).toBeVisible();

  fireEvent.click(screen.getByRole("tab", { name: "Questions" }));
  const group = screen.getByText("Answered by you (2)").closest("details");
  expect(group).not.toHaveAttribute("open");
  if (!group) throw new Error("Missing answered questions");
  group.open = true;
  fireEvent.click(
    within(group).getAllByRole("button", { name: "Undo answer" })[0],
  );
  expect(
    screen.getByRole("textbox", { name: "Deadline question about quickly" }),
  ).toHaveValue(
    "When you say ‘quickly’, what delivery date are you aiming for?",
  );
  expect(screen.queryByText("Answered by you (2)")).not.toBeInTheDocument();
});

it("shows limited mode for a failed request and resets to the empty state", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockRejectedValue(new Error("Network unavailable")),
  );
  render(<Home />);
  const input = screen.getByRole("textbox", { name: "Client request" });
  const analyze = screen.getByRole("button", { name: "Analyze request" });
  expect(analyze).toBeDisabled();
  fireEvent.change(input, { target: { value: "A custom request" } });
  fireEvent.click(analyze);
  expect(
    await screen.findByText("Limited mode: pattern rules only"),
  ).toBeVisible();
  expect(
    screen.getByText("Request names almost nothing concrete"),
  ).toBeVisible();
  expect(screen.getByText(/Batch 1.+not analysed/u)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Reset" }));
  expect(screen.getByRole("textbox", { name: "Client request" })).toHaveValue(
    "",
  );
  expect(
    screen.queryByText("Limited mode: pattern rules only"),
  ).not.toBeInTheDocument();
});
