import { DEFAULT_KEY_BINDINGS, type KeyBindings } from "@h12/content";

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
  | "pause"
  | "recover"
  | "telemetry"
  | "strike"
  | "dodge";

export class InputManager {
  private keysDown = new Set<string>();
  private bindings: KeyBindings;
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
  private pointerLockListeners: Array<(locked: boolean) => void> = [];
  private focusLossListeners: Array<() => void> = [];

  constructor(bindings: KeyBindings = DEFAULT_KEY_BINDINGS) {
    this.bindings = { ...bindings };
  }

  public attach(canvas: HTMLCanvasElement): void {
    if (this.attached || this.canvas !== null) {
      this.detach(false);
    }
    this.canvas = canvas;
    this.attached = true;
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("pagehide", this.onPageHide);
    window.addEventListener("gamepaddisconnected", this.onGamepadDisconnected);
    window.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("mouseup", this.onMouseUp);
    canvas.addEventListener("mousedown", this.onMouseDown);
    document.addEventListener("pointerlockchange", this.onPointerLockChange);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
  }

  public detach(clearSubscriptions = false): void {
    if (this.attached) {
      window.removeEventListener("keydown", this.onKeyDown);
      window.removeEventListener("keyup", this.onKeyUp);
      window.removeEventListener("blur", this.onBlur);
      window.removeEventListener("pagehide", this.onPageHide);
      window.removeEventListener("gamepaddisconnected", this.onGamepadDisconnected);
      window.removeEventListener("mousemove", this.onMouseMove);
      window.removeEventListener("mouseup", this.onMouseUp);
      if (this.canvas) {
        this.canvas.removeEventListener("mousedown", this.onMouseDown);
      }
      document.removeEventListener("pointerlockchange", this.onPointerLockChange);
      document.removeEventListener("visibilitychange", this.onVisibilityChange);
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

  public setBindings(next: KeyBindings): void {
    this.bindings = { ...next };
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

  public clearKeys(): void {
    this.keysDown.clear();
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.dragging = false;
    this.bumpRevision();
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
      if (this.keysDown.has(b.forward) || this.keysDown.has("ArrowUp")) fwd += 1;
      if (this.keysDown.has(b.backward) || this.keysDown.has("ArrowDown")) fwd -= 1;
      if (this.keysDown.has(b.right) || this.keysDown.has("ArrowRight")) right += 1;
      if (this.keysDown.has(b.left) || this.keysDown.has("ArrowLeft")) right -= 1;
      sprint = this.keysDown.has(b.sprint) || this.keysDown.has("ShiftRight");
      jump = this.keysDown.has(b.jump);
      crouch = this.keysDown.has(b.crouch);
      handbrake = this.keysDown.has(b.jump);
    }

    // Optional Gamepad polling (standard mapping) with focus-loss neutral->active gating
    if (typeof navigator !== "undefined" && typeof navigator.getGamepads === "function") {
      const pads = navigator.getGamepads();
      const pad = pads?.[0];
      if (pad && pad.axes) {
        const rawLx = pad.axes[0] ?? 0;
        const rawLy = pad.axes[1] ?? 0;
        const rawRx = pad.axes[2] ?? 0;
        const rawRy = pad.axes[3] ?? 0;
        const lx = Math.abs(rawLx) > 0.14 ? rawLx : 0;
        const ly = Math.abs(rawLy) > 0.14 ? -rawLy : 0;
        const rx = Math.abs(rawRx) > 0.14 ? rawRx : 0;
        const ry = Math.abs(rawRy) > 0.14 ? rawRy : 0;
        const isGamepadActive = lx !== 0 || ly !== 0 || rx !== 0 || ry !== 0;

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
            fwd = Math.max(-1, Math.min(1, fwd + ly));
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
    this.keysDown.clear();
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.dragging = false;
    this.awaitingFreshInput = true;
    this.gamepadAwaitingNeutral = true;
    this.bumpRevision();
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
      code === b.forward ||
      code === b.backward ||
      code === b.left ||
      code === b.right ||
      code === b.jump ||
      code === b.vehicle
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
    else if (code === b.vehicle) this.emitAction("vehicle");
    else if (code === b.camera) this.emitAction("camera");
    else if (code === b.map) this.emitAction("map");
    else if (code === b.photo) this.emitAction("photo");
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
