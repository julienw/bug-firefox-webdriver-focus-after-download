/**
 * Bug: In headless Firefox with WebdriverIO, triggering a file download via
 * `a.click()` (blob URL + download attribute) causes document.hasFocus() to
 * return false immediately and persistently for the rest of the test session.
 *
 * Consequences:
 *   - element.focus() calls are silently ignored
 *   - element.matches(':focus') always returns false
 *   - userEvent.tab() sends key events but does not move :focus
 *
 * Tests run sequentially within this file. Tests 1–2 show that the download
 * breaks focus. Tests 3–5 show the consequences when focus is not restored.
 */

import { test, expect, beforeEach } from "vitest";
import { page, userEvent } from "vitest/browser";

function triggerBlobDownload(filename, text) {
  // Same mechanism as downloadFile() in the enterprise console:
  // create a blob URL, set it on a detached <a>, call a.click().
  const blob = new Blob([text], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

beforeEach(() => {
  // Standard enterprise console workaround: restore focus before each test.
  // This is a no-op in Firefox when hasFocus() is already false.
  document.body.tabIndex = -1;
  document.body.focus();
});

// ── Test 1: sanity check ────────────────────────────────────────────────────

test("1. document has focus before any download", () => {
  expect(document.hasFocus()).toBe(true);
});

// ── Test 2: the bug ─────────────────────────────────────────────────────────

test("2. triggering a file download loses document focus (BUG)", async () => {
  // Render a button whose click handler performs a blob download.
  const btn = document.createElement("button");
  btn.textContent = "Download file";
  btn.addEventListener("click", () => triggerBlobDownload("test.txt", "hello"));
  document.body.appendChild(btn);

  console.log("before download click — hasFocus:", document.hasFocus()); // true

  // Click via WebdriverIO (the same locator API used in the enterprise console).
  await page.getByRole("button", { name: "Download file" }).click();

  console.log("after  download click — hasFocus:", document.hasFocus()); // false (BUG)

  document.body.removeChild(btn);

  // BUG: hasFocus becomes false immediately after triggering a download.
  // The assertion below documents the expected behaviour; it currently FAILS.
  expect(document.hasFocus()).toBe(true);
});

// ── Tests 3–5: consequences ─────────────────────────────────────────────────
// These tests run after the download above. beforeEach() calls body.focus(),
// but that is silently ignored because hasFocus() is already false.

test("3. element.focus() is a no-op when hasFocus() is false (BUG)", () => {
  console.log("hasFocus:", document.hasFocus()); // false

  const btn = document.createElement("button");
  document.body.appendChild(btn);
  btn.focus();

  const isFocused = btn.matches(":focus");
  console.log("after btn.focus() — btn :focus:", isFocused); // false

  document.body.removeChild(btn);

  // element.focus() should have given btn :focus — but it did nothing.
  expect(isFocused).toBe(true);
});

test("4. userEvent.tab() does not move :focus when hasFocus() is false (BUG)", async () => {
  console.log("hasFocus:", document.hasFocus()); // false

  const btn1 = document.createElement("button");
  btn1.textContent = "First";
  const btn2 = document.createElement("button");
  btn2.textContent = "Second";
  document.body.appendChild(btn1);
  document.body.appendChild(btn2);

  // Tab should move focus to btn1 (first focusable element in the body).
  await userEvent.tab();

  const btn1Focused = btn1.matches(":focus");
  console.log("after tab — btn1 :focus:", btn1Focused, "activeElement:", document.activeElement?.tagName);

  document.body.removeChild(btn1);
  document.body.removeChild(btn2);

  // Tab key events are dispatched but :focus never moves.
  expect(btn1Focused).toBe(true);
});

test("5. keyboard Enter on a focused button does not fire click when hasFocus() is false (BUG)", async () => {
  console.log("hasFocus:", document.hasFocus()); // false

  let clicked = false;
  const btn = document.createElement("button");
  btn.textContent = "Press enter";
  btn.addEventListener("click", (e) => {
    // e.detail === 0 means keyboard-triggered click (Enter/Space on focused button).
    if (e.detail === 0) clicked = true;
  });
  document.body.appendChild(btn);

  // Try to focus the button, then press Enter.
  btn.focus();
  console.log("after btn.focus() — btn :focus:", btn.matches(":focus")); // false
  await userEvent.keyboard("{Enter}");

  console.log("keyboard-triggered click fired:", clicked); // false

  document.body.removeChild(btn);

  // Enter on a focused button should fire a click with detail === 0.
  expect(clicked).toBe(true);
});
