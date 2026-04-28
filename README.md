# Firefox headless: file download causes persistent `document.hasFocus()` loss

Minimal reproduction of a Firefox/geckodriver bug: triggering a file download
via a blob URL causes `document.hasFocus()` to return `false` immediately and
persistently for the rest of the WebDriver session, breaking all focus-dependent
browser APIs.

## Reproduction

```
npm install
npm test
```

Requires Firefox and geckodriver. The `geckodriver` npm package (listed as a
dev dependency) installs the binary automatically.

**Tested with:** Firefox 140.9.1esr, geckodriver 0.36.0, Node.js v24.

## Expected output

```
▶ Firefox download focus loss bug
  ✔ 1. document has focus before any download
  before download click — hasFocus: true
  after  download click — hasFocus: false
  ✖ 2. triggering a file download loses document focus (BUG)
  hasFocus: false
  after btn.focus() — btn :focus: false
  ✖ 3. element.focus() is a no-op when hasFocus() is false (BUG)
  hasFocus: false
  after Tab — btn1 :focus: false  activeElement: BUTTON
  ✖ 4. tab key does not move :focus when hasFocus() is false (BUG)
  hasFocus: false
  after btn.focus() — btn :focus: false
  keyboard-triggered click fired: false
  ✖ 5. Enter on a focused button does not fire a keyboard-click when hasFocus() is false (BUG)
✖ Firefox download focus loss bug
ℹ pass 1
ℹ fail 4
```

## Bug description

### Trigger

Clicking a button (via WebDriver's native click) whose handler performs a
programmatic download:

```js
const blob = new Blob(["hello"], { type: "text/plain" });
const url  = URL.createObjectURL(blob);
const a    = document.createElement("a");
a.href     = url;
a.download = "file.txt";
a.click();                               // ← focus lost after this
setTimeout(() => URL.revokeObjectURL(url), 0);
```

`document.hasFocus()` returns `false` **immediately** after `a.click()`
returns, even though the Firefox window is still the active OS window.

### Consequences

Once `hasFocus()` is `false`, Firefox silently breaks several APIs:

| API | Expected | Actual |
|-----|----------|--------|
| `element.focus()` | sets `:focus` | no-op |
| `element.matches(':focus')` | `true` for the focused element | always `false` |
| Tab key (native WebDriver action) | moves `:focus` to next element | `document.activeElement` updates but `:focus` does not match |
| Enter key on a button | fires `click` event with `detail === 0` | click never fires |

The `document.activeElement` property is still updated by Tab (test 4 logs
`activeElement: BUTTON`), which shows Firefox is processing the key internally.
The `:focus` pseudo-class alone is suppressed.

### Isolation

Skipping test 2 (the download) causes tests 3–5 to pass, because
`hasFocus()` never becomes `false` and all focus operations work normally.
The failures in tests 3–5 are a direct consequence of the focus loss
triggered by the download, not independent bugs.

### Why this matters in automated tests

Tests that assert on `:focus` state or rely on keyboard navigation — for
example, checking that pressing Enter on a focused button triggers an action —
will intermittently fail whenever a file download runs earlier in the same
WebDriver session. Calling `document.body.focus()` in a `beforeEach` hook does
not restore the focus, because `focus()` is itself a no-op when `hasFocus()` is
already `false`.

### Not reproduced in

- Headless Chrome (same test structure, `hasFocus()` remains `true` after a
  download)
- Firefox in non-headless mode (focus is maintained by the OS window system)
