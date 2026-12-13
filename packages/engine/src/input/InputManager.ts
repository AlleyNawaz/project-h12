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
}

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
  private sensitivity = 1.0;
  private invertY = false;
  private actionHandlers = new Map<OneShotAction, Array<() => void>>();
  private canvas: HTMLCanvasElement | null = null;
  private pointerLockListeners: Array<(locked: boolean) => void> = [];

  constructor(bindings: KeyBindings = DEFAULT_KEY_BINDINGS) {
    this.bindings = { ...bindings };
  }

  public attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("mouseup", this.onMouseUp);
    canvas.addEventListener("mousedown", this.onMouseDown);
    document.addEventListener("pointerlockchange", this.onPointerLockChange);
  }

  public detach(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("mouseup", this.onMouseUp);
    if (this.canvas) {
      this.canvas.removeEventListener("mousedown", this.onMouseDown);
    }
    document.removeEventListener("pointerlockchange", this.onPointerLockChange);
    this.keysDown.clear();
    this.canvas = null;
  }

  public setBindings(next: KeyBindings): void {
    this.bindings = { ...next };
  }

  public setSensitivity(sens: number, invertY: boolean): void {
    this.sensitivity = Math.max(0.3, Math.min(2.5, sens));
    this.invertY = invertY;
  }

  public requestPointerLock(): void {
    if (this.canvas && document.pointerLockElement !== this.canvas) {
      try {
        this.canvas.requestPointerLock?.();
      } catch {
        // Fallback drag look remains active
      }
    }
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement) {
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

  public onAction(action: OneShotAction, cb: () => void): () => void {
    const arr = this.actionHandlers.get(action) ?? [];
    arr.push(cb);
    this.actionHandlers.set(action, arr);
    return () => {
      const curr = this.actionHandlers.get(action) ?? [];
      this.actionHandlers.set(
        action,
        curr.filter((fn) => fn !== cb)
      );
    };
  }

  public clearKeys(): void {
    this.keysDown.clear();
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
  }

  public sampleAndConsumeLook(): InputState {
    const b = this.bindings;
    let fwd = 0;
    let right = 0;

    if (this.keysDown.has(b.forward) || this.keysDown.has("ArrowUp")) fwd += 1;
    if (this.keysDown.has(b.backward) || this.keysDown.has("ArrowDown")) fwd -= 1;
    if (this.keysDown.has(b.right) || this.keysDown.has("ArrowRight")) right += 1;
    if (this.keysDown.has(b.left) || this.keysDown.has("ArrowLeft")) right -= 1;

    // Optional Gamepad polling (standard mapping)
    if (typeof navigator !== "undefined" && navigator.getGamepads) {
      const pads = navigator.getGamepads();
      const pad = pads?.[0];
      if (pad) {
        const lx = Math.abs(pad.axes[0] ?? 0) > 0.14 ? (pad.axes[0] ?? 0) : 0;
        const ly = Math.abs(pad.axes[1] ?? 0) > 0.14 ? -(pad.axes[1] ?? 0) : 0;
        const rx = Math.abs(pad.axes[2] ?? 0) > 0.14 ? (pad.axes[2] ?? 0) : 0;
        const ry = Math.abs(pad.axes[3] ?? 0) > 0.14 ? (pad.axes[3] ?? 0) : 0;
        right = Math.max(-1, Math.min(1, right + lx));
        fwd = Math.max(-1, Math.min(1, fwd + ly));
        this.lookDeltaX += rx * 14 * this.sensitivity;
        this.lookDeltaY += ry * 10 * this.sensitivity * (this.invertY ? -1 : 1);
      }
    }

    const dx = this.lookDeltaX;
    const dy = this.lookDeltaY;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;

    return {
      moveForward: fwd,
      moveRight: right,
      sprint: this.keysDown.has(b.sprint) || this.keysDown.has("ShiftRight"),
      jump: this.keysDown.has(b.jump),
      crouch: this.keysDown.has(b.crouch),
      handbrake: this.keysDown.has(b.jump),
      lookDeltaX: dx,
      lookDeltaY: dy,
    };
  }

  private emitAction(action: OneShotAction): void {
    for (const fn of this.actionHandlers.get(action) ?? []) {
      fn();
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")
    ) {
      return;
    }

    const code = e.code;
    const wasDown = this.keysDown.has(code);
    this.keysDown.add(code);

    if (
      code === "Space" ||
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "ArrowLeft" ||
      code === "ArrowRight"
    ) {
      e.preventDefault();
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
    else if (code === "F3") {
      e.preventDefault();
      this.emitAction("telemetry");
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };

  private onBlur = (): void => {
    this.clearKeys();
    this.dragging = false;
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.dragging = true;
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
    const scale = 0.0024 * this.sensitivity;
    this.lookDeltaX += e.movementX * scale;
    this.lookDeltaY += e.movementY * scale * (this.invertY ? -1 : 1);
  };

  private onPointerLockChange = (): void => {
    this.pointerLocked = Boolean(this.canvas && document.pointerLockElement === this.canvas);
    for (const cb of this.pointerLockListeners) {
      cb(this.pointerLocked);
    }
  };
}
