import {
  DEFAULT_KEY_BINDINGS,
  DEFAULT_REMAPPABLE_KEY_BINDINGS,
  sanitizeKeyBindings,
  toLegacyKeyBindings,
  type KeyBindings,
  type KeyBindingsPatch,
  type RemappableAction,
  type RemappableKeyBindings,
} from "@h12/content";

export const DEFAULT_ANALOG_DEADZONE = 0.16;

/** Formats a KeyboardEvent.code (e.g. "KeyE", "Digit1", "ShiftLeft", "Space") into a compact player-facing key label. */
export function formatKeyCodeLabel(code: string | undefined | null): string {
  if (!code || typeof code !== "string") return "";
  const trimmed = code.trim();
  if (trimmed.startsWith("Key") && trimmed.length === 4) return trimmed.slice(3).toUpperCase();
  if (trimmed.startsWith("Digit") && trimmed.length === 6) return trimmed.slice(5);
  if (trimmed === "Space") return "Space";
  if (trimmed === "ShiftLeft" || trimmed === "ShiftRight") return "Shift";
  if (trimmed === "ControlLeft" || trimmed === "ControlRight") return "Ctrl";
  if (trimmed === "AltLeft" || trimmed === "AltRight") return "Alt";
  if (trimmed.startsWith("Arrow")) return trimmed.slice(5);
  return trimmed;
}

/**
 * Applies a symmetric analog deadzone with smooth linear rescaling to `[-1, 1]`.
 * Returns strictly `0` (never `-0`) for non-finite inputs or drift within `[-deadzone, deadzone]`.
 */
export function applyAnalogDeadzone(
  value: number,
  deadzone: number = DEFAULT_ANALOG_DEADZONE
): number {
  if (!Number.isFinite(value)) return 0;
  const d = Number.isFinite(deadzone) ? Math.max(0, deadzone) : DEFAULT_ANALOG_DEADZONE;
  if (d >= 1) return 0;
  const absVal = Math.abs(value);
  if (absVal <= d) return 0;
  const sign = value < 0 ? -1 : 1;
  const rescaled = (sign * (absVal - d)) / (1 - d);
  const clamped = Math.max(-1, Math.min(1, rescaled));
  return clamped === 0 ? 0 : clamped;
}

export interface InputState {
  moveForward: number;
  moveRight: number;
  sprint: boolean;
  jump: boolean;
  crouch: boolean;
  handbrake: boolean;
  lookDeltaX: number;
  lookDeltaY: number;
  readonly inputRevision?: number;
}

export type SampledInputState = InputState & { readonly inputRevision: number };

export type OneShotAction =
  | "interact"
  | "vehicle"
  | "camera"
  | "map"
  | "photo"
  | "shuttle"
  | "pause"
  | "recover"
  | "telemetry"
  | "strike"
  | "dodge";

export type InputAction = OneShotAction;

export type InputKeyBindings = KeyBindings & RemappableKeyBindings;

const MOVEMENT_ACTIONS = [
  "moveForward",
  "moveBackward",
  "moveLeft",
  "moveRight",
] as const;

const PATCH_ALIAS_MAP: Record<RemappableAction, keyof KeyBindings | null> = {
  moveForward: "forward",
  moveBackward: "backward",
  moveLeft: "left",
  moveRight: "right",
  sprint: "sprint",
  interact: "interact",
  vehicleToggle: "vehicle",
  cameraToggle: "camera",
  mapToggle: "map",
  photoToggle: "photo",
  shuttleToggle: null,
};

function readNonEmptyCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function buildInputKeyBindings(
  remappable: RemappableKeyBindings,
  extras?: Partial<Pick<KeyBindings, "jump" | "crouch" | "recover">>
): InputKeyBindings {
  return {
    ...toLegacyKeyBindings(remappable, extras),
    ...remappable,
  };
}

