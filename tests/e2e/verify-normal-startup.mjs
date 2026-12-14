import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const BASE_URL = process.env.H12_URL ?? "http://127.0.0.1:3000";
const OUT_DIR = path.resolve(process.cwd(), ".qa-artifacts/recovery");
fs.mkdirSync(OUT_DIR, { recursive: true });

function assert(cond, message) {
  if (!cond) {
    throw new Error(`ORDINARY STARTUP QA ASSERTION FAILED: ${message}`);
  }
}

async function readNormalDiagnostics(page) {
  return page.evaluate(() => {
    const d = window.__H12_DIAGNOSTICS__;
    const hud = d?.getHudSnapshot?.() ?? null;
    const pipeline = d?.getPopulationPipelineReport?.() ?? null;
    const player = d?.getPlayerRenderability?.() ?? null;
    const rider = d?.getRiderDiagnostics?.() ?? null;
    const input = d?.getInputLifecycleDiagnostics?.() ?? null;
    const perfSession = d?.getPerformanceSessionReport?.() ?? null;
    const buildIdentity = window.__H12_BUILD_IDENTITY__ ?? null;
    return {
      hasDiagnostics: Boolean(d),
      hasQaMutators: Boolean(d?.teleportPlayerForQa),
      buildIdentity,
      player,
      rider,
      input,
      perfSession: perfSession
        ? {
            evaluatedFrames: perfSession.evaluatedFrames,
            frameMsP50: perfSession.frameMsP50,
            frameMsP95: perfSession.frameMsP95,
            meetsMediumTarget33ms: perfSession.meetsMediumTarget33ms,
            resourceTrend: perfSession.resourceTrend,
          }
        : null,
      pipeline: pipeline
        ? {
            configured: pipeline.configured,
            decoded: pipeline.decoded,
            rigValid: pipeline.rigValid,
            sceneAttached: pipeline.sceneAttached,
            scheduleVisible: pipeline.scheduleVisible,
            budgetEnabled: pipeline.budgetEnabled,
            nearby60m: pipeline.nearby60m,
            loadedNearby60m: pipeline.loadedNearby60m,
            loadedStoryNpcs: pipeline.loadedStoryNpcs,
            inCameraFrustum: pipeline.inCameraFrustum,
            renderedCandidates: pipeline.renderedCandidates,
            failedCount: pipeline.failedCount,
            pendingCount: pipeline.pendingCount,
            distinctNearbyActivities: pipeline.distinctNearbyActivities,
            presetFloorMet: pipeline.presetFloorMet,
            reasonBreakdown: pipeline.reasonBreakdown,
            timeOfDayHours: pipeline.timeOfDayHours,
          }
        : null,
      hud: hud
        ? {
            lifecycle: hud.lifecycle,
            playerPosition: hud.playerPosition,
            playerYaw: hud.playerYaw,
            speedKmh: hud.speedKmh,
            inVehicleId: hud.inVehicleId,
            inVehicleName: hud.inVehicleName,
            clockText: hud.clockText,
            weather: hud.atmosphere?.weather,
            timeOfDayHours: hud.atmosphere?.timeOfDayHours,
            interactionPrompt: hud.interactionPrompt,
            activeDialogueNpc: hud.activeDialogue?.npc?.id ?? null,
            activeMissionId: hud.activeMission?.id ?? null,
            preset: hud.settings?.graphics?.preset,
            pedestrianCount: hud.settings?.graphics?.pedestrianCount,
            populationStatus: hud.populationStatus,
            performance: hud.performance,
          }
        : null,
    };
  });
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
    args: ["--no-sandbox"],
  });

  const summary = {
    ordinaryLaunch: true,
    qaMutations: [],
    baseUrl: BASE_URL,
    scenarios: {},
  };

  try {
    // =========================================================================
    // 1. T001 + T004: Clean Ordinary High /play Launch (NO ?h12qa=1, default 17.1 clock & camera)
    // =========================================================================
    const ctxHigh = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctxHigh.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    const httpErrors = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(String(err)));
    page.on("response", (res) => {
      if (res.status() >= 400 && !res.url().includes("favicon")) {
        httpErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto(`${BASE_URL}/play`, { waitUntil: "networkidle" });
    await page.getByText("Build & Runtime Identity:").waitFor({ state: "visible", timeout: 15000 });

    const clickTs = Date.now();
    await page.getByRole("button", { name: "New Exploration" }).click();
    await page.getByText("KM/H").waitFor({ state: "visible", timeout: 30000 });
    const msToReady = Date.now() - clickTs;

    // Exact t = 0s frame right after readiness completes
    await page.screenshot({ path: path.join(OUT_DIR, "recovery-normal-high-t0.png") });
    const t0 = await readNormalDiagnostics(page);

    assert(t0.hasDiagnostics, "Read-only diagnostics must be available on localhost");
    assert(!t0.hasQaMutators, "Production ordinary /play must NOT expose QA mutators");
    assert(
      Boolean(t0.buildIdentity?.buildSha && t0.buildIdentity.buildSha !== "local-dev"),
      `Build identity must carry real commit SHA, got ${JSON.stringify(t0.buildIdentity)}`
    );
    assert(
      Boolean(t0.buildIdentity?.assetManifestHash && t0.buildIdentity.assetManifestHash.length >= 8),
      `Build identity must carry non-empty assetManifestHash, got ${JSON.stringify(t0.buildIdentity)}`
    );
    assert(t0.player?.rigReady && t0.player.skinnedMeshCount > 0 && t0.player.hasFiniteWorldBounds, `Player rig must be loaded with SkinnedMesh at t=0: ${JSON.stringify(t0.player)}`);
    assert(t0.pipeline.failedCount === 0, `Zero character GLB failures expected at t=0, got ${t0.pipeline.failedCount}`);
    assert(t0.pipeline.loadedNearby60m >= 10, `High t=0 must have >= 10 loaded nearby adults, got ${t0.pipeline.loadedNearby60m}`);
    assert(t0.pipeline.inCameraFrustum >= 4, `High t=0 must have >= 4 loaded adults in initial camera frustum, got ${t0.pipeline.inCameraFrustum}`);
    assert(
      t0.pipeline.inCameraFrustum === t0.pipeline.reasonBreakdown.visible_in_frustum,
      `Frustum metric must match visible_in_frustum breakdown (${t0.pipeline.inCameraFrustum} vs ${t0.pipeline.reasonBreakdown.visible_in_frustum})`
    );
    assert(t0.pipeline.distinctNearbyActivities >= 3, `Expected >= 3 distinct nearby activities at t=0, got ${t0.pipeline.distinctNearbyActivities}`);

    // Wait 5 seconds untouched (default 17.1 Golden Hour, default camera)
    await page.waitForTimeout(5000);
    await page.screenshot({ path: path.join(OUT_DIR, "recovery-normal-high-t5.png") });
    const t5 = await readNormalDiagnostics(page);

    assert(t5.pipeline.loadedNearby60m >= 10, `High t=5s must keep >= 10 loaded nearby adults (no frame-1 exodus!), got ${t5.pipeline.loadedNearby60m}`);
    assert(t5.pipeline.inCameraFrustum >= 4, `High t=5s must keep >= 4 loaded adults visible in opening frustum, got ${t5.pipeline.inCameraFrustum}`);
    assert(
      t5.pipeline.inCameraFrustum === t5.pipeline.reasonBreakdown.visible_in_frustum,
      `High t=5s frustum count must match visible_in_frustum (${t5.pipeline.inCameraFrustum} vs ${t5.pipeline.reasonBreakdown.visible_in_frustum})`
    );

    // First-five-minutes loop (T004): Walk forward toward Bilal Qureshi cleanly (no bush!)
    // Use real KeyW input until reaching Bilal's prompt range (bounded at 9s wall-clock for CPU load resilience)
    await page.keyboard.down("KeyW");
    const bilalWalkStart = Date.now();
    while (Date.now() - bilalWalkStart < 9000) {
      await page.waitForTimeout(350);
      const stepDiag = await readNormalDiagnostics(page);
      if ((stepDiag.hud?.interactionPrompt ?? "").includes("Bilal")) {
        break;
      }
    }
    await page.keyboard.up("KeyW");
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(OUT_DIR, "recovery-bilal-approach.png") });
    const nearBilal = await readNormalDiagnostics(page);

    // Mandatory T004 Dialogue Check: Bilal Qureshi MUST be reachable and dialogue MUST open cleanly
    assert(
      (nearBilal.hud?.interactionPrompt ?? "").includes("Bilal"),
      `Expected Bilal interaction prompt after walking forward, got "${nearBilal.hud?.interactionPrompt}" at ${JSON.stringify(nearBilal.hud?.playerPosition)}`
    );
    await page.keyboard.press("KeyE");
    await page.waitForTimeout(450);
    const dlg = await readNormalDiagnostics(page);
    const dialogueOpened = dlg.hud?.activeDialogueNpc === "npc_bilal";
    await page.screenshot({ path: path.join(OUT_DIR, "recovery-bilal-dialogue.png") });
    assert(dialogueOpened, "T004 mandatory check: Bilal Qureshi dialogue MUST open on KeyE");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);

    // Mandatory T004 Motorcycle Mount, Sustained Drive & Clean Dismount Check
    await page.keyboard.down("KeyD");
    const bikeWalkStart = Date.now();
    while (Date.now() - bikeWalkStart < 6000) {
      await page.waitForTimeout(300);
      const stepDiag = await readNormalDiagnostics(page);
      if ((stepDiag.hud?.interactionPrompt ?? "").includes("Press F")) {
        break;
      }
    }
    await page.keyboard.up("KeyD");
    await page.waitForTimeout(300);
    const nearBike = await readNormalDiagnostics(page);
    assert(
      (nearBike.hud?.interactionPrompt ?? "").includes("Press F"),
      `T004 mandatory check: expected nearby motorcycle mount prompt, got "${nearBike.hud?.interactionPrompt}"`
    );

    await page.keyboard.press("KeyF");
    await page.waitForTimeout(550);
    const mountStart = await readNormalDiagnostics(page);
    const bikeId = mountStart.hud?.inVehicleId ?? null;
    assert(
      bikeId === "h12-scooter" || bikeId === "h12-commuter-bike",
      `T004 mandatory check: expected mounted motorcycle (h12-scooter or h12-commuter-bike), got "${bikeId}"`
    );
    const mountStartPos = mountStart.hud?.playerPosition ?? [0, 0, 0];

    await page.keyboard.down("KeyW");
    const rideStart = Date.now();
    while (Date.now() - rideStart < 6000) {
      await page.waitForTimeout(350);
      const cur = await readNormalDiagnostics(page);
      const curPos = cur.hud?.playerPosition ?? mountStartPos;
      if (Math.hypot(curPos[0] - mountStartPos[0], curPos[2] - mountStartPos[2]) >= 10) {
        break;
      }
    }
    await page.keyboard.up("KeyW");
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT_DIR, "recovery-normal-vehicle-ride.png") });
    const riding = await readNormalDiagnostics(page);
    const bikeMounted = Boolean(riding.hud?.inVehicleId);
    const bikeRiderCheck = riding.rider;
    const rideEndPos = riding.hud?.playerPosition ?? [0, 0, 0];
    const bikeMoveDistM = Math.hypot(
      rideEndPos[0] - mountStartPos[0],
      rideEndPos[2] - mountStartPos[2]
    );
    assert(bikeMounted, "T004 mandatory check: player must remain mounted during sustained drive");
    assert(
      bikeMoveDistM > 3.0,
      `T004 mandatory check: motorcycle must drive forward > 3m, moved ${bikeMoveDistM.toFixed(2)}m`
    );
    assert(
      Boolean(riding.rider?.mounted && riding.rider.rigReady && riding.rider.visibleMeshCount > 0),
      `Mounted motorcycle must have visible ready rider: ${JSON.stringify(riding.rider)}`
    );

    // Dismount cleanly and verify OnFoot return
    await page.keyboard.press("KeyF");
    await page.waitForTimeout(550);
    const afterDismount = await readNormalDiagnostics(page);
    assert(
      afterDismount.hud?.inVehicleId === null,
      `T004 mandatory check: dismount must return OnFoot, got inVehicleId=${afterDismount.hud?.inVehicleId}`
    );
    const savedPosBeforeContinue = afterDismount.hud?.playerPosition ?? [0, 0, 0];

    // Save via Pause Drawer
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: /^Save/i }).first().click();
    await page.waitForTimeout(700);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);

    assert(consoleErrors.length === 0, `Ordinary High launch had console errors: ${consoleErrors.join(" | ")}`);
    assert(pageErrors.length === 0, `Ordinary High launch had page errors: ${pageErrors.join(" | ")}`);
    assert(httpErrors.length === 0, `Ordinary High launch had HTTP errors: ${httpErrors.join(" | ")}`);

    summary.scenarios.normalHigh = {
      msToReady,
      t0,
      t5,
      nearBilalPos: nearBilal.hud?.playerPosition,
      nearBilalPrompt: nearBilal.hud?.interactionPrompt,
      dialogueOpened,
      bikeId,
      bikeMounted,
      bikeMoveDistM: Number(bikeMoveDistM.toFixed(2)),
      bikeRiderCheck,
      savedPosBeforeContinue,
      consoleErrors: consoleErrors.length,
      pageErrors: pageErrors.length,
      httpErrors: httpErrors.length,
    };

    // =========================================================================
    // 2. T003: Route Leave/Reentry + Continue Saved Session
    // =========================================================================
    const contConsoleErrors = [];
    const contPageErrors = [];
    const contHttpErrors = [];
    const onContConsole = (msg) => {
      if (msg.type() === "error") contConsoleErrors.push(msg.text());
    };
    const onContPageError = (err) => contPageErrors.push(err.message);
    const onContResp = (res) => {
      if (res.status() >= 400) contHttpErrors.push(`${res.status()} ${res.url()}`);
    };
    page.on("console", onContConsole);
    page.on("pageerror", onContPageError);
    page.on("response", onContResp);

    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    await page.goto(`${BASE_URL}/play`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Continue Saved Session" }).waitFor({ state: "visible", timeout: 15000 });
    await page.getByRole("button", { name: "Continue Saved Session" }).click();
    await page.getByText("KM/H").waitFor({ state: "visible", timeout: 30000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(OUT_DIR, "recovery-normal-continue.png") });
    const cont = await readNormalDiagnostics(page);
    assert(contConsoleErrors.length === 0, `Continue scenario console errors: ${contConsoleErrors.join(" | ")}`);
    assert(contPageErrors.length === 0, `Continue scenario page errors: ${contPageErrors.join(" | ")}`);
    assert(contHttpErrors.length === 0, `Continue scenario HTTP errors: ${contHttpErrors.join(" | ")}`);
    assert(cont.player?.rigReady && cont.player.skinnedMeshCount > 0, "Continue player rig must be ready with SkinnedMesh");
    assert(cont.pipeline.loadedNearby60m >= 8, `Continue must keep >= 8 loaded nearby adults, got ${cont.pipeline.loadedNearby60m}`);
    assert((cont.input?.activeListenerCount ?? 99) <= 12, `Route reentry must not leak input listeners, got ${cont.input?.activeListenerCount}`);
    const contPos = cont.hud?.playerPosition ?? [0, 0, 0];
    const restoreDeltaM = Math.hypot(
      contPos[0] - savedPosBeforeContinue[0],
      contPos[2] - savedPosBeforeContinue[2]
    );
    assert(
      restoreDeltaM < 5.0,
      `Continue must restore near saved position (${JSON.stringify(savedPosBeforeContinue)}), got ${JSON.stringify(contPos)} (delta=${restoreDeltaM.toFixed(2)}m)`
    );
    summary.scenarios.normalContinue = {
      ...cont,
      restoreDeltaM: Number(restoreDeltaM.toFixed(2)),
      consoleErrors: contConsoleErrors.length,
      pageErrors: contPageErrors.length,
      httpErrors: contHttpErrors.length,
    };
    await ctxHigh.close();

    // =========================================================================
    // 3. T009: Clean Ordinary Medium Preset Launch (1440x900)
    // =========================================================================
    const ctxMed = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pageMed = await ctxMed.newPage();
    const medConsoleErrors = [];
    const medPageErrors = [];
    const medHttpErrors = [];
    pageMed.on("console", (msg) => {
      if (msg.type() === "error") medConsoleErrors.push(msg.text());
    });
    pageMed.on("pageerror", (err) => medPageErrors.push(err.message));
    pageMed.on("response", (res) => {
      if (res.status() >= 400) medHttpErrors.push(`${res.status()} ${res.url()}`);
    });
    await pageMed.goto(`${BASE_URL}/play`, { waitUntil: "networkidle" });
    await pageMed.getByRole("button", { name: /^medium/i }).click();
    await pageMed.getByRole("button", { name: "New Exploration" }).click();
    await pageMed.getByText("KM/H").waitFor({ state: "visible", timeout: 30000 });
    await pageMed.waitForTimeout(5000);
    await pageMed.screenshot({ path: path.join(OUT_DIR, "recovery-normal-medium-t5.png") });
    const med = await readNormalDiagnostics(pageMed);
    assert(medConsoleErrors.length === 0, `Medium scenario console errors: ${medConsoleErrors.join(" | ")}`);
    assert(medPageErrors.length === 0, `Medium scenario page errors: ${medPageErrors.join(" | ")}`);
    assert(medHttpErrors.length === 0, `Medium scenario HTTP errors: ${medHttpErrors.join(" | ")}`);
    assert(med.hud?.preset === "medium", `Expected medium preset, got ${med.hud?.preset}`);
    assert(med.pipeline.loadedNearby60m >= 8, `Medium preset must have >= 8 loaded nearby adults, got ${med.pipeline.loadedNearby60m}`);
    assert(med.pipeline.inCameraFrustum >= 3, `Medium preset must have >= 3 visible in opening frustum, got ${med.pipeline.inCameraFrustum}`);
    summary.scenarios.normalMedium = {
      ...med,
      consoleErrors: medConsoleErrors.length,
      pageErrors: medPageErrors.length,
      httpErrors: medHttpErrors.length,
    };
    await ctxMed.close();

    // =========================================================================
    // 4. T009: Clean Ordinary Low Preset Launch + Double-Click Launch Idempotency (T003)
    // =========================================================================
    const ctxLow = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const pageLow = await ctxLow.newPage();
    const lowConsoleErrors = [];
    const lowPageErrors = [];
    const lowHttpErrors = [];
    pageLow.on("console", (msg) => {
      if (msg.type() === "error") lowConsoleErrors.push(msg.text());
    });
    pageLow.on("pageerror", (err) => lowPageErrors.push(err.message));
    pageLow.on("response", (res) => {
      if (res.status() >= 400) lowHttpErrors.push(`${res.status()} ${res.url()}`);
    });
    await pageLow.goto(`${BASE_URL}/play`, { waitUntil: "networkidle" });
    await pageLow.getByRole("button", { name: /^low/i }).click();
    const launchBtn = pageLow.getByRole("button", { name: "New Exploration" });
    await launchBtn.dblclick();
    await pageLow.getByText("KM/H").waitFor({ state: "visible", timeout: 30000 });
    await pageLow.waitForTimeout(5000);
    await pageLow.screenshot({ path: path.join(OUT_DIR, "recovery-normal-low-720p-t5.png") });
    const low = await readNormalDiagnostics(pageLow);
    assert(lowConsoleErrors.length === 0, `Low 720p scenario console errors: ${lowConsoleErrors.join(" | ")}`);
    assert(lowPageErrors.length === 0, `Low 720p scenario page errors: ${lowPageErrors.join(" | ")}`);
    assert(lowHttpErrors.length === 0, `Low 720p scenario HTTP errors: ${lowHttpErrors.join(" | ")}`);
    assert(low.hud?.preset === "low", `Expected low preset, got ${low.hud?.preset}`);
    assert(low.pipeline.loadedNearby60m >= 4, `Low preset must have >= 4 loaded nearby adults, got ${low.pipeline.loadedNearby60m}`);
    assert(low.pipeline.inCameraFrustum >= 2, `Low preset must have >= 2 visible in opening frustum, got ${low.pipeline.inCameraFrustum}`);
    assert((low.input?.activeListenerCount ?? 99) <= 12, `Double-click launch must keep single listener set, got ${low.input?.activeListenerCount}`);
    summary.scenarios.normalLow720p = {
      ...low,
      consoleErrors: lowConsoleErrors.length,
      pageErrors: lowPageErrors.length,
      httpErrors: lowHttpErrors.length,
    };
    await ctxLow.close();

    // =========================================================================
    // 5. T002 + T005: HTML-as-GLB Fallback Rejection & Retry Recovery (NO Silent Empty World!)
    // =========================================================================
    const ctxFail = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pageFail = await ctxFail.newPage();
    const retryConsoleErrors = [];
    const retryPageErrors = [];
    const retryHttpErrors = [];
    let interceptHtml = true;
    pageFail.on("console", (msg) => {
      if (!interceptHtml && msg.type() === "error") retryConsoleErrors.push(msg.text());
    });
    pageFail.on("pageerror", (err) => {
      if (!interceptHtml) retryPageErrors.push(err.message);
    });
    pageFail.on("response", (res) => {
      if (!interceptHtml && res.status() >= 400) retryHttpErrors.push(`${res.status()} ${res.url()}`);
    });
    await pageFail.route("**/assets/models/characters/**", (route) => {
      if (interceptHtml) {
        return route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body: "<!DOCTYPE html><html><body>SPA fallback error</body></html>",
        });
      }
      return route.continue();
    });

    await pageFail.goto(`${BASE_URL}/play`, { waitUntil: "networkidle" });
    await pageFail.getByRole("button", { name: "New Exploration" }).click();

    // Must surface recoverable error alert (HTML FALLBACK), NOT enter empty playing world!
    const retryBtn = pageFail.getByRole("button", { name: "Retry Launch" });
    await retryBtn.waitFor({ state: "visible", timeout: 25000 });
    const alertText = await pageFail.locator("body").innerText();
    await pageFail.screenshot({ path: path.join(OUT_DIR, "recovery-html-fallback-error.png") });
    assert(
      /HTML FALLBACK|html_fallback/i.test(alertText),
      `Expected HTML FALLBACK error category on HTML-as-GLB response, got: ${alertText}`
    );
    const hudVisibleOnFailure = await pageFail.getByText("KM/H").isVisible().catch(() => false);
    assert(!hudVisibleOnFailure, "Failed required character assets must NOT enter gameplay HUD!");

    // Now unblock assets and click Retry Launch -> must recover cleanly to populated world!
    interceptHtml = false;
    await retryBtn.click();
    await pageFail.getByText("KM/H").waitFor({ state: "visible", timeout: 30000 });
    await pageFail.waitForTimeout(2500);
    await pageFail.screenshot({ path: path.join(OUT_DIR, "recovery-after-retry.png") });
    const afterRetry = await readNormalDiagnostics(pageFail);
    assert(retryConsoleErrors.length === 0, `Retry recovery console errors: ${retryConsoleErrors.join(" | ")}`);
    assert(retryPageErrors.length === 0, `Retry recovery page errors: ${retryPageErrors.join(" | ")}`);
    assert(retryHttpErrors.length === 0, `Retry recovery HTTP errors: ${retryHttpErrors.join(" | ")}`);
    assert(afterRetry.player?.rigReady && afterRetry.player.meshCount > 0, "Retry recovery must mount valid player rig");
    assert(afterRetry.pipeline.loadedNearby60m >= 10, `Retry recovery must load >= 10 nearby adults, got ${afterRetry.pipeline.loadedNearby60m}`);
    assert(afterRetry.pipeline.failedCount === 0, `Retry recovery must have 0 failed character loads, got ${afterRetry.pipeline.failedCount}`);

    summary.scenarios.htmlFallbackAndRetry = {
      errorBadgeDetected: true,
      hudBlockedOnFailure: !hudVisibleOnFailure,
      afterRetry,
      postRetryConsoleErrors: retryConsoleErrors.length,
      postRetryPageErrors: retryPageErrors.length,
      postRetryHttpErrors: retryHttpErrors.length,
    };
    await ctxFail.close();
  } finally {
    await browser.close();
  }

  fs.writeFileSync(path.join(OUT_DIR, "ordinary-startup-report.json"), JSON.stringify(summary, null, 2));
  console.log("ORDINARY_STARTUP_QA_PASS");
  console.log(
    JSON.stringify(
      {
        highT0: {
          msToReady: summary.scenarios.normalHigh.msToReady,
          backend: summary.scenarios.normalHigh.t0.hud?.performance?.backend,
          drawCalls: summary.scenarios.normalHigh.t0.hud?.performance?.drawCalls,
          triangles: summary.scenarios.normalHigh.t0.hud?.performance?.triangles,
          loadedNearby60m: summary.scenarios.normalHigh.t0.pipeline?.loadedNearby60m,
          inCameraFrustum: summary.scenarios.normalHigh.t0.pipeline?.inCameraFrustum,
          distinctActivities: summary.scenarios.normalHigh.t0.pipeline?.distinctNearbyActivities,
        },
        highT5: {
          drawCalls: summary.scenarios.normalHigh.t5.hud?.performance?.drawCalls,
          fps: summary.scenarios.normalHigh.t5.hud?.performance?.fps,
          p95: summary.scenarios.normalHigh.t5.hud?.performance?.frameMsP95,
          loadedNearby60m: summary.scenarios.normalHigh.t5.pipeline?.loadedNearby60m,
          inCameraFrustum: summary.scenarios.normalHigh.t5.pipeline?.inCameraFrustum,
        },
        dialogueOpened: summary.scenarios.normalHigh.dialogueOpened,
        bikeMounted: summary.scenarios.normalHigh.bikeMounted,
        continueLoadedNearby: summary.scenarios.normalContinue.pipeline?.loadedNearby60m,
        mediumLoadedNearby: summary.scenarios.normalMedium.pipeline?.loadedNearby60m,
        mediumInFrustum: summary.scenarios.normalMedium.pipeline?.inCameraFrustum,
        low720pLoadedNearby: summary.scenarios.normalLow720p.pipeline?.loadedNearby60m,
        low720pInFrustum: summary.scenarios.normalLow720p.pipeline?.inCameraFrustum,
        htmlFallbackBlockedEmptyWorld: summary.scenarios.htmlFallbackAndRetry.hudBlockedOnFailure,
        retryRecoveredNearby: summary.scenarios.htmlFallbackAndRetry.afterRetry.pipeline?.loadedNearby60m,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
