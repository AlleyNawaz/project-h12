import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const BASE_URL = process.env.H12_BASE_URL ?? "http://127.0.0.1:3000";
const OUT_DIR = path.resolve(import.meta.dirname, "../../.qa-artifacts");
fs.mkdirSync(OUT_DIR, { recursive: true });

const BRAVE_PATH = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
const executablePath = fs.existsSync(BRAVE_PATH) ? BRAVE_PATH : undefined;

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`P0 GATE A ASSERTION FAILED: ${msg}`);
  }
}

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
  const httpErrors = [];
  const pageErrors = [];
  const results = {};

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    let expectingInjected404 = false;
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        if (expectingInjected404 && msg.text().includes("404 (Not Found)")) return;
        consoleErrors.push(msg.text());
      }
    });
    page.on("response", (resp) => {
      if (resp.status() >= 400 && !resp.url().includes("nonexistent.glb")) {
        httpErrors.push(`${resp.status()} ${resp.url()}`);
      }
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // 0. Production hygiene check: plain /play without ?h12qa=1 must NOT expose QA mutators
    await page.goto(`${BASE_URL}/play`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "New Exploration" }).click();
    await page.getByText("KM/H").waitFor({ state: "visible", timeout: 30000 });
    const prodMutatorsExposed = await page.evaluate(() => {
      const d = window.__H12_DIAGNOSTICS__;
      return Boolean(d && (d.teleportPlayerForQa || d.swapRiderModelForQa || d.setCameraOrbit));
    });
    assert(!prodMutatorsExposed, "Production /play without ?h12qa=1 must NOT expose QA mutators!");

    // 1. Launch /play?h12qa=1 on localhost and wait for full GLB/PBR/HDRI/Physics readiness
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
    await page.waitForTimeout(1800);

    // Enable F3 developer diagnostics
    await page.keyboard.press("F3");
    await page.waitForTimeout(300);

    // Move player cleanly beside Margalla Touring Motorcycle (h12-scooter)
    await page.evaluate(() => {
      const d = window.__H12_DIAGNOSTICS__;
      const bikePos = d.getVehiclePosition("h12-scooter");
      d.teleportPlayerForQa(bikePos[0] - 1.8, bikePos[2] + 0.4, 0);
    });
    await page.waitForTimeout(400);

    // 2. A07: Real rapid F hold/spam check + legal mount onto Margalla Touring Motorcycle
    const beforeMountOcc = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getOccupancy());
    assert(beforeMountOcc.phase === "OnFoot", `Expected OnFoot before mount, got ${beforeMountOcc.phase}`);

    // Hold F down for 650ms (triggers keydown repeats; must emit ONE mount only!)
    await page.keyboard.down("KeyF");
    await page.waitForTimeout(650);
    await page.keyboard.up("KeyF");
    await page.waitForTimeout(250);

    const seatedOcc = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getOccupancy());
    const seatedDiag = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getRiderDiagnostics());
    assert(seatedOcc.phase === "Seated", `Expected Seated after F, got ${seatedOcc.phase}`);
    assert(seatedOcc.vehicleId === "h12-scooter", `Expected h12-scooter, got ${seatedOcc.vehicleId}`);
    assert(seatedDiag.mounted === true, "Rider diagnostics must report mounted=true");
    assert(seatedDiag.visibleAncestry === true, "Rider must have visibleAncestry=true");
    assert(seatedDiag.visibleMeshCount > 0, `Rider must have visible meshes, got ${seatedDiag.visibleMeshCount}`);
    assert(
      seatedDiag.saddleErrorM !== null && seatedDiag.saddleErrorM <= 0.06,
      `Saddle error out of tolerance: ${seatedDiag.saddleErrorM}`
    );
    assert(
      seatedDiag.leftWristErrorM !== null && seatedDiag.leftWristErrorM <= 0.05,
      `Left wrist error out of tolerance: ${seatedDiag.leftWristErrorM}`
    );
    assert(
      seatedDiag.rightWristErrorM !== null && seatedDiag.rightWristErrorM <= 0.05,
      `Right wrist error out of tolerance: ${seatedDiag.rightWristErrorM}`
    );
    assert(
      seatedDiag.leftFootErrorM !== null && seatedDiag.leftFootErrorM <= 0.06,
      `Left foot error out of tolerance: ${seatedDiag.leftFootErrorM}`
    );
    assert(
      seatedDiag.rightFootErrorM !== null && seatedDiag.rightFootErrorM <= 0.06,
      `Right foot error out of tolerance: ${seatedDiag.rightFootErrorM}`
    );
    results.seatedIdle = { seatedOcc, seatedDiag };

    // 3. A03 / A16: Capture true vehicle-aligned Rear, Side, Front, First-Person, and Photo views
    const bikeFwdYaw = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getVehicleYaw("h12-scooter"));
    assert(typeof bikeFwdYaw === "number" && Number.isFinite(bikeFwdYaw), "getVehicleYaw must return finite yaw");

    // True rear chase view (camera behind bike: yaw = bikeFwdYaw + PI)
    await page.evaluate((yaw) => window.__H12_DIAGNOSTICS__.setCameraOrbit(yaw + Math.PI, 0.22), bikeFwdYaw);
    await page.waitForTimeout(550);
    await page.screenshot({ path: path.join(OUT_DIR, "p0-moto-rear.png") });

    // True left side profile view (camera perpendicular left of bike)
    await page.evaluate((yaw) => window.__H12_DIAGNOSTICS__.setCameraOrbit(yaw + Math.PI * 0.5, 0.14), bikeFwdYaw);
    await page.waitForTimeout(550);
    await page.screenshot({ path: path.join(OUT_DIR, "p0-moto-side.png") });

    // True front 3/4 view (camera ahead of bike looking back at rider face/hands/windshield)
    await page.evaluate((yaw) => window.__H12_DIAGNOSTICS__.setCameraOrbit(yaw + 0.28, 0.16), bikeFwdYaw);
    await page.waitForTimeout(550);
    await page.screenshot({ path: path.join(OUT_DIR, "p0-moto-front.png") });

    // First-person view (V) -> aligns forward at rider eye height over handlebars/windshield, head culled
    await page.keyboard.press("KeyV");
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(OUT_DIR, "p0-moto-first-person.png") });
    await page.keyboard.press("KeyV");
    await page.waitForTimeout(450);
    const restored3pDiag = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getRiderDiagnostics());
    assert(restored3pDiag.visibleAncestry && restored3pDiag.visibleMeshCount > 0, "Rider must remain visible after 1st->3rd toggle");

    // Restore rear chase camera before driving
    await page.evaluate((yaw) => window.__H12_DIAGNOSTICS__.setCameraOrbit(yaw + Math.PI, 0.22), bikeFwdYaw);
    await page.waitForTimeout(350);

    // Photo Mode (P) -> verify seated rider stays visible in photo orbit view
    await page.keyboard.press("KeyP");
    await page.waitForTimeout(450);
    const photoDiag = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getRiderDiagnostics());
    assert(photoDiag.visibleAncestry && photoDiag.visibleMeshCount > 0, "Rider must stay visible in Photo Mode");
    await page.screenshot({ path: path.join(OUT_DIR, "p0-moto-photo.png") });
    await page.keyboard.press("KeyP");
    await page.waitForTimeout(350);

    // 4. A09 / A10 / A12: Sustained motorcycle driving, steering lean, turning, and braking
    const startBikePos = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getVehiclePosition("h12-scooter"));
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(2400);
    const afterStraightSnap = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getHudSnapshot());
    await page.keyboard.down("KeyA");
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(OUT_DIR, "p0-moto-turning.png") });
    await page.keyboard.up("KeyA");
    await page.keyboard.down("KeyD");
    await page.waitForTimeout(900);
    await page.keyboard.up("KeyD");
    await page.keyboard.up("KeyW");

    // Brake cleanly with S
    await page.keyboard.down("KeyS");
    await page.waitForTimeout(1200);
    await page.keyboard.up("KeyS");
    await page.waitForTimeout(250);

    const endBikePos = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getVehiclePosition("h12-scooter"));
    const bikeTelemetry = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getVehicleTelemetry("h12-scooter"));
    const moveDistM = Math.hypot(endBikePos[0] - startBikePos[0], endBikePos[2] - startBikePos[2]);
    const peakSpeedKmh = Math.max(
      afterStraightSnap.speedKmh,
      ...bikeTelemetry.ring.map((s) => Math.abs(s.forwardSpeedMs) * 3.6)
    );
    assert(moveDistM > 10, `Motorcycle displacement too small (${moveDistM.toFixed(2)}m)`);
    assert(peakSpeedKmh >= 30, `Motorcycle peak speed below 30 km/h (${peakSpeedKmh.toFixed(1)} km/h)`);
    assert(bikeTelemetry.floorGuardCount === 0, `Floor guard triggered unexpectedly (${bikeTelemetry.floorGuardCount})`);
    assert(
      bikeTelemetry.freeze.classification !== "suspected_freeze",
      `Unexpected suspected_freeze during driving: ${JSON.stringify(bikeTelemetry.freeze)}`
    );
    results.driving = {
      startBikePos,
      endBikePos,
      moveDistM: +moveDistM.toFixed(2),
      peakSpeedKmh: +peakSpeedKmh.toFixed(1),
      floorGuardCount: bikeTelemetry.floorGuardCount,
      boundaryCorrectionCount: bikeTelemetry.boundaryCorrectionCount,
      terrainFallbackCount: bikeTelemetry.terrainFallbackCount,
      freezeClassification: bikeTelemetry.freeze.classification,
      ringSamples: bikeTelemetry.ring.length,
    };

    // 5. A06: Valid rider model swap + failed swap resilience while seated
    await page.evaluate(() =>
      window.__H12_DIAGNOSTICS__.swapRiderModelForQa("/assets/models/characters/man_adventurer.glb")
    );
    await page.waitForFunction(
      () =>
        window.__H12_DIAGNOSTICS__.getRiderDiagnostics().modelUrl.includes("man_adventurer.glb") &&
        window.__H12_DIAGNOSTICS__.getRiderDiagnostics().rigReady,
      { timeout: 10000 }
    );
    await page.waitForTimeout(300);
    const swappedDiag = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getRiderDiagnostics());
    assert(
      swappedDiag.mounted &&
        swappedDiag.rigReady &&
        swappedDiag.visibleMeshCount > 0 &&
        swappedDiag.modelUrl.includes("man_adventurer.glb"),
      `Rider must swap cleanly to man_adventurer while seated, got ${swappedDiag.modelUrl}`
    );

    expectingInjected404 = true;
    await page.evaluate(() =>
      window.__H12_DIAGNOSTICS__.swapRiderModelForQa("/assets/models/characters/nonexistent.glb")
    );
    await page.waitForTimeout(500);
    expectingInjected404 = false;
    const failedSwapDiag = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getRiderDiagnostics());
    assert(
      failedSwapDiag.mounted && failedSwapDiag.rigReady && failedSwapDiag.visibleMeshCount > 0,
      "Previous ready rider rig must remain mounted when swap fails"
    );
    assert(failedSwapDiag.lastSwapError !== null, "Failed swap must record lastSwapError");
    results.swapResilience = {
      swappedModel: swappedDiag.modelUrl,
      retainedAfterFailure: failedSwapDiag.rigReady && failedSwapDiag.visibleMeshCount > 0,
      lastSwapError: failedSwapDiag.lastSwapError,
    };

    // 6. A18: Focus blur clears held throttle; fresh input resumes driving cleanly
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(350);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.keyboard.up("KeyW");
    await page.waitForTimeout(700);
    const speedAfterBlur = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getHudSnapshot().speedKmh);
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(900);
    await page.keyboard.up("KeyW");
    const speedAfterResume = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getHudSnapshot().speedKmh);
    assert(speedAfterResume > speedAfterBlur, `Expected bike to re-accelerate after blur (${speedAfterBlur} -> ${speedAfterResume})`);
    results.focusRecovery = { speedAfterBlur, speedAfterResume };

    // 7. A23 / A08: Safe exit + BUG-01 zero stale toast + clean standing posture
    await page.keyboard.press("KeyS");
    await page.waitForTimeout(300);
    await page.keyboard.press("KeyF");
    await page.waitForTimeout(550);
    const exitedOcc = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getOccupancy());
    const exitedDiag = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getRiderDiagnostics());
    assert(exitedOcc.phase === "OnFoot", `Expected OnFoot after exit, got ${exitedOcc.phase}`);
    assert(!exitedDiag.mounted, "Rider must report mounted=false after exit");
    const staleToastVisible = await page.getByText(/Vehicle Boarded/i).isVisible().catch(() => false);
    assert(!staleToastVisible, "BUG-01 REGRESSION: Vehicle Boarded toast visible while OnFoot");
    await page.screenshot({ path: path.join(OUT_DIR, "p0-moto-dismount.png") });
    results.dismount = { exitedOcc, staleToastVisible };

    // 8. Second motorcycle fixture (h12-commuter-bike: Islamabad 125 Commuter Motorcycle)
    await page.evaluate(() => {
      const d = window.__H12_DIAGNOSTICS__;
      const pos = d.getVehiclePosition("h12-commuter-bike");
      d.teleportPlayerForQa(pos[0] - 1.6, pos[2] + 0.4, 0);
    });
    await page.waitForTimeout(400);
    await page.keyboard.press("KeyF");
    await page.waitForTimeout(500);
    const commuterOcc = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getOccupancy());
    const commuterDiag = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getRiderDiagnostics());
    assert(commuterOcc.phase === "Seated" && commuterOcc.vehicleId === "h12-commuter-bike", "Failed to board h12-commuter-bike");
    assert(commuterDiag.mounted && commuterDiag.visibleMeshCount > 0, "Rider must be visible on commuter bike");
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(1000);
    await page.keyboard.up("KeyW");
    await page.screenshot({ path: path.join(OUT_DIR, "p0-commuter-bike.png") });
    results.commuterBike = { commuterOcc, commuterDiag };

    // 9. A21: Save while seated, reload /play, Continue Saved Session -> verify safe_on_foot_near_vehicle_v2
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "PROJECT H-12 Pause Menu" }).waitFor({ state: "visible" });
    await page.getByRole("button", { name: /Save Progress/i }).click();
    await page.waitForTimeout(500);
    await page.goto(`${BASE_URL}/play`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Continue Saved Session" }).click();
    await page.getByText("KM/H").waitFor({ state: "visible", timeout: 30000 });
    await page.waitForTimeout(1200);
    const restoredOcc = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getOccupancy());
    assert(restoredOcc.phase === "OnFoot", `Expected safe_on_foot_near_vehicle_v2 restore -> OnFoot, got ${restoredOcc.phase}`);
    results.saveRestore = { restoredOcc };

    // 10. A60: Leave /play -> / -> /play twice cleanly without leaks/errors
    for (let i = 0; i < 2; i++) {
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.goto(`${BASE_URL}/play`, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "New Exploration" }).click();
      await page.getByText("KM/H").waitFor({ state: "visible", timeout: 30000 });
      await page.waitForTimeout(600);
    }
    const finalOcc = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getOccupancy());
    assert(finalOcc.phase === "OnFoot", "Clean re-entry must start OnFoot");
    results.reentryCycles = 2;

    const buildIdentity = await page.evaluate(() => window.__H12_BUILD_IDENTITY__ ?? null);
    const report = {
      status: consoleErrors.length === 0 && httpErrors.length === 0 && pageErrors.length === 0 ? "PASS" : "FAIL",
      browser: executablePath ?? "playwright-bundled",
      buildIdentity,
      results,
      consoleErrors,
      httpErrors,
      pageErrors,
    };
    fs.writeFileSync(path.join(OUT_DIR, "p0-motorcycle-qa-report.json"), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    if (report.status !== "PASS") process.exitCode = 1;
    await context.close();
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("P0 Motorcycle Gate A QA failed:", err);
  process.exit(1);
});
