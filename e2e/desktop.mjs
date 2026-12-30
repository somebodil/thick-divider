// Runs thick-divider inside a real Obsidian (desktop) on a vault made for the test.
// usage: node e2e/desktop.mjs <work dir> <folder with main.js, manifest.json, styles.css> <Obsidian program> [cdp port]
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { connect, runChecks, sleep, turnOn } from "./page.mjs";

const [work, pluginDir, obsidian, port = "9373"] = process.argv.slice(2);
const profile = join(work, "profile");
const vault = join(work, "vault");
const plugin = join(vault, ".obsidian/plugins/thick-divider");

rmSync(work, { recursive: true, force: true });
mkdirSync(plugin, { recursive: true });
mkdirSync(profile, { recursive: true });
for (const file of ["main.js", "manifest.json", "styles.css"]) {
  cpSync(join(pluginDir, file), join(plugin, file));
}
writeFileSync(join(vault, ".obsidian/community-plugins.json"), JSON.stringify(["thick-divider"]));
writeFileSync(join(profile, "obsidian.json"), JSON.stringify({ vaults: { e2e0000000000005: { path: vault, ts: Date.now(), open: true } }, updateDisabled: true }));

const app = spawn(obsidian, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "--remote-allow-origins=*", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--no-first-run"], { stdio: "ignore", detached: true });

let failures;
let page;
try {
  page = await connect(port);
  await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await turnOn(page);
  // Out of the way of whoever uses the computer
  await page.eval(`try { window.electron.remote.getCurrentWindow().minimize(); } catch { /* it stays */ }`);
  console.log("Obsidian", await page.eval(`navigator.userAgent.match(/obsidian\\/([\\d.]+)/i)?.[1]`), await page.eval(`document.title`));
  failures = await runChecks(page);
} catch (error) {
  console.log("ERROR", error);
  failures = [String(error)];
} finally {
  page?.close();
  const stop = (signal) => {
    try {
      if (process.platform === "win32") app.kill(signal);
      else process.kill(-app.pid, signal);
    } catch {
      // It ended already
    }
  };
  stop("SIGTERM");
  await sleep(2000);
  stop("SIGKILL");
}
console.log(failures.length === 0 ? "ALL OK" : `FAILED: ${failures.join("; ")}`);
process.exit(failures.length === 0 ? 0 : 1);
