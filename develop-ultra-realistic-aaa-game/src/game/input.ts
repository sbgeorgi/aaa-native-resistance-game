export class InputManager {
  keys = new Set<string>();
  lookDx = 0;
  lookDy = 0;
  wheelDelta = 0;
  attackHeld = false;
  attackJustPressed = false;
  altJustPressed = false;
  interactJustPressed = false;
  jumpJustPressed = false;
  surgeJustPressed = false;
  ultimateJustPressed = false;
  spiritJustPressed = false;
  dodgeJustPressed = false;
  viewJustPressed = false;
  healJustPressed = false;
  weaponSlotJustPressed: number | null = null;
  pointerLocked = false;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private el: HTMLElement | null = null;
  private active = true;

  // Touch virtual joystick
  touchMoveX = 0;
  touchMoveY = 0;

  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.active) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const code = e.code;
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(code)) {
      e.preventDefault();
    }
    if (!this.keys.has(code)) {
      if (code === "KeyE") this.interactJustPressed = true;
      if (code === "Space") this.jumpJustPressed = true;
      if (code === "KeyQ") this.surgeJustPressed = true;
      if (code === "KeyR") this.ultimateJustPressed = true;
      if (code === "KeyT") this.spiritJustPressed = true;
      if (code === "KeyC") this.dodgeJustPressed = true;
      if (code === "KeyV") this.viewJustPressed = true;
      if (code === "KeyH") this.healJustPressed = true;
      if (code === "KeyF") {
        this.attackJustPressed = true;
        this.attackHeld = true;
      }
      if (code.startsWith("Digit")) {
        const n = Number(code.slice(5));
        if (n >= 1 && n <= 7) this.weaponSlotJustPressed = n - 1;
      }
    }
    this.keys.add(code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    if (e.code === "KeyF") this.attackHeld = false;
  };

  private onMouseDown = (e: MouseEvent) => {
    if (!this.active || e.target !== this.el) return;
    if (e.button === 0) {
      if (this.pointerLocked) {
        this.attackJustPressed = true;
        this.attackHeld = true;
      } else {
        this.dragging = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        // Request pointer lock on canvas click for silky AAA camera
        this.el?.requestPointerLock?.();
      }
    } else if (e.button === 2) {
      this.altJustPressed = true;
      this.dodgeJustPressed = true;
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) {
      this.dragging = false;
      this.attackHeld = false;
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    if (!this.active) return;
    if (this.pointerLocked) {
      this.lookDx += e.movementX;
      this.lookDy += e.movementY;
    } else if (this.dragging) {
      this.lookDx += e.clientX - this.lastX;
      this.lookDy += e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    }
  };

  private onWheel = (e: WheelEvent) => {
    if (!this.active || !this.pointerLocked) return;
    this.wheelDelta += Math.sign(e.deltaY);
  };

  private onContext = (e: MouseEvent) => {
    if (e.target === this.el) e.preventDefault();
  };

  private onLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.el;
    if (!this.pointerLocked) this.attackHeld = false;
  };

  private onBlur = () => {
    this.keys.clear();
    this.attackHeld = false;
    this.dragging = false;
  };

  attach(el: HTMLElement) {
    this.el = el;
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    el.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("mousemove", this.onMouseMove);
    el.addEventListener("wheel", this.onWheel, { passive: true });
    el.addEventListener("contextmenu", this.onContext);
    document.addEventListener("pointerlockchange", this.onLockChange);
    window.addEventListener("blur", this.onBlur);
  }

  setActive(active: boolean) {
    this.active = active;
    if (!active) {
      this.keys.clear();
      this.attackHeld = false;
      this.dragging = false;
      if (this.pointerLocked) document.exitPointerLock?.();
    }
  }

  releasePointer() {
    if (document.pointerLockElement) document.exitPointerLock?.();
  }

  consume() {
    this.lookDx = 0;
    this.lookDy = 0;
    this.wheelDelta = 0;
    this.attackJustPressed = false;
    this.altJustPressed = false;
    this.interactJustPressed = false;
    this.jumpJustPressed = false;
    this.surgeJustPressed = false;
    this.ultimateJustPressed = false;
    this.spiritJustPressed = false;
    this.dodgeJustPressed = false;
    this.viewJustPressed = false;
    this.healJustPressed = false;
    this.weaponSlotJustPressed = null;
  }

  detach() {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    this.el?.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("mousemove", this.onMouseMove);
    this.el?.removeEventListener("wheel", this.onWheel);
    this.el?.removeEventListener("contextmenu", this.onContext);
    document.removeEventListener("pointerlockchange", this.onLockChange);
    window.removeEventListener("blur", this.onBlur);
    this.el = null;
  }
}
