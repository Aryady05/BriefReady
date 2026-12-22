import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import Home from "./page";

afterEach(cleanup);

it("renders the scaffold home page", () => {
  render(<Home />);
  expect(
    screen.getByRole("heading", { name: "To get started, edit the page.tsx file." }),
  ).toBeInTheDocument();
});
