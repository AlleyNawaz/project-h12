import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_REMAPPABLE_KEY_BINDINGS, sanitizeKeyBindings } from "@h12/content";
import {
  applyAnalogDeadzone,
  DEFAULT_ANALOG_DEADZONE,
  InputManager,
  type InputAction,
  type OneShotAction,
} from "../packages/engine/src/input/InputManager";

type Listener = (event: unknown) => void;

class MockEventTarget {
  private listeners = new Map<string, Listener[]>();

  public addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  public removeEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.indexOf(listener);
    if (idx !== -1) {
      list.splice(idx, 1);
    }
    if (list.length === 0) {
      this.listeners.delete(type);
    }
  }

  public dispatch(type: string, event: unknown = {}): void {
    const list = this.listeners.get(type);
    if (!list) return;
    for (const listener of [...list]) {
      listener(event);
    }
  }

  public listenerCount(type?: string): number {
    if (type !== undefined) {
      return this.listeners.get(type)?.length ?? 0;
    }
    let total = 0;
    for (const list of this.listeners.values()) {
      total += list.length;
    }
    return total;
  }
}

class MockElement {
  public readonly tagName: string;
  public parentElement: MockElement | null = null;
  public isContentEditable = false;
  public blurred = false;
  private readonly attrs: Record<string, string>;
  private readonly onBlurCallback?: () => void;

  constructor(
    tagName: string,
    opts?: {
      role?: string;
      parent?: MockElement | null;
      isContentEditable?: boolean;
      onBlur?: () => void;
    }
  ) {
    this.tagName = tagName.toUpperCase();
    this.attrs = opts?.role ? { role: opts.role } : {};
    this.parentElement = opts?.parent ?? null;
    this.isContentEditable = opts?.isContentEditable ?? false;
    this.onBlurCallback = opts?.onBlur;
  }

  public getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }

  public closest(selector: string): MockElement | null {
    if (selector !== '[role="dialog"]') return null;
    if (this.getAttribute("role") === "dialog") return this;
    let curr: MockElement | null = this.parentElement;
    while (curr) {
      if (curr.getAttribute("role") === "dialog") return curr;
      curr = curr.parentElement;
    }
    return null;
  }

  public blur(): void {
    this.blurred = true;
    this.onBlurCallback?.();
  }
}

class MockHTMLButtonElement extends MockElement {
  constructor(opts?: { parent?: MockElement | null; onBlur?: () => void }) {
    super("BUTTON", opts);
  }
}

class MockCanvas extends MockEventTarget {
  public pointerLockRequested = 0;

  public requestPointerLock(): void {
    this.pointerLockRequested += 1;
  }
}

class MockDocument extends MockEventTarget {
  public hidden = false;
  public visibilityState: "visible" | "hidden" = "visible";
  public activeElement: MockElement | null = null;
  public pointerLockElement: MockCanvas | null = null;
  public exitPointerLockCalls = 0;

  public exitPointerLock(): void {
    this.exitPointerLockCalls += 1;
    this.pointerLockElement = null;
  }
}

interface MockKeyboardEvent {
  code: string;
  repeat: boolean;
  target: MockElement | null;
  defaultPrevented: boolean;
  preventDefault: () => void;
}

interface MockGamepad {
  axes: number[];
  buttons?: Array<{ value: number; pressed?: boolean }>;
}

function makeKeyEvent(
  code: string,
  opts?: { repeat?: boolean; target?: MockElement | null }
): MockKeyboardEvent {
  const ev: MockKeyboardEvent = {
    code,
    repeat: opts?.repeat ?? false,
    target: opts?.target ?? null,
    defaultPrevented: false,
    preventDefault() {
      ev.defaultPrevented = true;
    },
  };
  return ev;
}

