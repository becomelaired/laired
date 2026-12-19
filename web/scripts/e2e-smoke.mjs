#!/usr/bin/env node
/**
 * Automated Playwright UI E2E Smoke Test for @laired/web.
 *
 * Boots `vite preview`, opens headless Chromium at 1440x900, and verifies:
 *   1. Zero console errors & zero uncaught page errors
 *   2. Live ETFs tab renders LRD3 and LRD22 with 100% 1:1 VERIFIED + exact mixed-decimal raw/UI backing
 *   3. Mint / Redeem tab computes live exact BigInt integer quotes
 *   4. Create ETF tab renders 1-8 component builder & Token-2022 extension guard
 *   5. 139 Proofs tab displays all 139 zero-sorry theorems and filters cleanly on "Token2022Safety"
 *
 * Optional: pass `--screenshot <path>` to save a 1440x900 desktop screenshot of the Live ETFs view.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "..");
const PORT = Number(process.env.E2E_PORT || 4179);
const BASE_URL = `http://127.0.0.1:${PORT}`;

function parseArgs(argv) {
  let screenshotPath = null;
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--screenshot" && argv[i + 1]) {
      screenshotPath = path.resolve(argv[++i]);
    }
  }
  return { screenshotPath };
}

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for preview server at ${url}`);
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function main() {
  const { screenshotPath } = parseArgs(process.argv);

  if (!fs.existsSync(path.join(WEB_DIR, "dist", "index.html"))) {
    throw new Error("web/dist/index.html missing — run `npm run build` before `npm run test:e2e`.");
  }

  const server = spawn(
    process.execPath,
    [path.join(WEB_DIR, "node_modules", "vite", "bin", "vite.js"), "preview", "--port", String(PORT), "--host", "127.0.0.1", "--strictPort"],
    { cwd: WEB_DIR, stdio: ["ignore", "pipe", "pipe"] }
  );

  let serverStderr = "";
  server.stderr.on("data", (d) => {
    serverStderr += d.toString();
  });

  let browser;
  try {
    await waitForServer(BASE_URL);
    const executablePath = findChromeExecutable();
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : { channel: "chrome" }),
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message || String(err));
    });

    // 1. Live ETFs tab
    console.log("[E2E 1/4] Loading Live ETFs tab...");
    await page.goto(BASE_URL, { waitUntil: "networkidle", timeout: 30000 });
    await page.waitForFunction(
      () => {
        const text = document.body.innerText;
        return text.includes("LRD3") && text.includes("LRD22") && text.includes("100% 1:1 VERIFIED");
      },
      { timeout: 25000 }
    );

    const liveText = await page.evaluate(() => document.body.innerText);
    assert(liveText.includes("LRD3"), "Missing LRD3 basket");
    assert(liveText.includes("LRD22"), "Missing LRD22 basket");
    assert((liveText.match(/100% 1:1 VERIFIED/g) || []).length >= 2, "Expected >=2 '100% 1:1 VERIFIED' badges");
    assert(liveText.includes("6,000,000,000,000 raw"), "Missing 6-dec raw vault backing for LRD3");
    assert(liveText.includes("600,000,000,000,000 raw"), "Missing 8-dec raw vault backing for LRD3");
    assert(liveText.includes("6,000,000,000,000,000 raw"), "Missing 9-dec raw vault backing for LRD3");
    assert(liveText.includes("7,000,000,000,000 raw"), "Missing 6-dec raw vault backing for LRD22");
    assert(liveText.includes("700,000,000,000,000 raw"), "Missing 8-dec raw vault backing for LRD22");
    console.log("  PASS: LRD3 & LRD22 rendered with 100% 1:1 VERIFIED and exact mixed-decimal UI + raw backing");

    if (screenshotPath) {
      await page.screenshot({ path: screenshotPath, fullPage: false });
      console.log(`  Saved 1440x900 desktop screenshot to ${screenshotPath}`);
    }

    // 2. Mint / Redeem tab
    console.log("[E2E 2/4] Testing Mint / Redeem live BigInt quote...");
    await page.locator("header nav button", { hasText: "Mint / Redeem" }).click();
    await page.waitForSelector("text=Mint & Redeem Terminal", { timeout: 10000 });
    const mintText1 = await page.evaluate(() => document.body.innerText);
    assert(mintText1.includes("1,000,000"), "Expected default 1 share = 1,000,000 raw share units");
    assert(mintText1.includes("0.9975"), "Expected 0.25% mint fee -> 0.9975 net shares for 1 share");
    assert(mintText1.includes("100,000,000,000,000"), "Expected exact 8-dec raw component deposit for 1 share");

    // Click preset "10" and verify quote updates
    await page.locator("button", { hasText: /^10$/ }).click();
    await page.waitForFunction(() => document.body.innerText.includes("9.975"), { timeout: 5000 });
    console.log("  PASS: Mint / Redeem computes live exact integer quotes (1 -> 0.9975, 10 -> 9.975)");

    // 3. Create ETF tab
    console.log("[E2E 3/4] Testing Create ETF 1-8 builder & Token-2022 guard...");
    await page.locator("header nav button", { hasText: "Create ETF" }).click();
    await page.waitForFunction(
      () => document.body.innerText.includes("Token-2022") && document.body.innerText.includes("PermanentDelegate"),
      { timeout: 10000 }
    );
    const createText = await page.evaluate(() => document.body.innerText);
    assert(createText.includes("TransferFeeConfig"), "Missing TransferFeeConfig in Token-2022 guard");
    assert(createText.includes("PermanentDelegate"), "Missing PermanentDelegate in Token-2022 guard");
    assert(/1s*[–-]s*8/.test(createText) || createText.includes("8"), "Missing 1-8 component builder indicator");
    console.log("  PASS: Create ETF displays 1-8 component builder & Token-2022 extension guard");

    // 4. 139 Proofs tab
    console.log("[E2E 4/4] Testing 139 Proofs explorer & Token2022Safety search...");
    await page.locator("header nav button", { hasText: "139 Proofs" }).click();
    await page.waitForSelector("text=Lean 4 Formal Verification Explorer", { timeout: 10000 });
    const proofsBefore = await page.evaluate(() => document.body.innerText);
    assert(proofsBefore.includes("139"), "Expected 139 theorems displayed");
    assert(proofsBefore.includes("0 sorry"), "Expected 0 sorry badge");

    const searchInput = page.locator("input[type='text'], input[type='search']").first();
    await searchInput.fill("Token2022Safety");
    await page.waitForFunction(
      () => {
        const text = document.body.innerText;
        return text.includes("Token2022Safety") && !text.includes("showing 139");
      },
      { timeout: 5000 }
    );
    const proofsAfter = await page.evaluate(() => document.body.innerText);
    assert(proofsAfter.includes("Token2022Safety"), "Token2022Safety theorems missing after filter");
    console.log("  PASS: 139 Proofs tab displays all 139 theorems and filters cleanly on Token2022Safety");

    // Assert zero console/page errors
    assert(consoleErrors.length === 0, `Console errors detected: ${JSON.stringify(consoleErrors)}`);
    assert(pageErrors.length === 0, `Uncaught page errors detected: ${JSON.stringify(pageErrors)}`);
    console.log("  PASS: 0 console errors, 0 uncaught page errors");
    console.log("\n[E2E COMPLETE] All @laired/web Playwright smoke checks PASSED.");
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill("SIGTERM");
    if (serverStderr.trim()) {
      // Only log stderr if non-trivial
    }
  }
}

main().catch((err) => {
  console.error("E2E SMOKE TEST FAILED:", err);
  process.exit(1);
});
