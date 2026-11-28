// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import BarList from "../src/app/dashboard/bar-list";
import ScansChart from "../src/app/dashboard/scans-chart";

afterEach(cleanup);

const days = (counts: number[]) =>
  counts.map((clicks, i) => ({ day: `2026-11-${String(10 + i).padStart(2, "0")}`, clicks }));

describe("ScansChart", () => {
  it("summarises the total for the period", () => {
    render(<ScansChart data={days([1, 2, 3])} />);
    expect(screen.getByText("6 scans in this period")).toBeDefined();
  });

  it("uses singular wording for a single scan", () => {
    render(<ScansChart data={days([0, 1, 0])} />);
    expect(screen.getByText("1 scan in this period")).toBeDefined();
  });

  it("labels the y-axis with round numbers up to at least the maximum", () => {
    const { container } = render(<ScansChart data={days([0, 7, 30])} />);
    const axis = [...container.querySelectorAll("span.absolute.right-0")].map((e) => e.textContent);
    expect(axis).toEqual(["0", "10", "20", "30"]);
  });

  it("keeps whole-number ticks for tiny counts", () => {
    const { container } = render(<ScansChart data={days([0, 1, 2])} />);
    const axis = [...container.querySelectorAll("span.absolute.right-0")].map((e) => e.textContent);
    expect(axis).toEqual(["0", "1", "2"]);
  });

  it("handles a period without scans", () => {
    const { container } = render(<ScansChart data={days([0, 0, 0])} />);
    expect(screen.getByText("0 scans in this period")).toBeDefined();
    expect(container.querySelectorAll("span.absolute.right-0").length).toBeGreaterThan(1);
  });

  it("prints a count above each non-empty bar for short ranges", () => {
    const { container } = render(<ScansChart data={days([0, 5, 2])} />);
    const values = [...container.querySelectorAll("span.text-center")].map((e) => e.textContent);
    expect(values).toEqual(["5", "2"]);
  });

  it("omits the per-bar counts for long ranges", () => {
    const { container } = render(<ScansChart data={days(Array.from({ length: 20 }, () => 3))} />);
    expect(container.querySelectorAll("span.text-center")).toHaveLength(0);
  });

  it("shows the hovered day and resets when the pointer leaves", () => {
    const { container } = render(<ScansChart data={days([0, 5, 2])} />);
    const columns = container.querySelectorAll(".flex.h-full.flex-1");

    fireEvent.mouseEnter(columns[1]!);
    expect(screen.getByText(/: 5 scans/)).toBeDefined();
    expect(screen.queryByText("7 scans in this period")).toBeNull();

    fireEvent.mouseLeave(container.querySelector(".relative.h-36:not(.w-8)")!);
    expect(screen.getByText("7 scans in this period")).toBeDefined();
  });
});

describe("ScansChart keyboard access", () => {
  const plot = () => screen.getByRole("group", { name: /Scans per day/ });

  it("is focusable and announces the selected day politely", () => {
    const { container } = render(<ScansChart data={days([0, 5, 2])} />);
    expect(plot().getAttribute("tabindex")).toBe("0");
    expect(container.querySelector("[aria-live=polite]")).not.toBeNull();
  });

  it("steps through days with the arrow keys", () => {
    const { container } = render(<ScansChart data={days([0, 5, 2])} />);

    fireEvent.keyDown(plot(), { key: "ArrowRight" });
    expect(screen.getByText(/: 0 scans/)).toBeDefined();
    fireEvent.keyDown(plot(), { key: "ArrowRight" });
    expect(screen.getByText(/: 5 scans/)).toBeDefined();
    fireEvent.keyDown(plot(), { key: "ArrowRight" });
    fireEvent.keyDown(plot(), { key: "ArrowRight" }); // stays on the last day
    expect(screen.getByText(/: 2 scans/)).toBeDefined();
    fireEvent.keyDown(plot(), { key: "ArrowLeft" });
    expect(screen.getByText(/: 5 scans/)).toBeDefined();
  });

  it("starts from the latest day with ArrowLeft and supports Home, End and Escape", () => {
    const { container } = render(<ScansChart data={days([0, 5, 2])} />);

    fireEvent.keyDown(plot(), { key: "ArrowLeft" });
    expect(screen.getByText(/: 2 scans/)).toBeDefined();
    fireEvent.keyDown(plot(), { key: "Home" });
    expect(screen.getByText(/: 0 scans/)).toBeDefined();
    fireEvent.keyDown(plot(), { key: "End" });
    expect(screen.getByText(/: 2 scans/)).toBeDefined();
    fireEvent.keyDown(plot(), { key: "Escape" });
    expect(screen.getByText("7 scans in this period")).toBeDefined();
  });

  it("ignores other keys and resets when focus leaves", () => {
    const { container } = render(<ScansChart data={days([0, 5, 2])} />);

    fireEvent.keyDown(plot(), { key: "a" });
    expect(screen.getByText("7 scans in this period")).toBeDefined();

    fireEvent.keyDown(plot(), { key: "End" });
    fireEvent.blur(plot());
    expect(screen.getByText("7 scans in this period")).toBeDefined();
  });
});

describe("BarList", () => {
  it("renders a row per item with its count and share of the total", () => {
    render(
      <BarList
        total={4}
        empty="nothing"
        rows={[
          { key: "a", label: "mobile", value: 3 },
          { key: "b", label: "desktop", value: 1 },
        ]}
      />,
    );
    expect(screen.getByText("mobile")).toBeDefined();
    expect(screen.getByText("3 (75%)")).toBeDefined();
    expect(screen.getByText("1 (25%)")).toBeDefined();
  });

  it("scales bars relative to the largest row", () => {
    const { container } = render(
      <BarList
        total={4}
        empty="nothing"
        rows={[
          { key: "a", label: "a", value: 4 },
          { key: "b", label: "b", value: 1 },
        ]}
      />,
    );
    const widths = [...container.querySelectorAll<HTMLElement>(".bg-primary")].map(
      (e) => e.style.width,
    );
    expect(widths).toEqual(["100%", "25%"]);
  });

  it("shows the empty message without rows", () => {
    render(<BarList total={0} empty="No scans yet." rows={[]} />);
    expect(screen.getByText("No scans yet.")).toBeDefined();
  });

  it("does not divide by zero", () => {
    render(<BarList total={0} empty="" rows={[{ key: "a", label: "a", value: 0 }]} />);
    expect(screen.getByText("0 (0%)")).toBeDefined();
  });
});