describe("InputManager focus recovery, edge-triggered actions, and listener lifecycle", () => {
  let mockWindow: MockEventTarget;
  let mockDocument: MockDocument;
  let mockCanvas: MockCanvas;
  let activeGamepads: Array<MockGamepad | null>;

  beforeEach(() => {
    mockWindow = new MockEventTarget();
    mockDocument = new MockDocument();
    mockCanvas = new MockCanvas();
    activeGamepads = [];

    vi.stubGlobal("window", mockWindow);
    vi.stubGlobal("document", mockDocument);
    vi.stubGlobal("HTMLButtonElement", MockHTMLButtonElement);
    vi.stubGlobal("navigator", {
      getGamepads: () => activeGamepads,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("clears held keys, sprint, jump, and look deltas on window blur and requires fresh input (ST-08, A18)", () => {
    const input = new InputManager();
    input.attach(mockCanvas as unknown as HTMLCanvasElement);

    // Hold KeyW + ShiftLeft + Space and accumulate drag look delta
    mockWindow.dispatch("keydown", makeKeyEvent("KeyW"));
    mockWindow.dispatch("keydown", makeKeyEvent("ShiftLeft"));
    mockWindow.dispatch("keydown", makeKeyEvent("Space"));
    mockCanvas.dispatch("mousedown", { button: 0 });
    mockWindow.dispatch("mousemove", { movementX: 25, movementY: -10 });

    const beforeBlur = input.sampleAndConsumeLook();
    expect(beforeBlur.moveForward).toBe(1);
    expect(beforeBlur.sprint).toBe(true);
    expect(beforeBlur.jump).toBe(true);
    expect(beforeBlur.handbrake).toBe(true);
    expect(beforeBlur.lookDeltaX).toBeGreaterThan(0);

    // Accumulate fresh look delta right before focus loss
    mockWindow.dispatch("mousemove", { movementX: 40, movementY: 20 });

    // Blur window -> all inputs cleared and awaitingFreshInput latched
    mockWindow.dispatch("blur");
    expect(input.isAwaitingFreshInput()).toBe(true);

    const afterBlur = input.sampleAndConsumeLook();
    expect(afterBlur.moveForward).toBe(0);
    expect(afterBlur.moveRight).toBe(0);
    expect(afterBlur.sprint).toBe(false);
    expect(afterBlur.jump).toBe(false);
    expect(afterBlur.crouch).toBe(false);
    expect(afterBlur.handbrake).toBe(false);
    expect(afterBlur.lookDeltaX).toBe(0);
    expect(afterBlur.lookDeltaY).toBe(0);

    // A stale OS repeat event after blur must NOT re-latch movement
    mockWindow.dispatch("keydown", makeKeyEvent("KeyW", { repeat: true }));
    const afterStaleRepeat = input.sampleAndConsumeLook();
    expect(afterStaleRepeat.moveForward).toBe(0);
    expect(input.isAwaitingFreshInput()).toBe(true);

    // A fresh non-repeat keydown clears awaitingFreshInput and resumes movement
    mockWindow.dispatch("keydown", makeKeyEvent("KeyW", { repeat: false }));
    expect(input.isAwaitingFreshInput()).toBe(false);
    const afterFreshKey = input.sampleAndConsumeLook();
    expect(afterFreshKey.moveForward).toBe(1);

    input.dispose();
  });

  it("clears held inputs when document becomes hidden via visibilitychange or on pagehide (ST-08, A18)", () => {
    const input = new InputManager();
    input.attach(mockCanvas as unknown as HTMLCanvasElement);

    mockWindow.dispatch("keydown", makeKeyEvent("KeyW"));
    mockWindow.dispatch("keydown", makeKeyEvent("ShiftLeft"));

    // visibilitychange with hidden=false must NOT clear held keys
    mockDocument.hidden = false;
    mockDocument.visibilityState = "visible";
    mockDocument.dispatch("visibilitychange");
    const whileVisible = input.sampleAndConsumeLook();
    expect(whileVisible.moveForward).toBe(1);
    expect(whileVisible.sprint).toBe(true);

    // visibilitychange with hidden=true MUST clear everything
    mockDocument.hidden = true;
    mockDocument.visibilityState = "hidden";
    mockDocument.dispatch("visibilitychange");

    const whileHidden = input.sampleAndConsumeLook();
    expect(whileHidden.moveForward).toBe(0);
    expect(whileHidden.moveRight).toBe(0);
    expect(whileHidden.sprint).toBe(false);
    expect(whileHidden.jump).toBe(false);
    expect(whileHidden.crouch).toBe(false);
    expect(whileHidden.handbrake).toBe(false);

    // Fresh input resumes, then pagehide clears again
    mockDocument.hidden = false;
    mockDocument.visibilityState = "visible";
    mockWindow.dispatch("keydown", makeKeyEvent("KeyD"));
    expect(input.sampleAndConsumeLook().moveRight).toBe(1);

    mockWindow.dispatch("pagehide");
    const afterPageHide = input.sampleAndConsumeLook();
    expect(afterPageHide.moveRight).toBe(0);
    expect(input.isAwaitingFreshInput()).toBe(true);

    input.dispose();
  });

  it("gates non-zero gamepad axes after focus loss or disconnect until neutral->active transition (ST-08)", () => {
    const input = new InputManager();
    input.attach(mockCanvas as unknown as HTMLCanvasElement);

    // Active gamepad pushing forward before blur
    activeGamepads = [{ axes: [0, -0.9, 0.5, 0] }];
    const activeBeforeBlur = input.sampleAndConsumeLook();
    expect(activeBeforeBlur.moveForward).toBeCloseTo(applyAnalogDeadzone(0.9), 5);
    expect(activeBeforeBlur.lookDeltaX).toBeGreaterThan(0);

    // Focus loss while gamepad stick stays stuck non-zero
    mockWindow.dispatch("blur");
    const stuckFrame1 = input.sampleAndConsumeLook();
    expect(stuckFrame1.moveForward).toBe(0);
    expect(stuckFrame1.moveRight).toBe(0);
    expect(stuckFrame1.lookDeltaX).toBe(0);
    expect(stuckFrame1.lookDeltaY).toBe(0);

    // Still stuck on subsequent poll -> still zero
    const stuckFrame2 = input.sampleAndConsumeLook();
    expect(stuckFrame2.moveForward).toBe(0);

    // Stick returns to neutral within deadzone
    activeGamepads = [{ axes: [0.02, -0.03, 0, 0] }];
    const neutralFrame = input.sampleAndConsumeLook();
    expect(neutralFrame.moveForward).toBe(0);

    // Stick transitions neutral -> active -> movement resumes cleanly
    activeGamepads = [{ axes: [0, -0.75, 0, 0] }];
    const resumedFrame = input.sampleAndConsumeLook();
    expect(resumedFrame.moveForward).toBeCloseTo(applyAnalogDeadzone(0.75), 5);
    expect(input.isAwaitingFreshInput()).toBe(false);

    // Device disconnect also zeroes active keys and re-arms neutral->active gate
    mockWindow.dispatch("keydown", makeKeyEvent("KeyW"));
    mockWindow.dispatch("gamepaddisconnected");
    const afterDisconnect = input.sampleAndConsumeLook();
    expect(afterDisconnect.moveForward).toBe(0);
    expect(input.isAwaitingFreshInput()).toBe(true);

    input.dispose();
  });

  it("triggers onFocusLoss callbacks cleanly on blur, hidden visibilitychange, and pagehide and supports unsubscribe", () => {
    const input = new InputManager();
    input.attach(mockCanvas as unknown as HTMLCanvasElement);

    let countA = 0;
    let countB = 0;
    const unsubA = input.onFocusLoss(() => {
      countA += 1;
    });
    const unsubB = input.onFocusLoss(() => {
      countB += 1;
    });

    mockWindow.dispatch("blur");
    expect(countA).toBe(1);
    expect(countB).toBe(1);

    mockDocument.hidden = false;
    mockDocument.visibilityState = "visible";
    mockDocument.dispatch("visibilitychange");
    expect(countA).toBe(1);
    expect(countB).toBe(1);

    mockDocument.hidden = true;
    mockDocument.visibilityState = "hidden";
    mockDocument.dispatch("visibilitychange");
    expect(countA).toBe(2);
    expect(countB).toBe(2);

    unsubA();
    mockWindow.dispatch("pagehide");
    expect(countA).toBe(2);
    expect(countB).toBe(3);

    unsubB();
    mockWindow.dispatch("blur");
    expect(countB).toBe(3);

    input.dispose();
  });

  it("emits vehicle and other one-shot actions strictly once when key is held with e.repeat=true (ST-02, A07)", () => {
    const input = new InputManager();
    input.attach(mockCanvas as unknown as HTMLCanvasElement);

    let vehicleCount = 0;
    input.onAction("vehicle", () => {
      vehicleCount += 1;
    });

    // Initial edge + 20 repeat events while KeyF is held
    mockWindow.dispatch("keydown", makeKeyEvent("KeyF", { repeat: false }));
    for (let i = 0; i < 20; i += 1) {
      mockWindow.dispatch("keydown", makeKeyEvent("KeyF", { repeat: true }));
    }
    expect(vehicleCount).toBe(1);

    // Even if clearKeys() runs while KeyF is still held, repeated events must never re-fire
    input.clearKeys();
    for (let i = 0; i < 5; i += 1) {
      mockWindow.dispatch("keydown", makeKeyEvent("KeyF", { repeat: true }));
    }
    expect(vehicleCount).toBe(1);

    // Release and press fresh -> fires a second time
    mockWindow.dispatch("keyup", makeKeyEvent("KeyF"));
    mockWindow.dispatch("keydown", makeKeyEvent("KeyF", { repeat: false }));
    expect(vehicleCount).toBe(2);

    // Verify all other one-shot actions are strictly edge-triggered
    const actionKeys: Array<[OneShotAction, string]> = [
      ["interact", "KeyE"],
      ["camera", "KeyV"],
      ["map", "KeyM"],
      ["photo", "KeyP"],
      ["shuttle", "KeyB"],
      ["recover", "KeyR"],
      ["strike", "KeyJ"],
      ["dodge", "KeyK"],
      ["pause", "Escape"],
      ["telemetry", "F3"],
    ];

    for (const [action, code] of actionKeys) {
      let fired = 0;
      input.onAction(action, () => {
        fired += 1;
      });
      mockWindow.dispatch("keydown", makeKeyEvent(code, { repeat: false }));
      mockWindow.dispatch("keydown", makeKeyEvent(code, { repeat: true }));
      mockWindow.dispatch("keydown", makeKeyEvent(code, { repeat: true }));
      expect(fired).toBe(1);
    }

    input.dispose();
  });

  it("prevents Space/driving keys from hijacking HUD toolbar buttons while preserving role=dialog activation (ST-02, UX-04)", () => {
    const input = new InputManager();
    input.attach(mockCanvas as unknown as HTMLCanvasElement);

    // 1. Focused HUD toolbar button OUTSIDE any role="dialog"
    const hudButton = new MockHTMLButtonElement({
      onBlur: () => {
        if (mockDocument.activeElement === hudButton) {
          mockDocument.activeElement = null;
        }
      },
    });
    mockDocument.activeElement = hudButton;

    const spaceOnHud = makeKeyEvent("Space", { target: hudButton });
    mockWindow.dispatch("keydown", spaceOnHud);
    expect(spaceOnHud.defaultPrevented).toBe(true);
    expect(hudButton.blurred).toBe(true);
    expect(mockDocument.activeElement).toBeNull();
    const hudSpaceState = input.sampleAndConsumeLook();
    expect(hudSpaceState.handbrake).toBe(true);
    expect(hudSpaceState.jump).toBe(true);
    mockWindow.dispatch("keyup", makeKeyEvent("Space"));

    // Pressing movement key (KeyW) on a focused HUD toolbar button also blurs it
    const hudToolbarBtn2 = new MockHTMLButtonElement({
      onBlur: () => {
        if (mockDocument.activeElement === hudToolbarBtn2) {
          mockDocument.activeElement = null;
        }
      },
    });
    mockDocument.activeElement = hudToolbarBtn2;
    mockWindow.dispatch("keydown", makeKeyEvent("KeyW", { target: hudToolbarBtn2 }));
    expect(hudToolbarBtn2.blurred).toBe(true);
    expect(input.sampleAndConsumeLook().moveForward).toBe(1);
    mockWindow.dispatch("keyup", makeKeyEvent("KeyW"));

    // 2. Focused button INSIDE a modal role="dialog" -> Space and Enter pass through natively
    const dialogRoot = new MockElement("DIV", { role: "dialog" });
    const dialogButton = new MockHTMLButtonElement({ parent: dialogRoot });
    mockDocument.activeElement = dialogButton;

    const spaceInDialog = makeKeyEvent("Space", { target: dialogButton });
    mockWindow.dispatch("keydown", spaceInDialog);
    expect(spaceInDialog.defaultPrevented).toBe(false);
    expect(dialogButton.blurred).toBe(false);
    expect(input.sampleAndConsumeLook().jump).toBe(false);
    expect(input.sampleAndConsumeLook().handbrake).toBe(false);

    const enterInDialog = makeKeyEvent("Enter", { target: dialogButton });
    mockWindow.dispatch("keydown", enterInDialog);
    expect(enterInDialog.defaultPrevented).toBe(false);
    expect(dialogButton.blurred).toBe(false);

    // 3. Editable form input ignores gameplay keys and one-shot actions
    let vehicleFiredInInput = 0;
    input.onAction("vehicle", () => {
      vehicleFiredInInput += 1;
    });
    const textInput = new MockElement("INPUT");
    mockDocument.activeElement = textInput;
    mockWindow.dispatch("keydown", makeKeyEvent("KeyF", { target: textInput }));
    mockWindow.dispatch("keydown", makeKeyEvent("KeyW", { target: textInput }));
    expect(vehicleFiredInInput).toBe(0);
    expect(input.sampleAndConsumeLook().moveForward).toBe(0);

    input.dispose();
  });

  it("is idempotent on repeated attach() calls and leaks zero listeners after detach() or dispose() (ST-15, A60)", () => {
    const input = new InputManager();
    expect(input.isAttached()).toBe(false);

    let vehicleHits = 0;
    let focusLossHits = 0;
    input.onAction("vehicle", () => {
      vehicleHits += 1;
    });
    input.onFocusLoss(() => {
      focusLossHits += 1;
    });

    // Attach twice in a row (same canvas and second canvas)
    input.attach(mockCanvas as unknown as HTMLCanvasElement);
    expect(input.isAttached()).toBe(true);
    const windowListenersOnce = mockWindow.listenerCount();
    const documentListenersOnce = mockDocument.listenerCount();
    const canvasListenersOnce = mockCanvas.listenerCount();

    input.attach(mockCanvas as unknown as HTMLCanvasElement);
    expect(input.isAttached()).toBe(true);
    expect(mockWindow.listenerCount()).toBe(windowListenersOnce);
    expect(mockDocument.listenerCount()).toBe(documentListenersOnce);
    expect(mockCanvas.listenerCount()).toBe(canvasListenersOnce);

    // Single KeyF press invokes handler exactly once (zero duplicate listeners)
    mockWindow.dispatch("keydown", makeKeyEvent("KeyF"));
    mockWindow.dispatch("keyup", makeKeyEvent("KeyF"));
    expect(vehicleHits).toBe(1);

    // Re-attaching onto a replacement canvas removes listener from the previous canvas
    const secondCanvas = new MockCanvas();
    input.attach(secondCanvas as unknown as HTMLCanvasElement);
    expect(mockCanvas.listenerCount()).toBe(0);
    expect(secondCanvas.listenerCount()).toBe(1);

    // Detach cleans up ALL listeners from window, document, and canvas
    input.detach();
    expect(input.isAttached()).toBe(false);
    expect(mockWindow.listenerCount()).toBe(0);
    expect(mockDocument.listenerCount()).toBe(0);
    expect(secondCanvas.listenerCount()).toBe(0);

    // Dispatching events after detach produces zero invocations
    mockWindow.dispatch("keydown", makeKeyEvent("KeyF"));
    mockWindow.dispatch("blur");
    expect(vehicleHits).toBe(1);
    expect(focusLossHits).toBe(0);

    // Default detach(false) keeps subscriptions active when re-attached
    input.attach(mockCanvas as unknown as HTMLCanvasElement);
    mockWindow.dispatch("keydown", makeKeyEvent("KeyF"));
    mockWindow.dispatch("keyup", makeKeyEvent("KeyF"));
    mockWindow.dispatch("blur");
    expect(vehicleHits).toBe(2);
    expect(focusLossHits).toBe(1);

    // dispose() / detach(true) removes DOM listeners AND clears subscription arrays
    input.dispose();
    expect(input.isAttached()).toBe(false);
    expect(mockWindow.listenerCount()).toBe(0);
    expect(mockDocument.listenerCount()).toBe(0);
    expect(mockCanvas.listenerCount()).toBe(0);

    input.attach(mockCanvas as unknown as HTMLCanvasElement);
    mockWindow.dispatch("keydown", makeKeyEvent("KeyF"));
    mockWindow.dispatch("blur");
    expect(vehicleHits).toBe(2);
    expect(focusLossHits).toBe(1);

    input.dispose();
  });

  it("increments inputRevision monotonically on key transitions, actions, clearKeys, and focus loss (ST-16)", () => {
    const input = new InputManager();
    input.attach(mockCanvas as unknown as HTMLCanvasElement);

    const r0 = input.getInputRevision();
    expect(input.sampleAndConsumeLook().inputRevision).toBe(r0);

    // Keydown transition
    mockWindow.dispatch("keydown", makeKeyEvent("KeyW"));
    const r1 = input.getInputRevision();
    expect(r1).toBeGreaterThan(r0);
    expect(input.sampleAndConsumeLook().inputRevision).toBe(r1);

    // Keyup transition
    mockWindow.dispatch("keyup", makeKeyEvent("KeyW"));
    const r2 = input.getInputRevision();
    expect(r2).toBeGreaterThan(r1);

    // Action dispatch (KeyF)
    mockWindow.dispatch("keydown", makeKeyEvent("KeyF"));
    const r3 = input.getInputRevision();
    expect(r3).toBeGreaterThan(r2);

    // clearKeys()
    input.clearKeys();
    const r4 = input.getInputRevision();
    expect(r4).toBeGreaterThan(r3);

    // Focus loss (blur)
    mockWindow.dispatch("blur");
    const r5 = input.getInputRevision();
    expect(r5).toBeGreaterThan(r4);

    // Visibility loss (hidden = true)
    mockDocument.hidden = true;
    mockDocument.visibilityState = "hidden";
    mockDocument.dispatch("visibilitychange");
    const r6 = input.getInputRevision();
    expect(r6).toBeGreaterThan(r5);

    // Sampled state exposes exact revision
    const sampled = input.sampleAndConsumeLook();
    expect(sampled.inputRevision).toBe(r6);

    input.dispose();
  });

  it("resumes pointer-locked mouse look immediately after blur and re-lock without requiring a keypress (ST-08)", () => {
    const input = new InputManager();
    input.attach(mockCanvas as unknown as HTMLCanvasElement);

    // Trigger focus loss while pointer-locked
    mockDocument.pointerLockElement = mockCanvas;
    mockDocument.dispatch("pointerlockchange");
    mockWindow.dispatch("blur");
    expect(input.isAwaitingFreshInput()).toBe(true);

    // Re-acquire pointer lock by clicking canvas without pressing any keyboard key
    mockDocument.pointerLockElement = mockCanvas;
    mockDocument.dispatch("pointerlockchange");
    expect(input.isAwaitingFreshInput()).toBe(false);

    mockWindow.dispatch("mousemove", { movementX: 25, movementY: -10 });
    const state = input.sampleAndConsumeLook();
    expect(state.lookDeltaX).toBeGreaterThan(0);
    expect(state.lookDeltaY).toBeLessThan(0);
    // Held keys remain cleanly cleared until fresh keydown
    expect(state.moveForward).toBe(0);

    input.dispose();
  });

  it("reports accurate lifecycle diagnostics and leaks zero DOM listeners or subscriptions across 5x route-reentry cycles (PLAY-08, T003, T040)", () => {
    const input = new InputManager();
    const initialDiag = input.getLifecycleDiagnostics();
    expect(initialDiag).toEqual({
      attached: false,
      activeListenerCount: 0,
      actionHandlerCount: 0,
      focusLossListenerCount: 0,
      pointerLockListenerCount: 0,
      keysDownCount: 0,
      awaitingFreshInput: false,
      inputRevision: 0,
    });

    const canvases: MockCanvas[] = [];

    for (let cycle = 1; cycle <= 5; cycle += 1) {
      const cycleCanvas = new MockCanvas();
      canvases.push(cycleCanvas);

      let vehicleHits = 0;
      let strikeHits = 0;
      let focusLossHits = 0;
      let pointerLockChanges = 0;

      input.onAction("vehicle", () => {
        vehicleHits += 1;
      });
      input.onAction("strike", () => {
        strikeHits += 1;
      });
      input.onFocusLoss(() => {
        focusLossHits += 1;
      });
      input.onPointerLock(() => {
        pointerLockChanges += 1;
      });

      input.attach(cycleCanvas as unknown as HTMLCanvasElement);
      // Idempotent duplicate attach inside the same route mount must not double-bind listeners
      input.attach(cycleCanvas as unknown as HTMLCanvasElement);

      const expectedDomCount =
        mockWindow.listenerCount() + mockDocument.listenerCount() + cycleCanvas.listenerCount();
      const attachedDiag = input.getLifecycleDiagnostics();
      expect(attachedDiag.attached).toBe(true);
      expect(attachedDiag.activeListenerCount).toBe(expectedDomCount);
      expect(attachedDiag.activeListenerCount).toBe(10);
      expect(attachedDiag.actionHandlerCount).toBe(2);
      expect(attachedDiag.focusLossListenerCount).toBe(1);
      expect(attachedDiag.pointerLockListenerCount).toBe(1);

      // Exercise input, actions, pointer lock, and focus loss during the cycle
      mockWindow.dispatch("keydown", makeKeyEvent("KeyW"));
      mockWindow.dispatch("keydown", makeKeyEvent("KeyF"));
      mockWindow.dispatch("keydown", makeKeyEvent("KeyJ"));
      expect(input.getLifecycleDiagnostics().keysDownCount).toBe(3);
      expect(vehicleHits).toBe(1);
      expect(strikeHits).toBe(1);

      mockDocument.pointerLockElement = cycleCanvas;
      mockDocument.dispatch("pointerlockchange");
      expect(pointerLockChanges).toBe(1);

      mockWindow.dispatch("blur");
      expect(focusLossHits).toBe(1);
      expect(input.getLifecycleDiagnostics().awaitingFreshInput).toBe(true);
      expect(input.getLifecycleDiagnostics().keysDownCount).toBe(0);

      // Temporary detach(false) removes DOM listeners while preserving subscriptions
      input.detach(false);
      const detachedDiag = input.getLifecycleDiagnostics();
      expect(detachedDiag.attached).toBe(false);
      expect(detachedDiag.activeListenerCount).toBe(0);
      expect(detachedDiag.actionHandlerCount).toBe(2);
      expect(detachedDiag.focusLossListenerCount).toBe(1);
      expect(detachedDiag.pointerLockListenerCount).toBe(1);
      expect(mockWindow.listenerCount()).toBe(0);
      expect(mockDocument.listenerCount()).toBe(0);
      expect(cycleCanvas.listenerCount()).toBe(0);

      // Re-attach then full route teardown via dispose()
      input.attach(cycleCanvas as unknown as HTMLCanvasElement);
      expect(input.getLifecycleDiagnostics().activeListenerCount).toBe(10);

      input.dispose();
      const disposedDiag = input.getLifecycleDiagnostics();
      expect(disposedDiag.attached).toBe(false);
      expect(disposedDiag.activeListenerCount).toBe(0);
      expect(disposedDiag.actionHandlerCount).toBe(0);
      expect(disposedDiag.focusLossListenerCount).toBe(0);
      expect(disposedDiag.pointerLockListenerCount).toBe(0);
      expect(disposedDiag.keysDownCount).toBe(0);
      expect(disposedDiag.awaitingFreshInput).toBe(false);
      expect(disposedDiag.inputRevision).toBeGreaterThan(0);

      expect(mockWindow.listenerCount()).toBe(0);
      expect(mockDocument.listenerCount()).toBe(0);
      for (const c of canvases) {
        expect(c.listenerCount()).toBe(0);
      }

      // Post-dispose events must never invoke stale handlers
      mockWindow.dispatch("keydown", makeKeyEvent("KeyF"));
      mockWindow.dispatch("keydown", makeKeyEvent("KeyJ"));
      mockWindow.dispatch("blur");
      expect(vehicleHits).toBe(1);
      expect(strikeHits).toBe(1);
      expect(focusLossHits).toBe(1);
    }
  });

  it("clearAllHeldState resets throttle, steer, sprint, strike, drag look, and gamepad axes on modal pause, blur, and recovery (PLAY-04, T039)", () => {
    const input = new InputManager();
    input.attach(mockCanvas as unknown as HTMLCanvasElement);

    let strikeHits = 0;
    input.onAction("strike", () => {
      strikeHits += 1;
    });

    // Hold throttle, right steer, sprint, handbrake, strike, drag look, and active gamepad simultaneously
    mockWindow.dispatch("keydown", makeKeyEvent("KeyW"));
    mockWindow.dispatch("keydown", makeKeyEvent("KeyD"));
    mockWindow.dispatch("keydown", makeKeyEvent("ShiftLeft"));
    mockWindow.dispatch("keydown", makeKeyEvent("Space"));
    mockWindow.dispatch("keydown", makeKeyEvent("KeyJ"));
    mockCanvas.dispatch("mousedown", { button: 0 });
    mockWindow.dispatch("mousemove", { movementX: 60, movementY: -30 });
    activeGamepads = [{ axes: [0.6, -0.8, 0.5, -0.4] }];

    expect(strikeHits).toBe(1);
    expect(input.getLifecycleDiagnostics().keysDownCount).toBe(5);

    const revBefore = input.getInputRevision();
    // Simulate modal pause / explicit recovery clearing all held state
    input.clearAllHeldState();

    const diagAfterClear = input.getLifecycleDiagnostics();
    expect(diagAfterClear.keysDownCount).toBe(0);
    expect(diagAfterClear.awaitingFreshInput).toBe(true);
    expect(diagAfterClear.inputRevision).toBeGreaterThan(revBefore);

    // Subsequent mousemove without fresh click/lock must not produce stuck camera spin
    mockWindow.dispatch("mousemove", { movementX: 45, movementY: 25 });
    // OS key repeats for held throttle / sprint / strike must be ignored
    mockWindow.dispatch("keydown", makeKeyEvent("KeyW", { repeat: true }));
    mockWindow.dispatch("keydown", makeKeyEvent("ShiftLeft", { repeat: true }));
    mockWindow.dispatch("keydown", makeKeyEvent("KeyJ", { repeat: true }));
    expect(strikeHits).toBe(1);

    const sampledAfterClear = input.sampleAndConsumeLook();
    expect(sampledAfterClear.moveForward).toBe(0);
    expect(sampledAfterClear.moveRight).toBe(0);
    expect(sampledAfterClear.sprint).toBe(false);
    expect(sampledAfterClear.jump).toBe(false);
    expect(sampledAfterClear.crouch).toBe(false);
    expect(sampledAfterClear.handbrake).toBe(false);
    expect(sampledAfterClear.lookDeltaX).toBe(0);
    expect(sampledAfterClear.lookDeltaY).toBe(0);

    // Gamepad stick returning to neutral unlatches neutral gate, then active deflection resumes cleanly
    activeGamepads = [{ axes: [0, 0, 0, 0] }];
    expect(input.sampleAndConsumeLook().moveForward).toBe(0);
    activeGamepads = [{ axes: [0, -0.65, 0, 0] }];
    const resumedGamepad = input.sampleAndConsumeLook();
    expect(resumedGamepad.moveForward).toBeCloseTo(applyAnalogDeadzone(0.65), 5);
    expect(input.isAwaitingFreshInput()).toBe(false);

    // Fresh non-repeat keydown works cleanly after clearAllHeldState + blur
    activeGamepads = [];
    mockWindow.dispatch("blur");
    expect(input.sampleAndConsumeLook().moveForward).toBe(0);
    mockWindow.dispatch("keydown", makeKeyEvent("KeyW", { repeat: false }));
    expect(input.sampleAndConsumeLook().moveForward).toBe(1);

    input.dispose();
  });

  it("M04-T03: remapping moveForward to KeyI and interact to KeyQ immediately redirects input and ignores old KeyW/KeyE while preserving Arrow fallback", () => {
    const input = new InputManager();
    input.attach(mockCanvas as unknown as HTMLCanvasElement);

    let interactCount = 0;
    let shuttleCount = 0;
    let vehicleCount = 0;
    const shuttleAction: InputAction = "shuttle";
    input.onAction("interact", () => {
      interactCount += 1;
    });
    input.onAction(shuttleAction, () => {
      shuttleCount += 1;
    });
    input.onAction("vehicle", () => {
      vehicleCount += 1;
    });

    // Default shuttle key (KeyB) emits "shuttle"
    mockWindow.dispatch("keydown", makeKeyEvent("KeyB"));
    mockWindow.dispatch("keyup", makeKeyEvent("KeyB"));
    expect(shuttleCount).toBe(1);

    // Remap moveForward -> KeyI, interact -> KeyQ, shuttleToggle -> KeyU, vehicleToggle -> KeyG
    const revBefore = input.getInputRevision();
    input.setKeyBindings({
      moveForward: "KeyI",
      interact: "KeyQ",
      shuttleToggle: "KeyU",
      vehicleToggle: "KeyG",
    });
    expect(input.getInputRevision()).toBeGreaterThan(revBefore);

    const snapshot = input.getKeyBindings();
    expect(snapshot.moveForward).toBe("KeyI");
    expect(snapshot.forward).toBe("KeyI");
    expect(snapshot.interact).toBe("KeyQ");
    expect(snapshot.shuttleToggle).toBe("KeyU");
    expect(snapshot.vehicleToggle).toBe("KeyG");
    expect(snapshot.vehicle).toBe("KeyG");

    // Mutating returned snapshot must NOT mutate internal bindings
    snapshot.moveForward = "KeyZ";
    expect(input.getKeyBindings().moveForward).toBe("KeyI");

    // Old KeyW and KeyE must no longer drive forward movement or emit interact
    mockWindow.dispatch("keydown", makeKeyEvent("KeyW"));
    mockWindow.dispatch("keydown", makeKeyEvent("KeyE"));
    mockWindow.dispatch("keydown", makeKeyEvent("KeyB"));
    mockWindow.dispatch("keydown", makeKeyEvent("KeyF"));
    expect(input.sampleAndConsumeLook().moveForward).toBe(0);
    expect(interactCount).toBe(0);
    expect(shuttleCount).toBe(1);
    expect(vehicleCount).toBe(0);
    mockWindow.dispatch("keyup", makeKeyEvent("KeyW"));
    mockWindow.dispatch("keyup", makeKeyEvent("KeyE"));
    mockWindow.dispatch("keyup", makeKeyEvent("KeyB"));
    mockWindow.dispatch("keyup", makeKeyEvent("KeyF"));

    // New KeyI drives forward movement and KeyQ/KeyU/KeyG trigger remapped one-shot actions
    mockWindow.dispatch("keydown", makeKeyEvent("KeyI"));
    expect(input.sampleAndConsumeLook().moveForward).toBe(1);
    mockWindow.dispatch("keyup", makeKeyEvent("KeyI"));
    expect(input.sampleAndConsumeLook().moveForward).toBe(0);

    mockWindow.dispatch("keydown", makeKeyEvent("KeyQ"));
    mockWindow.dispatch("keydown", makeKeyEvent("KeyQ", { repeat: true }));
    mockWindow.dispatch("keydown", makeKeyEvent("KeyU"));
    mockWindow.dispatch("keydown", makeKeyEvent("KeyG"));
    expect(interactCount).toBe(1);
    expect(shuttleCount).toBe(2);
    expect(vehicleCount).toBe(1);

    // Arrow keys remain active as movement fallback after remapping
    mockWindow.dispatch("keydown", makeKeyEvent("ArrowUp"));
    expect(input.sampleAndConsumeLook().moveForward).toBe(1);
    mockWindow.dispatch("keyup", makeKeyEvent("ArrowUp"));

    // Movement conflict guard: swapping or passing duplicate movement keys never leaves duplicates
    input.setKeyBindings({ moveBackward: "KeyI" });
    const afterSwap = input.getKeyBindings();
    expect(afterSwap.moveBackward).toBe("KeyI");
    expect(afterSwap.moveForward).not.toBe("KeyI");
    expect(
      new Set([
        afterSwap.moveForward,
        afterSwap.moveBackward,
        afterSwap.moveLeft,
        afterSwap.moveRight,
      ]).size
    ).toBe(4);

    // Empty / invalid codes are ignored and sanitized safely
    const sanitized = sanitizeKeyBindings({
      moveForward: "KeyI",
      moveBackward: "KeyI",
      interact: "   ",
      shuttleToggle: 42,
    });
    expect(sanitized.moveForward).toBe("KeyI");
    expect(sanitized.moveBackward).not.toBe("KeyI");
    expect(sanitized.interact).toBe(DEFAULT_REMAPPABLE_KEY_BINDINGS.interact);
    expect(sanitized.shuttleToggle).toBe(DEFAULT_REMAPPABLE_KEY_BINDINGS.shuttleToggle);

    input.dispose();
  });

  it("M04-T04: applyAnalogDeadzone zeroes drift within [-0.16, 0.16], handles NaN/Infinity safely, and rescales smoothly to +-1", () => {
    expect(DEFAULT_ANALOG_DEADZONE).toBe(0.16);

    // Drift inside [-0.16, 0.16] settles strictly at +0 (never -0)
    for (const drift of [0, -0, 0.01, -0.05, 0.1599, -0.1599, 0.16, -0.16]) {
      const out = applyAnalogDeadzone(drift);
      expect(Object.is(out, 0)).toBe(true);
    }

    // NaN and +-Infinity clamp strictly to 0
    for (const nonFinite of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const out = applyAnalogDeadzone(nonFinite);
      expect(Object.is(out, 0)).toBe(true);
    }

    // Smooth linear rescaling across [deadzone, 1] and clamping beyond +-1
    expect(applyAnalogDeadzone(0.58)).toBeCloseTo(0.5, 6);
    expect(applyAnalogDeadzone(-0.58)).toBeCloseTo(-0.5, 6);
    expect(applyAnalogDeadzone(1)).toBe(1);
    expect(applyAnalogDeadzone(-1)).toBe(-1);
    expect(applyAnalogDeadzone(1.8)).toBe(1);
    expect(applyAnalogDeadzone(-2.4)).toBe(-1);

    // Edge deadzone parameters remain finite and safe
    expect(Object.is(applyAnalogDeadzone(0.5, 1), 0)).toBe(true);
    expect(Object.is(applyAnalogDeadzone(0.5, 1.5), 0)).toBe(true);
    expect(applyAnalogDeadzone(0.5, 0)).toBe(0.5);

    // Live InputManager gamepad stick & trigger sampling eliminates drift and non-finite spikes
    const input = new InputManager();
    input.attach(mockCanvas as unknown as HTMLCanvasElement);

    activeGamepads = [
      {
        axes: [0.15, -0.16, -0.12, 0.16],
        buttons: [
          { value: 0 },
          { value: 0 },
          { value: 0 },
          { value: 0 },
          { value: 0 },
          { value: 0 },
          { value: 0.14 },
          { value: 0.16 },
        ],
      },
    ];
    const driftSample = input.sampleAndConsumeLook();
    expect(driftSample.moveForward).toBe(0);
    expect(driftSample.moveRight).toBe(0);
    expect(driftSample.lookDeltaX).toBe(0);
    expect(driftSample.lookDeltaY).toBe(0);

    // Non-finite gamepad values settle strictly at 0
    activeGamepads = [
      {
        axes: [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN],
        buttons: [
          { value: 0 },
          { value: 0 },
          { value: 0 },
          { value: 0 },
          { value: 0 },
          { value: 0 },
          { value: Number.NaN },
          { value: Number.POSITIVE_INFINITY },
        ],
      },
    ];
    const nanSample = input.sampleAndConsumeLook();
    expect(nanSample.moveForward).toBe(0);
    expect(nanSample.moveRight).toBe(0);
    expect(nanSample.lookDeltaX).toBe(0);
    expect(nanSample.lookDeltaY).toBe(0);

    // Active RT trigger (buttons[7]) drives smooth forward acceleration outside deadzone
    activeGamepads = [
      {
        axes: [0, 0, 0, 0],
        buttons: [
          { value: 0 },
          { value: 0 },
          { value: 0 },
          { value: 0 },
          { value: 0 },
          { value: 0 },
          { value: 0.1 },
          { value: 0.58 },
        ],
      },
    ];
    const triggerSample = input.sampleAndConsumeLook();
    expect(triggerSample.moveForward).toBeCloseTo(0.5, 5);

    input.dispose();
  });
});
