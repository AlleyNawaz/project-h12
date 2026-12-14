import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const BASE_URL = process.env.H12_URL ?? "http://127.0.0.1:3000";
const OUT_DIR = path.resolve(process.cwd(), ".qa-artifacts");
fs.mkdirSync(OUT_DIR, { recursive: true });

function assert(cond, message) {
  if (!cond) {
    throw new Error(`P1/P2 OVERHAUL QA ASSERTION FAILED: ${message}`);
  }
}

async function main() {
  const candidates = [
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ];
  const executablePath = candidates.find((p) => fs.existsSync(p));
  const browser = await chromium.launch({
    headless: false,
    executablePath,
    args: ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--no-sandbox"],
  });

  const consoleErrors = [];
  const httpErrors = [];
  const pageErrors = [];
  const results = {};

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(String(err)));
    page.on("response", (res) => {
      if (res.status() >= 400 && !res.url().includes("favicon")) {
        httpErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    // 1. Verify /credits page exposes original-fiction & CC0 asset provenance disclosure
    await page.goto(`${BASE_URL}/credits`, { waitUntil: "networkidle" });
    await page.getByText("Unofficial Campus-Inspired Fictional Work").waitFor({ state: "visible", timeout: 15000 });
    await page.getByText("ASSET_GAPS.md").waitFor({ state: "visible", timeout: 10000 });

    // 2. Launch /play?h12qa=1 at 1440x900 (AR-14)
    await page.goto(`${BASE_URL}/play?h12qa=1`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "New Exploration" }).click();
    await page.getByText("KM/H").waitFor({ state: "visible", timeout: 30000 });
    await page.waitForFunction(
      () => {
        const d = window.__H12_DIAGNOSTICS__;
        return Boolean(d && d.getRiderDiagnostics().rigReady);
      },
      { timeout: 20000 }
    );
    await page.waitForTimeout(1600);

    // Enable F3 telemetry overlay
    await page.keyboard.press("F3");
    await page.waitForTimeout(250);

    // Verify M01: First Ride, Properly is active & 8 cast relationships are tracked
    const initialHud = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getHudSnapshot());
    assert(
      initialHud.activeMission?.id === "m01_first_ride",
      `Expected active mission m01_first_ride, got ${initialHud.activeMission?.id}`
    );
    assert(
      initialHud.castRelationships.length === 8,
      `Expected 8 fictional cast relationships, got ${initialHud.castRelationships.length}`
    );

    // 3. Switch to Neutral Noon Daylight (AR-11) via Pause Menu -> Atmosphere tab for reference lighting shot
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
    const pausedAudio = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getAudioDiagnostics());
    assert(pausedAudio.paused === true, `Expected audio paused=true while paused, got ${JSON.stringify(pausedAudio)}`);

    await page.getByRole("button", { name: "Atmosphere" }).click();
    await page.getByRole("button", { name: /Noon Daylight/i }).click();
    await page.getByRole("button", { name: "Resume" }).click();
    await page.waitForTimeout(900);

    const runningAudio = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getAudioDiagnostics());
    assert(runningAudio.paused === false, `Expected audio paused=false after resume, got ${JSON.stringify(runningAudio)}`);
    results.audioLifecycle = { pausedAudio, runningAudio };

    // Capture 1440x900 focal 200 m campus plaza slice in neutral noon daylight (AR-01, AR-11, AR-14)
    await page.evaluate(() => {
      const d = window.__H12_DIAGNOSTICS__;
      d.teleportPlayerForQa(222.5, 311.5, 2.35);
      d.setCameraOrbit(2.35, 0.16);
    });
    await page.waitForTimeout(700);
    const spineDaylight = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getCampusScheduleSummary());
    assert(spineDaylight.visibleCount >= 12, `Expected >=12 visible campus students, got ${spineDaylight.visibleCount}`);
    assert(
      spineDaylight.distinctActivities >= 4,
      `Expected >=4 distinct student activities on focal spine, got ${spineDaylight.distinctActivities}`
    );
    const trafficDiag = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getTrafficDiagnostics());
    assert(
      trafficDiag && trafficDiag.totalVehicles >= 6,
      `Expected live TrafficSimulation with >=6 vehicles, got ${JSON.stringify(trafficDiag)}`
    );
    results.spineDaylight = spineDaylight;
    results.trafficDiag = {
      totalVehicles: trafficDiag.totalVehicles,
      movingCount: trafficDiag.movingCount,
      stoppedCount: trafficDiag.stoppedCount,
      deadlockCount: trafficDiag.deadlockCount,
    };
    await page.screenshot({ path: path.join(OUT_DIR, "p1-focal-plaza-daylight.png") });

    // 4. Interact with Naveed Ansari -> Branching Dialogue + Chai & Courtyard Canteen Economy (WO-04)
    await page.evaluate(() => {
      const d = window.__H12_DIAGNOSTICS__;
      d.teleportPlayerForQa(207.2, 323.8, -1.2);
    });
    await page.waitForTimeout(350);
    await page.keyboard.press("KeyE");
    await page.waitForTimeout(350);
    await page.getByText("Naveed Ansari").waitFor({ state: "visible", timeout: 6000 });
    await page.getByRole("button", { name: /Open Chai & Courtyard Canteen Menu/i }).click();
    await page.waitForTimeout(350);
    await page.getByText("Doodh Patti Chai").waitFor({ state: "visible", timeout: 6000 });
    await page.screenshot({ path: path.join(OUT_DIR, "p1-cafeteria-menu.png") });

    // Purchase Doodh Patti Chai (20 CR) and verify credits decrement honestly
    const creditsBefore = (await page.evaluate(() => window.__H12_DIAGNOSTICS__.getHudSnapshot())).progression.credits;
    const chaiRow = page.locator("li", { hasText: "Doodh Patti Chai" });
    await chaiRow.getByRole("button", { name: /Buy \(20 CR\)/i }).click();
    await page.waitForTimeout(250);
    const creditsAfter = (await page.evaluate(() => window.__H12_DIAGNOSTICS__.getHudSnapshot())).progression.credits;
    assert(
      creditsAfter === creditsBefore - 20,
      `Expected credits ${creditsBefore - 20} after buying chai, got ${creditsAfter}`
    );
    results.foodStallPurchase = { creditsBefore, creditsAfter };
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);

    // 5. Speak with Bilal Qureshi -> verify branching dialogue choices & draft Urdu review tag (NP-11, MI-10)
    await page.evaluate(() => {
      const d = window.__H12_DIAGNOSTICS__;
      d.teleportPlayerForQa(222.5, 298.8, 0);
    });
    await page.waitForTimeout(350);
    await page.keyboard.press("KeyE");
    await page.waitForTimeout(400);
    await page.getByRole("dialog", { name: /Dialogue with Bilal Qureshi/i }).waitFor({ state: "visible", timeout: 6000 });
    await page.screenshot({ path: path.join(OUT_DIR, "p1-branching-dialogue.png") });
    // Close dialogue cleanly with Escape and confirm game stays running (not double-paused!)
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
    const afterDialogueLifecycle = (await page.evaluate(() => window.__H12_DIAGNOSTICS__.getHudSnapshot())).lifecycle;
    assert(afterDialogueLifecycle === "running", `Escape closing dialogue must NOT pause the game, got ${afterDialogueLifecycle}`);

    // 6. Wardrobe Shalwar Kameez & Waistcoat + Commuter Bike Mount with Auto Helmet (NP-02, NP-04)
    const equipShalwar = await page.evaluate(() =>
      window.__H12_DIAGNOSTICS__.equipOutfit("outfit_shalwar_waistcoat")
    );
    assert(equipShalwar.ok === true, `Failed to equip outfit_shalwar_waistcoat: ${JSON.stringify(equipShalwar)}`);
    await page.waitForTimeout(550);

    await page.evaluate(() => {
      const d = window.__H12_DIAGNOSTICS__;
      const pos = d.getVehiclePosition("h12-commuter-bike");
      d.teleportPlayerForQa(pos[0] - 1.6, pos[2] + 0.3, 0);
    });
    await page.waitForTimeout(300);
    await page.keyboard.press("KeyF");
    await page.waitForTimeout(600);

    const bikeYaw = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getVehicleYaw("h12-commuter-bike"));
    await page.evaluate((y) => window.__H12_DIAGNOSTICS__.setCameraOrbit(y + Math.PI * 0.52, 0.14), bikeYaw);
    await page.waitForTimeout(500);

    const riderDiag = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getRiderDiagnostics());
    assert(riderDiag.mounted && riderDiag.visibleAncestry && riderDiag.visibleMeshCount > 0, "Rider with helmet/waistcoat must be visible");
    assert(riderDiag.saddleErrorM !== null && riderDiag.saddleErrorM <= 0.05, `Saddle error out of range: ${riderDiag.saddleErrorM}`);
    results.helmetRider = riderDiag;
    await page.screenshot({ path: path.join(OUT_DIR, "p1-wardrobe-helmet-rider.png") });

    // Dismount & equip Multan Cotton Kurta & Dupatta for conversational daylight close-up (AR-14, NP-02)
    await page.keyboard.press("KeyF");
    await page.waitForTimeout(450);
    const equipKurta = await page.evaluate(() =>
      window.__H12_DIAGNOSTICS__.equipOutfit("outfit_kurta_dupatta")
    );
    assert(equipKurta.ok === true, `Failed to equip outfit_kurta_dupatta: ${JSON.stringify(equipKurta)}`);
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      const d = window.__H12_DIAGNOSTICS__;
      d.teleportPlayerForQa(219.5, 312.5, 0.2);
      d.setCameraOrbit(Math.PI + 0.25, 0.12);
    });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT_DIR, "p1-kurta-dupatta-closeup.png") });

    // 7. Monsoon Rain Shelter Transition Verification (WO-05, A30)
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
    await page.getByRole("button", { name: "Atmosphere" }).click();
    await page.getByRole("button", { name: /Monsoon Rain/i }).click();
    await page.getByRole("button", { name: "Resume" }).click();
    await page.waitForTimeout(3200);

    const spineRain = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getCampusScheduleSummary());
    assert(spineRain.visibleCount >= 10, `Rain must not delete all students (got ${spineRain.visibleCount})`);
    assert(spineRain.shelteringCount >= 1, `Expected students shifting to rain shelter (got ${spineRain.shelteringCount})`);
    results.spineRain = spineRain;
    await page.screenshot({ path: path.join(OUT_DIR, "p1-rain-shelter-transition.png") });

    assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(" | ")}`);
    assert(httpErrors.length === 0, `HTTP errors: ${httpErrors.join(" | ")}`);
    assert(pageErrors.length === 0, `Page errors: ${pageErrors.join(" | ")}`);

    const buildIdentity = await page.evaluate(() => window.__H12_BUILD_IDENTITY__ ?? null);
    const report = {
      status: "PASS",
      browser: executablePath ?? "bundled-chromium",
      buildIdentity,
      results,
      consoleErrors,
      httpErrors,
      pageErrors,
    };
    fs.writeFileSync(path.join(OUT_DIR, "p1-p2-overhaul-qa-report.json"), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("P1/P2 Overhaul QA failed:", err);
  process.exit(1);
});
