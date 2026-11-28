// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CopyButton } from "../src/app/dashboard/copy-button";
import { copyText } from "../src/lib/clipboard";

const setClipboard = (clipboard: unknown) =>
  Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
const setExecCommand = (impl: () => boolean) =>
  Object.defineProperty(document, "execCommand", { value: vi.fn(impl), configurable: true });

beforeEach(() => {
  setClipboard(undefined);
  setExecCommand(() => true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("copyText", () => {
  it("uses the async clipboard API when available", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard({ writeText });

    expect(await copyText("hello")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("hello");
    expect(document.execCommand).not.toHaveBeenCalled();
  });

  it("falls back to a selection copy on insecure pages without the clipboard API", async () => {
    expect(await copyText("hello")).toBe(true);
    expect(document.execCommand).toHaveBeenCalledWith("copy");
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("falls back when the clipboard API rejects", async () => {
    setClipboard({ writeText: vi.fn().mockRejectedValue(new Error("denied")) });
    expect(await copyText("hello")).toBe(true);
    expect(document.execCommand).toHaveBeenCalledWith("copy");
  });

  it("reports failure when every method fails", async () => {
    setExecCommand(() => false);
    expect(await copyText("hello")).toBe(false);
    setExecCommand(() => {
      throw new Error("unsupported");
    });
    expect(await copyText("hello")).toBe(false);
    expect(document.querySelector("textarea")).toBeNull();
  });
});

describe("CopyButton", () => {
  it("copies the short URL and confirms with a check mark", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard({ writeText });
    render(<CopyButton slug="demo" />);

    fireEvent.click(screen.getByRole("button", { name: "Copy short link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/demo`));
  });

  it("shows the link in a prompt when copying is impossible", async () => {
    setExecCommand(() => false);
    const prompt = vi.spyOn(window, "prompt").mockReturnValue(null);
    render(<CopyButton slug="demo" />);

    fireEvent.click(screen.getByRole("button", { name: "Copy short link" }));
    await waitFor(() =>
      expect(prompt).toHaveBeenCalledWith(
        "Copy this short link:",
        `${window.location.origin}/demo`,
      ),
    );
  });
});
