/**
 * Bug: In headless Firefox with WebdriverIO / geckodriver, triggering a file
 * download via `a.click()` (blob URL + download attribute) causes
 * document.hasFocus() to return false immediately and persistently for the
 * rest of the WebDriver session.
 *
 * Consequences demonstrated below:
 *   - element.focus() calls are silently ignored
 *   - element.matches(':focus') always returns false
 *   - Tab key moves document.activeElement but not the :focus pseudo-class
 *   - Enter on a "focused" button does not fire a keyboard-triggered click
 *
 * All five tests share a single driver / page session so that the focus loss
 * triggered in test 2 persists into tests 3–5.
 */

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Builder, By, Key } from "selenium-webdriver";
import firefox from "selenium-webdriver/firefox.js";

const downloadDir = mkdtempSync(join(tmpdir(), "selenium-downloads-"));

let driver;
let server;

describe("Firefox download focus loss bug", async () => {
  before(async () => {
    // Minimal HTTP server — blob URLs need an http: origin to trigger
    // Firefox's download manager correctly (blob:null/... is treated differently).
    server = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<!DOCTYPE html><html><body></body></html>");
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();

    const options = new firefox.Options()
      .addArguments("--headless")
      .setPreference("browser.download.folderList", 2)
      .setPreference("browser.download.dir", downloadDir)
      .setPreference("browser.download.useDownloadDir", true)
      .setPreference("browser.download.manager.showWhenStarting", false)
      .setPreference("browser.helperApps.neverAsk.saveToDisk", "text/plain");

    driver = await new Builder()
      .forBrowser("firefox")
      .setFirefoxOptions(options)
      .build();

    await driver.get(`http://127.0.0.1:${port}/`);
  });

  after(async () => {
    await driver?.quit();
    server?.close();
  });

  beforeEach(async () => {
    // Mirror the enterprise console setup.ts beforeEach:
    // reset DOM content and try to restore focus before each test.
    // When hasFocus() is already false, body.focus() is silently ignored.
    await driver.executeScript(`
      document.body.innerHTML = "";
      document.body.tabIndex = -1;
      document.body.focus();
    `);
  });

  // ── Test 1: sanity check ──────────────────────────────────────────────────

  it("1. document has focus before any download", async () => {
    const hasFocus = await driver.executeScript("return document.hasFocus()");
    assert.equal(hasFocus, true, "document should have focus at the start");
  });

  // ── Test 2: the bug ───────────────────────────────────────────────────────

  it("2. triggering a file download loses document focus (BUG)", async () => {
    await driver.executeScript(`
      const btn = document.createElement("button");
      btn.id = "download-btn";
      btn.textContent = "Download file";
      btn.addEventListener("click", () => {
        // Same mechanism as downloadFile() in the enterprise console.
        const blob = new Blob(["hello world"], { type: "text/plain" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "test.txt";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 0);
      });
      document.body.appendChild(btn);
    `);

    const before = await driver.executeScript("return document.hasFocus()");
    console.log("before download click — hasFocus:", before); // true

    await driver.findElement(By.id("download-btn")).click();

    const after = await driver.executeScript("return document.hasFocus()");
    console.log("after  download click — hasFocus:", after); // false (BUG)

    // BUG: hasFocus should remain true after triggering a download.
    assert.equal(
      after,
      true,
      "document.hasFocus() must remain true after a download",
    );
  });

  // ── Tests 3–5: consequences ───────────────────────────────────────────────
  // hasFocus() is false from test 2. beforeEach() calls body.focus() but that
  // is silently ignored, so hasFocus() stays false throughout these tests.

  it("3. element.focus() is a no-op when hasFocus() is false (BUG)", async () => {
    const hasFocus = await driver.executeScript("return document.hasFocus()");
    console.log("hasFocus:", hasFocus); // false

    await driver.executeScript(`
      const btn = document.createElement("button");
      btn.id = "focus-btn";
      document.body.appendChild(btn);
      btn.focus();
    `);

    const isFocused = await driver.executeScript(
      "return document.getElementById('focus-btn').matches(':focus')",
    );
    console.log("after btn.focus() — btn :focus:", isFocused); // false

    assert.equal(isFocused, true, "element.focus() should give the button :focus");
  });

  it("4. tab key does not move :focus when hasFocus() is false (BUG)", async () => {
    const hasFocus = await driver.executeScript("return document.hasFocus()");
    console.log("hasFocus:", hasFocus); // false

    await driver.executeScript(`
      ["First", "Second"].forEach((text, i) => {
        const btn = document.createElement("button");
        btn.id = "btn" + (i + 1);
        btn.textContent = text;
        document.body.appendChild(btn);
      });
    `);

    // Send Tab via WebDriver's native actions — even OS-level key events do
    // not make :focus match when document.hasFocus() is false.
    await driver.actions().sendKeys(Key.TAB).perform();

    const btn1Focused = await driver.executeScript(
      "return document.getElementById('btn1').matches(':focus')",
    );
    const activeTag = await driver.executeScript(
      "return document.activeElement?.tagName",
    );
    // Note: activeElement IS updated (the tab is processed internally), but
    // :focus still does not match because hasFocus() is false.
    console.log(
      "after Tab — btn1 :focus:", btn1Focused,
      "activeElement:", activeTag,
    );

    assert.equal(btn1Focused, true, "Tab should move :focus to btn1");
  });

  it("5. Enter on a focused button does not fire a keyboard-click when hasFocus() is false (BUG)", async () => {
    const hasFocus = await driver.executeScript("return document.hasFocus()");
    console.log("hasFocus:", hasFocus); // false

    await driver.executeScript(`
      window._keyboardClicked = false;
      const btn = document.createElement("button");
      btn.id = "enter-btn";
      btn.textContent = "Press Enter";
      btn.addEventListener("click", (e) => {
        // e.detail === 0 identifies a keyboard-triggered click (Enter/Space).
        if (e.detail === 0) window._keyboardClicked = true;
      });
      document.body.appendChild(btn);
      btn.focus();
    `);

    const btnFocused = await driver.executeScript(
      "return document.getElementById('enter-btn').matches(':focus')",
    );
    console.log("after btn.focus() — btn :focus:", btnFocused); // false

    await driver.actions().sendKeys(Key.RETURN).perform();

    const clicked = await driver.executeScript("return window._keyboardClicked");
    console.log("keyboard-triggered click fired:", clicked); // false

    assert.equal(
      clicked,
      true,
      "Enter on a focused button should fire a click with detail === 0",
    );
  });
});