function mergeInputKeyBindings(
  current: InputKeyBindings,
  patch: KeyBindingsPatch
): InputKeyBindings {
  const nextRemappable: RemappableKeyBindings = {
    moveForward: current.moveForward,
    moveBackward: current.moveBackward,
    moveLeft: current.moveLeft,
    moveRight: current.moveRight,
    sprint: current.sprint,
    interact: current.interact,
    vehicleToggle: current.vehicleToggle,
    cameraToggle: current.cameraToggle,
    mapToggle: current.mapToggle,
    photoToggle: current.photoToggle,
    shuttleToggle: current.shuttleToggle,
  };

  const patchedMovement = new Map<(typeof MOVEMENT_ACTIONS)[number], string>();
  const patchRecord = patch as Record<string, unknown>;

  for (const action of Object.keys(PATCH_ALIAS_MAP) as RemappableAction[]) {
    const legacyAlias = PATCH_ALIAS_MAP[action];
    const directCode = readNonEmptyCode(patchRecord[action]);
    const aliasCode = legacyAlias ? readNonEmptyCode(patchRecord[legacyAlias]) : null;
    const chosen = directCode ?? aliasCode;
    if (chosen === null) continue;

    if (
      action === "moveForward" ||
      action === "moveBackward" ||
      action === "moveLeft" ||
      action === "moveRight"
    ) {
      patchedMovement.set(action, chosen);
    } else {
      nextRemappable[action] = chosen;
    }
  }

  // Apply explicitly patched movement keys with swap resolution against untouched movement keys
  for (const [action, code] of patchedMovement.entries()) {
    const previousCode = nextRemappable[action];
    for (const other of MOVEMENT_ACTIONS) {
      if (other !== action && !patchedMovement.has(other) && nextRemappable[other] === code) {
        nextRemappable[other] = previousCode;
      }
    }
    nextRemappable[action] = code;
  }

  const sanitized = sanitizeKeyBindings(nextRemappable);
  let jump = readNonEmptyCode(patch.jump) ?? current.jump;
  let crouch = readNonEmptyCode(patch.crouch) ?? current.crouch;
  let recover = readNonEmptyCode(patch.recover) ?? current.recover;

  // Resolve conflicts between remapped actions and legacy extras (jump, crouch, recover)
  const usedRemappable = new Set<string>(Object.values(sanitized));
  const legacyExtras: Array<{ key: "jump" | "crouch" | "recover"; fallback: string }> = [
    { key: "jump", fallback: DEFAULT_KEY_BINDINGS.jump },
    { key: "crouch", fallback: DEFAULT_KEY_BINDINGS.crouch },
    { key: "recover", fallback: DEFAULT_KEY_BINDINGS.recover },
  ];
  const extraValues: Record<"jump" | "crouch" | "recover", string> = { jump, crouch, recover };
  const extraFallbacks = ["Space", "ControlLeft", "KeyR", "KeyC", "KeyZ", "KeyX", "KeyQ"];
  for (const item of legacyExtras) {
    const val = extraValues[item.key];
    if (usedRemappable.has(val)) {
      const replacement =
        extraFallbacks.find(
          (cand) =>
            !usedRemappable.has(cand) &&
            !Object.entries(extraValues).some(([k, v]) => k !== item.key && v === cand)
        ) ?? item.fallback;
      extraValues[item.key] = replacement;
    }
    usedRemappable.add(extraValues[item.key]);
  }
  jump = extraValues.jump;
  crouch = extraValues.crouch;
  recover = extraValues.recover;

  return buildInputKeyBindings(sanitized, { jump, crouch, recover });
}

export interface InputLifecycleDiagnostics {
  attached: boolean;
  activeListenerCount: number;
  actionHandlerCount: number;
  focusLossListenerCount: number;
  pointerLockListenerCount: number;
  keysDownCount: number;
  awaitingFreshInput: boolean;
  inputRevision: number;
}

export class InputManager {
  private keysDown = new Set<string>();
  private bindings: InputKeyBindings;
  private lookDeltaX = 0;
  private lookDeltaY = 0;
  private pointerLocked = false;
  private dragging = false;
  private attached = false;
  private awaitingFreshInput = false;
  private gamepadAwaitingNeutral = false;
  private inputRevision = 0;
  private sensitivity = 1.0;
  private invertY = false;
  private actionHandlers = new Map<OneShotAction, Array<() => void>>();
  private canvas: HTMLCanvasElement | null = null;
  private activeCleanups: Array<() => void> = [];
  private pointerLockListeners: Array<(locked: boolean) => void> = [];
  private focusLossListeners: Array<() => void> = [];

