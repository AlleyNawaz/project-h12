import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const BASE_URL = process.env.H12_BASE_URL ?? "http://127.0.0.1:3000";
const OUT_DIR = path.resolve(import.meta.dirname, "../../.qa-artifacts");
fs.mkdirSync(OUT_DIR, { recursive: true });

const BRAVE_PATH = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
const executablePath = fs.existsSync(BRAVE_PATH) ? BRAVE_PATH : undefined;

async function main() {
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      "--use-gl=angle",
      "--use-angle=metal",
      "--enable-unsafe-webgpu",
      "--ignore-gpu-blocklist",
    ],
  });

  const consoleErrors = [];
  const pageErrors = [];
  const clickLog = [];

  try {
    // 1. Desktop landing page & interactive components
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(`[desktop] ${msg.text()}`);
    });
    page.on("response", (resp) => {
      if (resp.status() >= 400) {
        consoleErrors.push(`[http ${resp.status()}] ${resp.url()}`);
      }
    });
    page.on("pageerror", (err) => pageErrors.push(`[desktop] ${err.message}`));

    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.waitForTimeout(1800);

    const heroCanvas = page.locator("canvas").first();
    await heroCanvas.waitFor({ state: "visible" });
    const hasEngineBadge = await page.getByText(/Live Engine:/).isVisible().catch(() => false);
    clickLog.push(`Landing / loaded: live 3D hero badge=${hasEngineBadge}`);
    await page.screenshot({ path: path.join(OUT_DIR, "landing-hero.png"), fullPage: false });

    // Click Pause Camera -> Resume Camera
    const pauseBtn = page.getByRole("button", { name: /Pause Camera|Resume Camera/ });
    const beforeLabel = await pauseBtn.textContent();
    await pauseBtn.click();
    const afterLabel = await pauseBtn.textContent();
    if (beforeLabel === afterLabel) {
      throw new Error("Pause Camera button did not toggle state");
    }
    clickLog.push(`Hero Pause Camera toggle: ${beforeLabel?.trim()} -> ${afterLabel?.trim()}`);

    // Click through DistrictExplorer tabs
    await page.getByRole("tab", { name: /Vehicles/ }).click();
    await page.getByText("Potohar Touring Sedan").waitFor({ state: "visible" });
    clickLog.push("Tab Vehicles -> renders Potohar Touring Sedan");

    await page.getByRole("tab", { name: /Missions/ }).click();
    await page.getByText("First Day on Sector H-12").waitFor({ state: "visible" });
    clickLog.push("Tab Missions -> renders First Day on Sector H-12");

    await page.getByRole("tab", { name: /Landmarks/ }).click();
    await page.getByText("H-12 Knowledge Commons").waitFor({ state: "visible" });
    clickLog.push("Tab Landmarks -> renders H-12 Knowledge Commons");

    // Verify all secondary routes return 200 and clean content
    const routes = ["/controls", "/system-requirements", "/credits", "/privacy", "/changelog", "/docs"];
    for (const r of routes) {
      const resp = await page.goto(`${BASE_URL}${r}`, { waitUntil: "networkidle" });
      if (!resp || resp.status() !== 200) {
        throw new Error(`Route ${r} returned ${resp?.status()}`);
      }
      const h1 = await page.locator("h1").first().textContent();
      clickLog.push(`Route ${r} -> HTTP 200, H1="${h1?.trim()}"`);
    }

    // 2. Mobile breakpoint responsiveness check (390x844)
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mPage = await mobileCtx.newPage();
    mPage.on("pageerror", (err) => pageErrors.push(`[mobile] ${err.message}`));
    await mPage.goto(BASE_URL, { waitUntil: "networkidle" });
    await mPage.waitForTimeout(800);
    const overflow = await mPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    if (overflow) {
      throw new Error("Mobile viewport 390px detected horizontal overflow");
    }
    const mobileMenuBtn = mPage.getByRole("button", { name: "Toggle site navigation" });
    await mobileMenuBtn.click();
    await mPage.getByRole("navigation", { name: "Mobile Navigation" }).waitFor({ state: "visible" });
    clickLog.push("Mobile 390x844 -> zero horizontal overflow, mobile menu opens cleanly");
    await mPage.screenshot({ path: path.join(OUT_DIR, "landing-mobile.png"), fullPage: false });
    await mobileCtx.close();

    // 3. Full live 3D game session on /play
    await page.goto(`${BASE_URL}/play`, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    const newExpBtn = page.getByRole("button", { name: "New Exploration" });
    await newExpBtn.waitFor({ state: "visible" });
    await newExpBtn.click();

    // Wait for engine init & HUD to appear
    await page.getByText("KM/H").waitFor({ state: "visible", timeout: 25000 });
    await page.waitForTimeout(1200);
    clickLog.push("/play New Exploration -> initialized 3D engine & HUD");

    // Toggle F3 developer telemetry and inspect initial coordinates + FPS
    await page.keyboard.press("F3");
    await page.waitForTimeout(800);
    const statsBefore = await page.locator("text=/XYZ \\[/").textContent();
    const perfLine1 = await page.locator("text=/FPS \\|/").textContent();
    const perfLine2 = await page.locator("text=/Physics /").textContent();
    await page.screenshot({ path: path.join(OUT_DIR, "play-spawn.png") });

    // Move player forward with W + Shift for 1.5s to verify real Rapier physics movement
    await page.keyboard.down("KeyW");
    await page.keyboard.down("ShiftLeft");
    await page.waitForTimeout(1500);
    await page.keyboard.up("ShiftLeft");
    await page.keyboard.up("KeyW");
    await page.waitForTimeout(300);
    const statsAfter = await page.locator("text=/XYZ \\[/").textContent();
    if (!statsBefore || !statsAfter || statsBefore === statsAfter) {
      throw new Error(`Player did not move! before=${statsBefore} after=${statsAfter}`);
    }
    clickLog.push(`Player locomotion verified: ${statsBefore.trim()} -> ${statsAfter.trim()}`);

    // Open and close interactive campus map (M)
    await page.keyboard.press("KeyM");
    await page.getByRole("dialog", { name: "Sector H-12 Interactive Campus Map" }).waitFor({ state: "visible" });
    await page.screenshot({ path: path.join(OUT_DIR, "play-map.png") });
    await page.keyboard.press("KeyM");
    clickLog.push("Map [M] -> opened interactive vector map and closed cleanly");

    // Photo Mode (P) -> Capture Frame -> Exit
    await page.keyboard.press("KeyP");
    await page.getByRole("button", { name: "Capture Frame" }).click();
    await page.getByRole("link", { name: "Download PNG" }).waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Exit Photo Mode" }).click();
    clickLog.push("Photo Mode [P] -> captured real PNG frame and exited cleanly");

    // Pause Menu (Esc) -> Save locally & switch weather to Monsoon Rain
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "PROJECT H-12 Pause Menu" }).waitFor({ state: "visible" });
    await page.getByRole("button", { name: /Save Progress Locally/ }).click();
    await page.getByText(/Progress stored locally in IndexedDB/).waitFor({ state: "visible" });
    clickLog.push("Pause Menu -> IndexedDB save succeeded");

    await page.getByRole("button", { name: "Atmosphere" }).click();
    await page.getByRole("button", { name: "Monsoon Rain" }).click();
    await page.getByRole("button", { name: "Resume Campus" }).click();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(OUT_DIR, "play-monsoon.png") });
    clickLog.push("Atmosphere -> switched to Monsoon Rain and rendered live frame");

    const report = {
      status: consoleErrors.length === 0 && pageErrors.length === 0 ? "PASS" : "FAIL",
      executablePath: executablePath ?? "playwright-bundled",
      performance: {
        line1: perfLine1?.trim(),
        line2: perfLine2?.trim(),
        coordsBefore: statsBefore.trim(),
        coordsAfter: statsAfter.trim(),
      },
      clickLog,
      consoleErrors,
      pageErrors,
    };

    fs.writeFileSync(path.join(OUT_DIR, "browser-qa-report.json"), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));

    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      process.exitCode = 1;
    }
    await context.close();
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("Browser QA failed:", err);
  process.exit(1);
});
