// Runs thick-divider inside Obsidian on an Android emulator or device, on a vault made for the test.
// usage: node e2e/mobile.mjs <folder with main.js, manifest.json, styles.css>
// The device is the one that `adb` works with, or the one of ANDROID_SERIAL. Obsidian is installed there, and may use all files.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { connect, runChecks, sleep, turnOn } from "./page.mjs";

const [pluginDir] = process.argv.slice(2);
const PORT = 9374;
const VAULT = "thick-divider-test";
const onDevice = `/storage/emulated/0/Documents/${VAULT}`;
const adb = (...args) => execFileSync("adb", args, { encoding: "utf8" });

adb("shell", "rm", "-rf", onDevice);
adb("shell", "mkdir", "-p", `${onDevice}/.obsidian/plugins/thick-divider`);
for (const file of ["main.js", "manifest.json", "styles.css"]) {
  adb("push", join(pluginDir, file), `${onDevice}/.obsidian/plugins/thick-divider/`);
}

let failures;
let page;
/** Which vaults the app knew, and which was open, to leave it as it was */
let before;
const open = async () => {
  const pid = adb("shell", "pidof", "md.obsidian").trim().split(/\s+/)[0];
  adb("forward", `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
  page = await connect(PORT);
};
try {
  adb("shell", "am", "start", "-n", "md.obsidian/.MainActivity");
  await sleep(5000);
  await open();
  // While the app starts, it writes the vault it opens over the one that is chosen here
  while (!(await page.eval(`(typeof app !== "undefined" && app.workspace?.layoutReady) || [...document.querySelectorAll("button")].some((b) => b.textContent.trim())`))) await sleep(500);
  before = await page.eval(`["mobile-external-vaults", "mobile-selected-vault", ${JSON.stringify(`enable-plugin-${onDevice}`)}].map((key) => [key, localStorage.getItem(key)])`);
  await page.eval(`(() => {
    const vaults = JSON.parse(localStorage.getItem("mobile-external-vaults") || "[]");
    const path = ${JSON.stringify(onDevice)};
    localStorage.setItem("mobile-external-vaults", JSON.stringify([...new Set([...vaults, path])]));
    localStorage.setItem("enable-plugin-" + path, "true");
    localStorage.setItem("mobile-selected-vault", path);
    setTimeout(() => location.reload(), 200);
  })()`);
  page.close();
  for (let i = 0; ; i++) {
    await sleep(2000);
    await open();
    if ((await page.eval(`typeof app !== "undefined" && app.workspace?.layoutReady ? app.vault.getName() : null`)) === VAULT) break;
    // A vault that was open when the app was stopped opens from a screen that asks first
    await page.eval(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Open vault")?.click()`);
    if (i > 40) throw new Error("the vault did not open");
    page.close();
  }
  await turnOn(page);
  console.log(await page.eval(`(document.body.hasClass("is-phone") ? "phone " : "tablet ") + innerWidth + " " + navigator.userAgent`));
  failures = await runChecks(page);
} catch (error) {
  console.log("ERROR", error);
  failures = [String(error)];
} finally {
  await page?.eval(`for (const [key, value] of ${JSON.stringify(before ?? [])}) { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); }`).catch(() => {});
  page?.close();
  // The app writes what it keeps a moment later
  await sleep(2000);
  adb("shell", "am", "force-stop", "md.obsidian");
  adb("forward", "--remove", `tcp:${PORT}`);
  adb("shell", "rm", "-rf", onDevice);
}
console.log(failures.length === 0 ? "ALL OK" : `FAILED: ${failures.join("; ")}`);
process.exit(failures.length === 0 ? 0 : 1);