  constructor(bindings: KeyBindingsPatch = DEFAULT_KEY_BINDINGS) {
    const base = buildInputKeyBindings({ ...DEFAULT_REMAPPABLE_KEY_BINDINGS }, DEFAULT_KEY_BINDINGS);
    this.bindings = mergeInputKeyBindings(base, bindings);
  }

  private registerListener<K extends keyof WindowEventMap>(
    target: Window,
    type: K,
    listener: (ev: WindowEventMap[K]) => void
  ): void;
  private registerListener<K extends keyof DocumentEventMap>(
    target: Document,
    type: K,
    listener: (ev: DocumentEventMap[K]) => void
  ): void;
  private registerListener<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    listener: (ev: HTMLElementEventMap[K]) => void
  ): void;
  private registerListener(
    target: EventTarget,
    type: string,
    listener: EventListener
  ): void {
    target.addEventListener(type, listener);
    this.activeCleanups.push(() => {
      target.removeEventListener(type, listener);
    });
  }

  public attach(canvas: HTMLCanvasElement): void {
    if (this.attached || this.canvas !== null || this.activeCleanups.length > 0) {
      this.detach(false);
    }
    this.canvas = canvas;
    this.attached = true;
    this.registerListener(window, "keydown", this.onKeyDown);
    this.registerListener(window, "keyup", this.onKeyUp);
    this.registerListener(window, "blur", this.onBlur);
    this.registerListener(window, "pagehide", this.onPageHide);
    this.registerListener(window, "gamepaddisconnected", this.onGamepadDisconnected);
    this.registerListener(window, "mousemove", this.onMouseMove);
    this.registerListener(window, "mouseup", this.onMouseUp);
    this.registerListener(canvas, "mousedown", this.onMouseDown);
    this.registerListener(document, "pointerlockchange", this.onPointerLockChange);
    this.registerListener(document, "visibilitychange", this.onVisibilityChange);
  }

  public detach(clearSubscriptions = false): void {
    if (this.attached || this.activeCleanups.length > 0) {
      const cleanups = this.activeCleanups;
      this.activeCleanups = [];
      for (const cleanup of cleanups) {
        cleanup();
      }
      this.attached = false;
    }
    this.keysDown.clear();
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.dragging = false;
    this.pointerLocked = false;
    this.awaitingFreshInput = false;
    this.gamepadAwaitingNeutral = false;
    this.canvas = null;
    if (clearSubscriptions) {
      this.actionHandlers.clear();
      this.pointerLockListeners = [];
      this.focusLossListeners = [];
    }
  }

  public dispose(): void {
    this.detach(true);
  }

  public isAttached(): boolean {
    return this.attached;
  }

  public getInputRevision(): number {
    return this.inputRevision;
  }

  public isAwaitingFreshInput(): boolean {
    return this.awaitingFreshInput;
  }

  public getLifecycleDiagnostics(): InputLifecycleDiagnostics {
    let actionHandlerCount = 0;
    for (const handlers of this.actionHandlers.values()) {
      actionHandlerCount += handlers.length;
    }
    return {
      attached: this.attached,
      activeListenerCount: this.activeCleanups.length,
      actionHandlerCount,
      focusLossListenerCount: this.focusLossListeners.length,
      pointerLockListenerCount: this.pointerLockListeners.length,
      keysDownCount: this.keysDown.size,
      awaitingFreshInput: this.awaitingFreshInput,
      inputRevision: this.inputRevision,
    };
  }

  public setKeyBindings(bindings: KeyBindingsPatch): void {
    this.bindings = mergeInputKeyBindings(this.bindings, bindings);
    this.bumpRevision();
  }

  public getKeyBindings(): InputKeyBindings {
    return { ...this.bindings };
  }

  public setBindings(next: KeyBindingsPatch): void {
    this.setKeyBindings(next);
  }

  public setSensitivity(sens: number, invertY: boolean): void {
    this.sensitivity = Math.max(0.3, Math.min(2.5, sens));
    this.invertY = invertY;
  }

  public requestPointerLock(): void {
    if (
      this.canvas &&
      typeof document !== "undefined" &&
      document.pointerLockElement !== this.canvas
    ) {
      try {
        this.canvas.requestPointerLock?.();
      } catch {
        // Fallback drag look remains active
      }
    }
  }

  public exitPointerLock(): void {
    if (typeof document !== "undefined" && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  public isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  public onPointerLock(cb: (locked: boolean) => void): () => void {
    this.pointerLockListeners.push(cb);
    return () => {
      this.pointerLockListeners = this.pointerLockListeners.filter((l) => l !== cb);
    };
  }

  public onFocusLoss(cb: () => void): () => void {
    this.focusLossListeners.push(cb);
    return () => {
      this.focusLossListeners = this.focusLossListeners.filter((l) => l !== cb);
    };
  }

  public onAction(action: OneShotAction, cb: () => void): () => void {
    const arr = this.actionHandlers.get(action) ?? [];
    arr.push(cb);
    this.actionHandlers.set(action, arr);
    return () => {
      const curr = this.actionHandlers.get(action);
      if (!curr) return;
      const next = curr.filter((fn) => fn !== cb);
      if (next.length === 0) {
        this.actionHandlers.delete(action);
      } else {
        this.actionHandlers.set(action, next);
      }
    };
  }

  /**
   * Resets all held keys, gamepad axes (via neutral->active gating), mouse drag state,
   * and accumulated look deltas so focus loss, visibility loss, modal pause, or explicit
   * recovery can never leave stuck throttle, sprint, strike, or camera spin (`PLAY-04`).
   */
  public clearAllHeldState(requireFreshInput = true): void {
    this.keysDown.clear();
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.dragging = false;
    if (requireFreshInput) {
      this.awaitingFreshInput = true;
      this.gamepadAwaitingNeutral = true;
    }
    this.bumpRevision();
  }

  public clearKeys(): void {
    this.clearAllHeldState(true);
  }

  public sampleAndConsumeLook(): SampledInputState {
    const b = this.bindings;
    let fwd = 0;
    let right = 0;
    let sprint = false;
    let jump = false;
    let crouch = false;
    let handbrake = false;

    if (!this.awaitingFreshInput) {
      if (this.keysDown.has(b.moveForward) || this.keysDown.has("ArrowUp")) fwd += 1;
      if (this.keysDown.has(b.moveBackward) || this.keysDown.has("ArrowDown")) fwd -= 1;
      if (this.keysDown.has(b.moveRight) || this.keysDown.has("ArrowRight")) right += 1;
      if (this.keysDown.has(b.moveLeft) || this.keysDown.has("ArrowLeft")) right -= 1;
      sprint =
        this.keysDown.has(b.sprint) ||
        (b.sprint === "ShiftLeft" && this.keysDown.has("ShiftRight"));
      jump = this.keysDown.has(b.jump);
      crouch = this.keysDown.has(b.crouch);
      handbrake = this.keysDown.has(b.jump);
    }

    // Optional Gamepad polling (standard mapping) with analog deadzone & focus-loss neutral->active gating
    if (typeof navigator !== "undefined" && typeof navigator.getGamepads === "function") {
      const pads = navigator.getGamepads();
      const pad = pads?.[0];
      if (pad && (pad.axes || pad.buttons)) {
        const axes = pad.axes ?? [];
        const buttons = pad.buttons ?? [];
        const lx = applyAnalogDeadzone(axes[0] ?? 0);
        const ly = applyAnalogDeadzone(-(axes[1] ?? 0));
        const rx = applyAnalogDeadzone(axes[2] ?? 0);
        const ry = applyAnalogDeadzone(axes[3] ?? 0);
        const rawLt = buttons[6]?.value ?? 0;
        const rawRt = buttons[7]?.value ?? 0;
        const lt = rawLt > 0 ? applyAnalogDeadzone(rawLt) : 0;
        const rt = rawRt > 0 ? applyAnalogDeadzone(rawRt) : 0;
        const triggerFwd = rt - lt;
        const isGamepadActive =
          lx !== 0 || ly !== 0 || rx !== 0 || ry !== 0 || triggerFwd !== 0;

        if (this.gamepadAwaitingNeutral) {
          if (!isGamepadActive) {
            this.gamepadAwaitingNeutral = false;
          }
        } else {
          if (isGamepadActive && this.awaitingFreshInput) {
            this.awaitingFreshInput = false;
            this.bumpRevision();
          }
          if (!this.awaitingFreshInput) {
            right = Math.max(-1, Math.min(1, right + lx));
            fwd = Math.max(-1, Math.min(1, fwd + ly + triggerFwd));
            this.lookDeltaX += rx * 14 * this.sensitivity;
            this.lookDeltaY += ry * 10 * this.sensitivity * (this.invertY ? -1 : 1);
          }
        }
      }
    }

    const dx = this.lookDeltaX;
    const dy = this.lookDeltaY;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;

    return {
      moveForward: fwd,
      moveRight: right,
      sprint,
      jump,
      crouch,
      handbrake,
      lookDeltaX: dx,
      lookDeltaY: dy,
      inputRevision: this.inputRevision,
    };
  }

  private bumpRevision(): void {
    this.inputRevision += 1;
  }

  private resetInputsForRecovery(): void {
    this.clearAllHeldState(true);
  }

  private handleFocusLoss(): void {
    this.resetInputsForRecovery();
    for (const cb of [...this.focusLossListeners]) {
      cb();
    }
  }

  private isEditableElement(el: Element | null): boolean {
    if (!el) return false;
    const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      return true;
    }
    const maybeHtml = el as HTMLElement;
    return maybeHtml.isContentEditable === true;
  }

  private getFocusedButton(el: Element | null): HTMLButtonElement | null {
    if (!el || typeof el !== "object") return null;
    if (typeof HTMLButtonElement !== "undefined" && el instanceof HTMLButtonElement) {
      return el;
    }
    const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
    return tag === "BUTTON" ? (el as HTMLButtonElement) : null;
  }

  private isInsideDialog(el: Element | null): boolean {
    if (!el) return false;
    if (typeof el.closest === "function") {
      return el.closest('[role="dialog"]') !== null;
    }
    let curr: Element | null = el;
    while (curr) {
      const role = typeof curr.getAttribute === "function" ? curr.getAttribute("role") : null;
      if (role === "dialog") return true;
      curr = curr.parentElement ?? null;
    }
    return false;
  }

  private isMovementOrDrivingKey(code: string): boolean {
    const b = this.bindings;
    return (
      code === "KeyW" ||
      code === "KeyA" ||
      code === "KeyS" ||
      code === "KeyD" ||
      code === "KeyF" ||
      code === "Space" ||
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "ArrowLeft" ||
      code === "ArrowRight" ||
      code === b.moveForward ||
      code === b.moveBackward ||
      code === b.moveLeft ||
      code === b.moveRight ||
      code === b.jump ||
      code === b.vehicleToggle
    );
  }

  private emitAction(action: OneShotAction): void {
    this.bumpRevision();
    const handlers = this.actionHandlers.get(action);
    if (!handlers || handlers.length === 0) return;
    for (const fn of [...handlers]) {
      fn();
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const target = (e.target as Element | null) ?? null;
    const activeEl =
      typeof document !== "undefined" ? ((document.activeElement as Element | null) ?? null) : null;

    if (this.isEditableElement(target) || this.isEditableElement(activeEl)) {
      return;
    }

    const code = e.code;
    const focusedButton = this.getFocusedButton(activeEl) ?? this.getFocusedButton(target);

    if (focusedButton) {
      if (this.isInsideDialog(focusedButton)) {
        // UX-04: Allow native keyboard activation of buttons inside role="dialog" modals.
        if (code === "Space" || code === "Enter" || code === "NumpadEnter") {
          return;
        }
      } else if (this.isMovementOrDrivingKey(code)) {
        // ST-02 / UX-04: Drop focus from HUD toolbar buttons and stop Space from re-clicking them while driving.
        if (code === "Space") {
          e.preventDefault();
        }
        if (typeof focusedButton.blur === "function") {
          focusedButton.blur();
        }
      }
    }

    if (
      code === "Space" ||
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "ArrowLeft" ||
      code === "ArrowRight" ||
      code === "F3"
    ) {
      e.preventDefault();
    }

    // ST-02 / A07: Strictly edge-triggered one-shot actions; never re-latch held/repeated keys.
    if (e.repeat) {
      return;
    }

    if (this.awaitingFreshInput) {
      this.awaitingFreshInput = false;
    }

    const wasDown = this.keysDown.has(code);
    this.keysDown.add(code);
    if (!wasDown) {
      this.bumpRevision();
    }

    if (wasDown) return;

    const b = this.bindings;
    if (code === b.interact) this.emitAction("interact");
    else if (code === b.vehicleToggle) this.emitAction("vehicle");
    else if (code === b.cameraToggle) this.emitAction("camera");
    else if (code === b.mapToggle) this.emitAction("map");
    else if (code === b.photoToggle) this.emitAction("photo");
    else if (code === b.shuttleToggle) this.emitAction("shuttle");
    else if (code === b.recover) this.emitAction("recover");
    else if (code === "KeyJ") this.emitAction("strike");
    else if (code === "KeyK") this.emitAction("dodge");
    else if (code === "Escape") this.emitAction("pause");
    else if (code === "F3") this.emitAction("telemetry");
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    const removed = this.keysDown.delete(e.code);
    const target = (e.target as Element | null) ?? null;
    const activeEl =
      typeof document !== "undefined" ? ((document.activeElement as Element | null) ?? null) : null;
    if (removed || (!this.isEditableElement(target) && !this.isEditableElement(activeEl))) {
      this.bumpRevision();
    }
  };

  private onBlur = (): void => {
    this.handleFocusLoss();
  };

  private onPageHide = (): void => {
    this.handleFocusLoss();
  };

  private onVisibilityChange = (): void => {
    if (
      typeof document !== "undefined" &&
      (document.hidden || document.visibilityState === "hidden")
    ) {
      this.handleFocusLoss();
    }
  };

  private onGamepadDisconnected = (): void => {
    this.resetInputsForRecovery();
  };

  private onMouseDown = (e: MouseEvent): void => {
    const activeEl =
      typeof document !== "undefined" ? ((document.activeElement as Element | null) ?? null) : null;
    const activeButton = this.getFocusedButton(activeEl);
    if (activeButton && !this.isInsideDialog(activeButton)) {
      activeButton.blur?.();
    }

    if (e.button === 0) {
      this.dragging = true;
      if (this.awaitingFreshInput) {
        this.awaitingFreshInput = false;
        this.bumpRevision();
      }
      if (this.pointerLocked) {
        this.emitAction("strike");
      }
    }
  };

  private onMouseUp = (): void => {
    this.dragging = false;
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.pointerLocked && !this.dragging) return;
    if (this.awaitingFreshInput && !this.dragging) return;
    const scale = 0.0024 * this.sensitivity;
    this.lookDeltaX += e.movementX * scale;
    this.lookDeltaY += e.movementY * scale * (this.invertY ? -1 : 1);
  };

  private onPointerLockChange = (): void => {
    this.pointerLocked = Boolean(
      this.canvas && typeof document !== "undefined" && document.pointerLockElement === this.canvas
    );
    if (this.pointerLocked) {
      if (this.awaitingFreshInput) {
        this.awaitingFreshInput = false;
        this.bumpRevision();
      }
      const activeEl =
        typeof document !== "undefined" ? ((document.activeElement as Element | null) ?? null) : null;
      const activeButton = this.getFocusedButton(activeEl);
      if (activeButton && !this.isInsideDialog(activeButton)) {
        activeButton.blur?.();
      }
    }
    for (const cb of [...this.pointerLockListeners]) {
      cb(this.pointerLocked);
    }
  };
}
