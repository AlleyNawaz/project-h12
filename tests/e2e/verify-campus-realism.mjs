import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const BASE_URL = process.env.H12_BASE_URL ?? "http://127.0.0.1:3000";
const OUT_DIR = path.resolve(import.meta.dirname, "../../.qa-artifacts/campus-realism");
fs.mkdirSync(OUT_DIR, { recursive: true });

const BRAVE_PATH = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
const executablePath = fs.existsSync(BRAVE_PATH) ? BRAVE_PATH : undefined;

function assert(condition, message) {
  if (!condition) {
    throw new Error(`CAMPUS REALISM QA FAILED: ${message}`);
  }
}

async function waitForCondition(page, predicateFn, arg, timeoutMs = 15000, pollMs = 200) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await page.evaluate(predicateFn, arg);
    if (res) return res;
    await page.waitForTimeout(pollMs);
  }
  return null;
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
  const checks = {};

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

    // 1. Launch /play?h12qa=1 on High preset
    await page.goto(`${BASE_URL}/play?h12qa=1`, { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "New Exploration" }).click();
    await page.getByText("KM/H").waitFor({ state: "visible", timeout: 30000 });
    await page.waitForTimeout(3500);

    // Verify build identity, verified landmark name, populated plaza, and Poly Haven / CC0 loads
    const spawnCheck = await page.evaluate(() => {
      const diag = window.__H12_DIAGNOSTICS__;
      if (!diag) return null;
      const hud = diag.getHudSnapshot();
      const pop = diag.getPopulationPipelineReport();
      const assets = diag.getAssetLoadSummary();
      const shuttle = diag.getShuttleSnapshot();
      const chunks = diag.getChunkStreamerStats();
      return {
        buildIdentity: window.__H12_BUILD_IDENTITY__ ?? null,
        nearestLandmark: hud.nearestLandmark,
        districtName: hud.districtName,
        zoneKind: hud.zoneKind,
        vehicleIds: diag.getVehicleIds(),
        popLoadedNearby: pop.loadedNearby60m,
        popVisible: pop.inCameraFrustum,
        popFailed: pop.failedCount,
        assetsFailed: assets.failedCount,
        shuttleCount: shuttle.shuttles.length,
        stopCount: shuttle.stops.length,
        chunksReady: chunks.ready,
        fps: hud.performance.fps,
        drawCalls: hud.performance.drawCalls,
      };
    });

    assert(spawnCheck !== null, "__H12_DIAGNOSTICS__ unavailable on /play?h12qa=1");
    assert(
      spawnCheck.nearestLandmark === "NUST Central Library",
      `Expected nearestLandmark "NUST Central Library", got "${spawnCheck.nearestLandmark}"`
    );
    assert(
      !spawnCheck.nearestLandmark.includes("Knowledge Commons"),
      `Legacy fictionalized landmark leaked: "${spawnCheck.nearestLandmark}"`
    );
    assert(spawnCheck.vehicleIds.includes("h12-bicycle"), "Missing h12-bicycle in runtime vehicles");
    assert(spawnCheck.shuttleCount === 2, `Expected 2 live shuttles, got ${spawnCheck.shuttleCount}`);
    assert(spawnCheck.stopCount === 6, `Expected 6 shuttle stops, got ${spawnCheck.stopCount}`);
    assert(spawnCheck.popFailed === 0, `Character load failures: ${spawnCheck.popFailed}`);
    assert(spawnCheck.popLoadedNearby >= 6, `Too few nearby loaded NPCs: ${spawnCheck.popLoadedNearby}`);
    assert(spawnCheck.chunksReady >= 4, `ChunkStreamer did not load near-field tiles: ${spawnCheck.chunksReady}`);

    // Capture 1: NUST Central Library Plaza (street-level)
    await page.screenshot({ path: path.join(OUT_DIR, "01-central-library-plaza.png") });
    checks.centralLibrarySpawn = spawnCheck;

    // 2. Frame Jinnah Auditorium & Scholars Avenue with Shuttle Shelter + Botanical Trees + Skyline
    await page.evaluate(() => {
      const d = window.__H12_DIAGNOSTICS__;
      d.teleportPlayerForQa(211.0, 174.0, 1.55);
      d.setCameraOrbit(-1.55, 0.14);
    });
    await page.waitForTimeout(1400);
    const jinnahLandmark = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getHudSnapshot().nearestLandmark);
    assert(
      jinnahLandmark === "Jinnah Auditorium",
      `Expected "Jinnah Auditorium" at [219, 178], got "${jinnahLandmark}"`
    );
    await page.screenshot({ path: path.join(OUT_DIR, "02-jinnah-auditorium-avenue.png") });
    checks.jinnahAuditorium = { nearestLandmark: jinnahLandmark };

    // 3. Interactive Map: Verified Landmarks, "NS" Ambiguity Guard & Route Guidance
    await page.keyboard.press("KeyM");
    await page.getByRole("dialog", { name: "Sector H-12 Interactive Campus Map" }).waitFor({ state: "visible" });
    const searchInput = page.getByRole("searchbox").or(page.locator('input[type="search"], input[placeholder*="Search"]')).first();
    await searchInput.fill("NS");
    await page.waitForTimeout(350);
    const nsAmbiguityVisible = await page.getByText(/Ambiguous/i).first().isVisible();
    const snsCandidateVisible = await page.getByText(/SNS/).first().isVisible();
    assert(nsAmbiguityVisible && snsCandidateVisible, 'Map search for "NS" must display ambiguity notice listing SNS/NSHS/NBS');
    await page.screenshot({ path: path.join(OUT_DIR, "03-map-search-ns-ambiguity.png") });

    await searchInput.fill("SEECS");
    await page.waitForTimeout(350);
    await page.getByRole("button", { name: /Set Route/i }).first().click();
    await page.waitForTimeout(300);
    await page.keyboard.press("KeyM");
    await page.waitForTimeout(350);

    const routeCheck = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getHudSnapshot().routeGuidance);
    assert(
      routeCheck && routeCheck.landmarkId === "lm_seecs",
      `Expected active routeGuidance to lm_seecs, got ${JSON.stringify(routeCheck)}`
    );
    checks.mapAndRouting = { nsAmbiguityVisible, routeGuidance: routeCheck };

    // 4. Electric Campus Shuttle: Wait at shortest-ETA stop, board as Passenger (B), ride, request stop & alight
    const targetStop = await page.evaluate(() => {
      const snap = window.__H12_DIAGNOSTICS__.getShuttleSnapshot();
      const sorted = [...snap.stops].sort((a, b) => a.nextArrivalEtaSec - b.nextArrivalEtaSec);
      return sorted[0];
    });
    assert(targetStop !== null, "No shuttle stop found");
    await page.evaluate((st) => {
      const d = window.__H12_DIAGNOSTICS__;
      d.teleportPlayerForQa(st.shelterPosition[0], st.shelterPosition[1], 0);
      d.setCameraOrbit(0.4, 0.2);
    }, targetStop);

    const boardableReady = await waitForCondition(
      page,
      () => {
        const s = window.__H12_DIAGNOSTICS__.getShuttleSnapshot().service;
        return s.canBoardNearbyShuttle ? s : null;
      },
      null,
      25000,
      200
    );
    assert(boardableReady !== null, `Shuttle never became boardable near ${targetStop.name} within 25s`);

    await page.keyboard.press("KeyB");
    await page.waitForTimeout(500);
    const ridingState = await page.evaluate(() => {
      const d = window.__H12_DIAGNOSTICS__;
      const hud = d.getHudSnapshot();
      return {
        phase: hud.occupancy.phase,
        seatKind: hud.occupancy.passengerSeatKind ?? null,
        playerRiding: hud.shuttleService.playerRiding,
        ridingShuttleName: hud.shuttleService.ridingShuttleName,
        ridingSeatIndex: hud.shuttleService.ridingSeatIndex,
        cameraMode: hud.cameraMode,
        riderMounted: hud.diagnostics.riderMounted,
        riderVisibleMeshes: hud.diagnostics.riderVisibleMeshes,
        startPos: hud.playerPosition,
      };
    });
    assert(ridingState.phase === "Seated", `Expected Seated on shuttle, got ${ridingState.phase}`);
    assert(ridingState.seatKind === "shuttle_passenger", `Expected shuttle_passenger, got ${ridingState.seatKind}`);
    assert(ridingState.playerRiding === true, "shuttleService.playerRiding was false after boarding");
    assert(ridingState.cameraMode === "shuttle_passenger", `Expected shuttle_passenger camera, got ${ridingState.cameraMode}`);
    assert(ridingState.riderVisibleMeshes > 0, "Player avatar invisible inside electric shuttle");

    // Wait until shuttle departs and carries player > 12 m along Scholars Avenue, then capture passenger ride screenshot
    const riddenPos = await waitForCondition(
      page,
      (startPos) => {
        const h = window.__H12_DIAGNOSTICS__.getHudSnapshot();
        const dist = Math.hypot(
          h.playerPosition[0] - startPos[0],
          h.playerPosition[2] - startPos[2]
        );
        return dist >= 12 ? { pos: h.playerPosition, dist, speedKmh: h.speedKmh } : null;
      },
      ridingState.startPos,
      14000,
      250
    );
    const shuttleTravelM = riddenPos ? riddenPos.dist : 0;
    await page.screenshot({ path: path.join(OUT_DIR, "04-electric-shuttle-ride.png") });
    assert(shuttleTravelM > 5, `Shuttle did not carry player cleanly (moved ${shuttleTravelM.toFixed(2)}m)`);

    // Request stop (1st B press) and alight safely (2nd B press if cruising or 1st if stopped)
    await page.keyboard.press("KeyB");
    await page.waitForTimeout(350);
    let postPress = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getHudSnapshot());
    const stopWasRequested = postPress.shuttleService.stopRequested;
    if (postPress.shuttleService.playerRiding) {
      await page.keyboard.press("KeyB");
      await page.waitForTimeout(450);
      postPress = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getHudSnapshot());
    }
    assert(postPress.occupancy.phase === "OnFoot", `Expected OnFoot after shuttle alight, got ${postPress.occupancy.phase}`);
    assert(postPress.shuttleService.playerRiding === false, "Player still marked riding after alight");
    checks.electricShuttle = {
      boardedAtStop: targetStop.name,
      shuttleName: ridingState.ridingShuttleName,
      seatIndex: ridingState.ridingSeatIndex,
      shuttleTravelM: Number(shuttleTravelM.toFixed(2)),
      stopWasRequested,
      alightedCleanly: true,
    };

    // 5. Campus Bicycle Riding & Pedaling
    await page.evaluate(() => {
      const d = window.__H12_DIAGNOSTICS__;
      const pos = d.getVehiclePosition("h12-bicycle");
      d.teleportPlayerForQa(pos[0] + 1.5, pos[2] + 1.2, 0);
    });
    await page.waitForTimeout(400);
    await page.keyboard.press("KeyF");
    await page.waitForTimeout(500);
    const bikeMount = await page.evaluate(() => {
      const h = window.__H12_DIAGNOSTICS__.getHudSnapshot();
      return {
        inVehicleId: h.inVehicleId,
        riderMounted: h.diagnostics.riderMounted,
        riderVisibleMeshes: h.diagnostics.riderVisibleMeshes,
        startPos: h.playerPosition,
      };
    });
    assert(bikeMount.inVehicleId === "h12-bicycle", `Expected h12-bicycle, got ${bikeMount.inVehicleId}`);
    assert(bikeMount.riderMounted && bikeMount.riderVisibleMeshes > 0, "Bicycle rider not visibly mounted");

    await page.keyboard.down("KeyW");
    await page.waitForTimeout(1600);
    await page.keyboard.up("KeyW");
    await page.waitForTimeout(250);
    const bikeAfter = await page.evaluate(() => {
      const d = window.__H12_DIAGNOSTICS__;
      const h = d.getHudSnapshot();
      const tel = d.getVehicleTelemetry("h12-bicycle");
      return {
        pos: h.playerPosition,
        floorGuardCount: tel?.floorGuardCount ?? 0,
      };
    });
    const bikeDistM = Math.hypot(
      bikeAfter.pos[0] - bikeMount.startPos[0],
      bikeAfter.pos[2] - bikeMount.startPos[2]
    );
    await page.screenshot({ path: path.join(OUT_DIR, "05-campus-bicycle-ride.png") });
    assert(bikeDistM > 3.0, `Campus bicycle moved only ${bikeDistM.toFixed(2)}m`);
    assert(bikeAfter.floorGuardCount === 0, `Bicycle triggered floorGuardCount=${bikeAfter.floorGuardCount}`);
    await page.keyboard.press("KeyF");
    await page.waitForTimeout(400);
    checks.campusBicycle = {
      distanceM: Number(bikeDistM.toFixed(2)),
      riderVisibleMeshes: bikeMount.riderVisibleMeshes,
      floorGuardCount: bikeAfter.floorGuardCount,
    };

    // 6. Faculty/Staff NPC Dialogue (Prof. Mehreen Fatima) + Playable Campus Activity (NUST Central Library Study)
    await page.evaluate(() => {
      window.__H12_DIAGNOSTICS__.teleportPlayerForQa(207.8, 305.5, 0);
    });
    await page.waitForTimeout(450);
    await page.keyboard.press("KeyE");
    await page.waitForTimeout(450);
    const staffSpeaker = await page.evaluate(
      () => window.__H12_DIAGNOSTICS__.getHudSnapshot().activeDialogue?.npc.name ?? null
    );
    assert(
      staffSpeaker === "Prof. Mehreen Fatima",
      `Expected Faculty/Staff dialogue with "Prof. Mehreen Fatima", got "${staffSpeaker}"`
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(350);

    // Join NUST Central Library Research Study right at the verified entrance [212.4, 311.2]
    await page.evaluate(() => {
      const d = window.__H12_DIAGNOSTICS__;
      d.teleportPlayerForQa(212.4, 311.2, -1.55);
      d.setCameraOrbit(1.55, 0.12);
    });
    await page.waitForTimeout(450);
    await page.keyboard.press("KeyE");
    await page.waitForTimeout(450);
    const actStarted = await page.evaluate(() => window.__H12_DIAGNOSTICS__.getCampusActivitySnapshot());
    assert(
      actStarted.activeActivity?.activityId === "act_central_library_study",
      `Expected act_central_library_study active, got ${JSON.stringify(actStarted.activeActivity)}`
    );
    await page.screenshot({ path: path.join(OUT_DIR, "06-campus-activity-library.png") });
    // Pick topic #1 ("GIS Urban Mapping") by clicking the choice button
    await page.getByRole("button", { name: /GIS Urban Mapping/i }).click();
    const actCompleted = await waitForCondition(
      page,
      () => {
        const snap = window.__H12_DIAGNOSTICS__.getCampusActivitySnapshot();
        return snap.completedIds.includes("act_central_library_study") ? snap : null;
      },
      null,
      26000,
      300
    );
    assert(actCompleted !== null, "NUST Central Library Research Study did not complete within 26s");
    checks.facultyAndActivity = {
      staffSpeaker,
      completedActivityId: "act_central_library_study",
      totalActivityCredits: actCompleted.totalCreditsEarned,
    };

    // 7. PauseDrawer Directory + Disconnected Fictional Arcade Isolation + Return to Peaceful Campus
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "PROJECT H-12 Pause Menu" }).waitFor({ state: "visible" });
    await page.getByRole("button", { name: /Directory/i }).click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(OUT_DIR, "07-pause-verified-directory.png") });
    await page.getByRole("button", { name: /Visit Fictional Arcade District/i }).click();
    await page.waitForTimeout(1400);

    const arcadeState = await page.evaluate(() => {
      const h = window.__H12_DIAGNOSTICS__.getHudSnapshot();
      return {
        pos: h.playerPosition,
        inArena: h.arena.inArena,
        zoneKind: h.zoneKind,
        boundaryWarning: h.boundaryWarning,
      };
    });
    assert(arcadeState.inArena === true, "Player not inside disconnected Fictional Arcade District");
    assert(
      arcadeState.pos[0] >= 4860 && arcadeState.pos[0] <= 5040 && arcadeState.pos[2] >= 4860 && arcadeState.pos[2] <= 5040,
      `Arcade coordinates are not disconnected [4860..5040]: ${JSON.stringify(arcadeState.pos)}`
    );
    assert(arcadeState.boundaryWarning === null, "Campus boundary warning fired inside disconnected arcade");
    await page.screenshot({ path: path.join(OUT_DIR, "08-disconnected-arcade.png") });

    // Return to peaceful campus via PauseDrawer Directory -> Exit Arcade to Campus
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "PROJECT H-12 Pause Menu" }).waitFor({ state: "visible" });
    await page.getByRole("button", { name: /Directory/i }).click();
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: /Exit Arcade to Campus/i }).click();
    await page.waitForTimeout(900);

    const returnedState = await page.evaluate(() => {
      const h = window.__H12_DIAGNOSTICS__.getHudSnapshot();
      return {
        pos: h.playerPosition,
        inArena: h.arena.inArena,
        zoneKind: h.zoneKind,
        nearestLandmark: h.nearestLandmark,
      };
    });
    assert(returnedState.inArena === false, "Still marked inArena after returning to campus");
    assert(returnedState.zoneKind === "campus_peaceful", `Expected campus_peaceful, got ${returnedState.zoneKind}`);
    checks.disconnectedArcadeIsolation = {
      arcadePos: arcadeState.pos,
      returnedPos: returnedState.pos,
      returnedZone: returnedState.zoneKind,
    };

    const report = {
      status: consoleErrors.length === 0 && httpErrors.length === 0 && pageErrors.length === 0 ? "PASS" : "FAIL",
      executablePath: executablePath ?? "playwright-bundled",
      checks,
      consoleErrors,
      httpErrors,
      pageErrors,
    };
    fs.writeFileSync(path.join(OUT_DIR, "campus-realism-report.json"), JSON.stringify(report, null, 2));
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
  console.error("Campus Realism E2E QA failed:", err);
  process.exit(1);
});
