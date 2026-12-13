// @vitest-environment jsdom
// Check a token with the live check off: the page says "The live check is disabled" and its button is disabled, whether the
// server said so at render (CHECK_ENABLED) or /api/check answers 503 "disabled". Never a button that does nothing.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { CheckForm, isDisabledAnswer } from "@/components/CheckForm";
import CheckPage from "@/app/(site)/check/page";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });
const MINT = "2".repeat(43);
const parts = (c: HTMLElement) => ({ button: c.querySelector("button")! as HTMLButtonElement, input: c.querySelector("input")! as HTMLInputElement,
  note: c.querySelector("[data-check-disabled]")?.textContent ?? null });

describe("Check a token: live check disabled", () => {
  it("off at render: the note is shown and the button stays disabled even with a valid mint", () => {
    const { container } = render(<CheckForm enabled={false} />);
    expect(parts(container).note).toBe("The live check is disabled.");
    fireEvent.change(parts(container).input, { target: { value: MINT } });
    expect(parts(container).button.disabled).toBe(true);
    expect(parts(container).input.disabled).toBe(true);
  });
  it("on at render, the API answers 503 disabled: the form turns off (note, disabled button), no error block", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ error: "disabled", message: "The live check is disabled." }), { status: 503 }));
    const { container } = render(<CheckForm enabled />);
    expect(parts(container).note).toBeNull();
    fireEvent.change(parts(container).input, { target: { value: MINT } });
    expect(parts(container).button.disabled).toBe(false);
    fireEvent.submit(container.querySelector("form")!);
    await waitFor(() => expect(parts(container).note).toBe("The live check is disabled."));
    expect(parts(container).button.disabled).toBe(true);
    expect(container.querySelectorAll('[role="status"]').length).toBe(1);
  });
  it("another 503 (e.g. busy) is shown as a result and leaves the form on", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ error: "busy", message: "Too many checks right now. Try again in a minute." }), { status: 503 }));
    const { container } = render(<CheckForm enabled />);
    fireEvent.change(parts(container).input, { target: { value: MINT } });
    fireEvent.submit(container.querySelector("form")!);
    await waitFor(() => expect(container.textContent).toContain("Too many checks right now"));
    expect(parts(container).note).toBeNull();
    expect(parts(container).button.disabled).toBe(false);
  });
  it("the page reads CHECK_ENABLED like /api/check: unset → disabled, '1' → enabled", () => {
    vi.stubEnv("CHECK_ENABLED", "");
    expect(parts(render(<CheckPage />).container).note).toBe("The live check is disabled.");
    cleanup();
    vi.stubEnv("CHECK_ENABLED", "1");
    expect(parts(render(<CheckPage />).container).note).toBeNull();
  });
  it("isDisabledAnswer: only 503 with error 'disabled'", () => {
    expect(isDisabledAnswer(503, { error: "disabled" })).toBe(true);
    expect(isDisabledAnswer(503, { error: "not_configured" })).toBe(false);
    expect(isDisabledAnswer(200, { error: "disabled" })).toBe(false);
    expect(isDisabledAnswer(503, null)).toBe(false);
  });
});
