import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import Home from "./page";

afterEach(cleanup);

function openExample() {
  render(<Home />);
  fireEvent.click(screen.getByRole("button", { name: "Try example" }));
  expect(screen.getByRole("textbox", { name: "Client request" })).toHaveValue(
    "Build a modern website quickly",
  );
  fireEvent.click(screen.getByRole("button", { name: "Analyze request" }));
}

it("opens the example and navigates between verbatim source quotes and brief fields", async () => {
  openExample();
  const original = screen.getByRole("region", { name: "Original request" });
  const review = screen.getByRole("tabpanel", { name: "Review" });
  expect(within(review).getByText("1 Confirmed")).toBeVisible();
  expect(within(review).getByRole("button", { name: "modern" })).toBeVisible();
  expect(within(review).getByRole("button", { name: "quickly" })).toBeVisible();

  fireEvent.click(within(original).getByRole("button", { name: /^modern\./u }));
  const design = screen.getByRole("textbox", { name: "Design direction" });
  await waitFor(() => expect(design).toHaveFocus());
  expect(design).toHaveValue("To be confirmed");
  expect(
    within(original).getByRole("button", { name: /^modern\./u }),
  ).toHaveClass("source-active");

  fireEvent.click(screen.getByRole("button", { name: "Show quote" }));
  expect(
    within(original).getByRole("button", { name: /^website\./u }),
  ).toHaveClass("source-active");
});

it("shares a user answer with the checklist and restores its question on undo", () => {
  openExample();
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

it("shows the preview limit for custom input and resets to the empty state", () => {
  render(<Home />);
  const input = screen.getByRole("textbox", { name: "Client request" });
  const analyze = screen.getByRole("button", { name: "Analyze request" });
  expect(analyze).toBeDisabled();
  fireEvent.change(input, { target: { value: "A custom request" } });
  fireEvent.click(analyze);
  expect(screen.getByRole("alert")).toHaveTextContent("Select Try example");
  fireEvent.click(screen.getByRole("button", { name: "Reset" }));
  expect(input).toHaveValue("");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
