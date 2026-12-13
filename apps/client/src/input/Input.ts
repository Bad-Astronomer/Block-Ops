/**
 * Keyboard + mouse input with pointer lock.
 * Uses `KeyboardEvent.code` so bindings are layout independent (WASD stays WASD on AZERTY).
 * Mouse deltas are accumulated between frames and consumed by the camera every render frame.
 */
export class Input {
  readonly keys = new Set<string>();
  /** Keys pressed since last `consumePressed()` — for edge-triggered actions. */
  private pressed = new Set<string>();
  /** Accumulated wheel steps (+1 = scrolled down) since last consumeWheel(). */
  private wheel = 0;
  mouseDX = 0;
  mouseDY = 0;
  fire = false;
  ads = false;
  locked = false;
  onLockChange: (locked: boolean) => void = () => {};

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (!this.locked) return;
      if (['Space', 'Tab', 'KeyR', 'F3', 'F6'].includes(e.code) || e.ctrlKey) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.reset());

    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    document.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) this.fire = true;
      if (e.button === 2) this.ads = true;
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.fire = false;
      if (e.button === 2) this.ads = false;
    });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener(
      'wheel',
      (e) => {
        if (this.locked && e.deltaY !== 0) this.wheel += Math.sign(e.deltaY);
      },
      { passive: true },
    );

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) this.reset();
      this.onLockChange(this.locked);
    });
  }

  /** Request pointer lock with raw (unaccelerated) mouse input where supported (Chrome/Edge). */
  async lock(): Promise<void> {
    try {
      // `unadjustedMovement` disables OS mouse acceleration — important for consistent aim.
      await (this.canvas.requestPointerLock as (o?: object) => Promise<void>)({ unadjustedMovement: true });
    } catch {
      try {
        await this.canvas.requestPointerLock();
      } catch {
        /* user dismissed or browser refused */
      }
    }
  }

  down(code: string): boolean {
    return this.keys.has(code);
  }

  consumePressed(code: string): boolean {
    return this.pressed.delete(code);
  }

  clearPressed(): void {
    this.pressed.clear();
  }

  consumeWheel(): number {
    const w = this.wheel;
    this.wheel = 0;
    return w;
  }

  consumeMouse(): [number, number] {
    const d: [number, number] = [this.mouseDX, this.mouseDY];
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }

  private reset() {
    this.keys.clear();
    this.pressed.clear();
    this.fire = false;
    this.ads = false;
    this.mouseDX = 0;
    this.mouseDY = 0;
  }
}
