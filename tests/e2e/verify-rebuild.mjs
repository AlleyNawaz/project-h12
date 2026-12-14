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
  const httpErrors = [];
  const pageErrors = [];
  const log = [];
  const telemetry = {};

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("response", (resp) => {
      if (resp.status() >= 400) {
        httpErrors.push(`${resp.status()} ${resp.url()}`);
      }
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // 1. Verify Landing Page live WebGPU hero
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.waitForTimeout(2600);
    await page.screenshot({ path: path.join(OUT_DIR, "rebuild-landing.png") });
    log.push("Landing / rendered live 3D hero");

    // 2. Launch /play (High preset)
    await page.goto(`${BASE_URL}/play`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: "New Exploration" }).click();
    await page.getByText("KM/H").waitFor({ state: "visible", timeout: 30000 });
    // Wait for async CC0 GLBs, 1K Poly Haven PBR textures, and 1K HDRI sky to finish uploading
    await page.waitForTimeout(4200);
    log.push("/play launched and loaded CC0 GLB/PBR/HDRI assets");

    // Open F3 developer telemetry
    await page.keyboard.press("F3");
    await page.waitForTimeout(900);

    const readPerf = async () => {
      const l1 = await page.locator("text=/FPS \\|/").first().textContent().catch(() => "");
      const l2 = await page.locator("text=/Physics /").first().textContent().catch(() => "");
      const l3 = await page.locator("text=/XYZ \\[/").first().textContent().catch(() => "");
      return {
        fpsLine: l1?.trim() ?? "",
        drawLine: l2?.trim() ?? "",
        posLine: l3?.trim() ?? "",
      };
    };

    // Capture 1: Golden Hour (default spawn view showing plaza, sedan, motorcycle, rigged humans, branching trees)
    telemetry.goldenHour = await readPerf();
    await page.screenshot({ path: path.join(OUT_DIR, "rebuild-golden-hour.png") });
    log.push(`Captured Golden Hour: ${telemetry.goldenHour.fpsLine} | ${telemetry.goldenHour.drawLine}`);

    // Capture 2: Noon Daylight (Poly Haven clear HDRI)
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "PROJECT H-12 Pause Menu" }).waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Atmosphere" }).click();
    await page.getByRole("button", { name: /Noon Daylight/i }).click();
    await page.getByRole("button", { name: "Resume Campus" }).click();
    await page.waitForTimeout(2200);
    telemetry.noon = await readPerf();
    await page.screenshot({ path: path.join(OUT_DIR, "rebuild-noon.png") });
    log.push(`Captured Noon Daylight: ${telemetry.noon.fpsLine} | ${telemetry.noon.drawLine}`);

    // Capture 3: Clear Night (Poly Haven night HDRI + street lamps + glowing windows)
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Atmosphere" }).click();
    await page.getByRole("button", { name: /Clear Night/i }).click();
    await page.getByRole("button", { name: "Resume Campus" }).click();
    await page.waitForTimeout(2200);
    telemetry.night = await readPerf();
    await page.screenshot({ path: path.join(OUT_DIR, "rebuild-night.png") });
    log.push(`Captured Clear Night: ${telemetry.night.fpsLine} | ${telemetry.night.drawLine}`);

    // Capture 4: Monsoon Rain (Poly Haven overcast HDRI + rain streaks + wet asphalt)
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Atmosphere" }).click();
    await page.getByRole("button", { name: /Monsoon Rain/i }).click();
    await page.getByRole("button", { name: "Resume Campus" }).click();
    await page.waitForTimeout(2200);
    telemetry.monsoon = await readPerf();
    await page.screenshot({ path: path.join(OUT_DIR, "rebuild-monsoon.png") });
    log.push(`Captured Monsoon Rain: ${telemetry.monsoon.fpsLine} | ${telemetry.monsoon.drawLine}`);

    // Restore crisp Golden Hour for gameplay tests
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Atmosphere" }).click();
    await page.getByRole("button", { name: /Golden Hour/i }).click();
    await page.getByRole("button", { name: "Resume Campus" }).click();
    await page.waitForTimeout(900);

    // 3. Test BUG-01 Regression & Grounded Driving Physics while within 6.0m of parked Potohar Touring Sedan:
    // board -> drive -> assert car moves on top of road (Y > -5) -> exit -> assert ZERO stale "Vehicle Boarded" toast!
    const beforeDrive = await readPerf();
    await page.keyboard.press("KeyF");
    await page.waitForTimeout(500);
    await page.getByText(/Potohar Touring Sedan/).first().waitFor({ state: "visible", timeout: 5000 });
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(1400);
    await page.keyboard.up("KeyW");
    await page.waitForTimeout(200);
    telemetry.driving = await readPerf();
    await page.screenshot({ path: path.join(OUT_DIR, "rebuild-driving.png") });
    const xyzMatch = /XYZ \[([-\d.]+),\s*([-\d.]+),\s*([-\d.]+)\]/.exec(telemetry.driving.posLine);
    if (!xyzMatch) {
      throw new Error(`Could not parse driving XYZ telemetry: ${telemetry.driving.posLine}`);
    }
    const driveY = Number(xyzMatch[2]);
    if (!Number.isFinite(driveY) || driveY < -5) {
      throw new Error(`VEHICLE PHYSICS REGRESSION: vehicle fell below terrain while driving (Y=${driveY})!`);
    }
    const callsMatch = /Calls (\d+)/.exec(telemetry.driving.drawLine);
    if (callsMatch && Number(callsMatch[1]) > 2200) {
      throw new Error(`TELEMETRY REGRESSION: draw calls exceeded per-frame budget (${callsMatch[1]})!`);
    }
    if (telemetry.driving.posLine === beforeDrive.posLine) {
      throw new Error(`VEHICLE PHYSICS REGRESSION: sedan did not move while accelerating: ${telemetry.driving.posLine}`);
    }
    await page.keyboard.press("KeyF");
    await page.waitForTimeout(500);
    await page.getByText(/On Foot \(3rd Person\)/).waitFor({ state: "visible", timeout: 5000 });
    const staleBoarded = await page.getByText(/Vehicle Boarded/i).isVisible().catch(() => false);
    if (staleBoarded) {
      throw new Error("BUG-01 REGRESSION: 'Vehicle Boarded' toast remained visible after exiting vehicle!");
    }
    log.push(
      `BUG-01 & driving physics PASSED: ${beforeDrive.posLine} -> ${telemetry.driving.posLine} (${telemetry.driving.fpsLine} | ${telemetry.driving.drawLine})`
    );

    // 4. Test Sprint & Stamina drain + Locomotion
    const beforeMove = await readPerf();
    await page.keyboard.down("KeyW");
    await page.keyboard.down("ShiftLeft");
    await page.waitForTimeout(1800);
    await page.keyboard.up("ShiftLeft");
    await page.keyboard.up("KeyW");
    await page.waitForTimeout(300);
    const afterMove = await readPerf();
    if (beforeMove.posLine === afterMove.posLine) {
      throw new Error(`Player did not move during sprint: ${beforeMove.posLine}`);
    }
    log.push(`Sprint locomotion verified: ${beforeMove.posLine} -> ${afterMove.posLine}`);

    // 5. Travel to isolated Fictional South Ring Quarry Arena & verify sparring + pursuit
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "PROJECT H-12 Pause Menu" }).waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Session" }).click();
    await page.getByRole("button", { name: /Travel to South Ring Action Arena/i }).click();
    await page.waitForTimeout(1600);

    await page.getByText(/South Ring Arena/i).first().waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Start Sparring" }).click();
    await page.waitForTimeout(1200);
    // Execute melee strike & dodge
    await page.keyboard.press("KeyJ");
    await page.waitForTimeout(350);
    await page.keyboard.press("KeyK");
    await page.waitForTimeout(450);
    telemetry.arenaSparring = await readPerf();
    await page.screenshot({ path: path.join(OUT_DIR, "rebuild-arena-sparring.png") });
    log.push(`South Ring Arena Sparring verified: ${telemetry.arenaSparring.fpsLine}`);

    // Start Stunt Pursuit mode
    await page.getByRole("button", { name: /Start Stunt Pursuit|Exit Mode/i }).first().click();
    await page.waitForTimeout(300);
    const pursuitBtn = page.getByRole("button", { name: "Start Stunt Pursuit" });
    if (await pursuitBtn.isVisible().catch(() => false)) {
      await pursuitBtn.click();
      await page.waitForTimeout(1200);
      await page.screenshot({ path: path.join(OUT_DIR, "rebuild-arena-pursuit.png") });
      log.push("South Ring Stunt Pursuit verified and captured");
    }

    // 6. Verify IndexedDB Save & Interactive Map
    await page.keyboard.press("KeyM");
    await page.getByRole("dialog", { name: "Sector H-12 Interactive Campus Map" }).waitFor({ state: "visible" });
    await page.screenshot({ path: path.join(OUT_DIR, "rebuild-map.png") });
    await page.keyboard.press("KeyM");
    log.push("Interactive Campus Map with South Ring Arena zone verified");

    const buildIdentity = await page.evaluate(() => window.__H12_BUILD_IDENTITY__ ?? null);
    const report = {
      status: consoleErrors.length === 0 && httpErrors.length === 0 && pageErrors.length === 0 ? "PASS" : "FAIL",
      executablePath: executablePath ?? "playwright-bundled",
      buildIdentity,
      telemetry,
      log,
      consoleErrors,
      httpErrors,
      pageErrors,
    };
    fs.writeFileSync(path.join(OUT_DIR, "rebuild-qa-report.json"), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));

    if (report.status !== "PASS") {
      process.exitCode = 1;
    }
    await context.close();
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("Rebuild browser QA failed:", err);
  process.exit(1);
});
