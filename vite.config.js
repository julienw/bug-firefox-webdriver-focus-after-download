import { defineConfig } from "vite";
import { webdriverio } from "@vitest/browser-webdriverio";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const downloadDir = resolve(__dirname, "downloads");

export default defineConfig({
  test: {
    reporters: ["verbose"],
    browser: {
      enabled: true,
      viewport: { width: 1200, height: 800 },
      provider: webdriverio(),
      instances: [
        {
          browser: "firefox",
          name: "firefox",
          provider: webdriverio({
            capabilities: {
              "moz:firefoxOptions": {
                prefs: {
                  "browser.download.folderList": 2,
                  "browser.download.dir": downloadDir,
                  "browser.download.useDownloadDir": true,
                  "browser.download.manager.showWhenStarting": false,
                  "browser.helperApps.neverAsk.saveToDisk": "text/plain",
                },
              },
            },
          }),
        },
      ],
    },
  },
});
