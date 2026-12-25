/** A touch camera has no lock target: the UI explicitly hands control back. */
export class CameraCapture {
  private active = false;

  constructor(private target: HTMLCanvasElement | null) {}

  get captured(): boolean {
    return this.target ? document.pointerLockElement === this.target : this.active;
  }

  release(): void {
    if (this.target && this.captured) document.exitPointerLock();
    this.active = false;
  }

  async capture(): Promise<boolean> {
    const canvas = this.target;
    if (!canvas) {
      this.active = true;
      return true;
    }
    if (this.captured) return true;
    if (!canvas.requestPointerLock) return false;
    // Older browsers return void and signal both outcomes with events only.
    const request = async (raw: boolean) => {
      const events = new AbortController();
      const changed = new Promise<void>(resolve => {
        const done = () => resolve();
        document.addEventListener('pointerlockchange', done, { signal: events.signal });
        document.addEventListener('pointerlockerror', done, { signal: events.signal });
      });
      try {
        await (canvas.requestPointerLock(raw ? { unadjustedMovement: true } : undefined) ?? changed);
        return this.captured;
      } finally {
        events.abort();
      }
    };
    try {
      return await request(true);
    } catch (error) {
      if (error instanceof TypeError || (error instanceof DOMException && error.name === 'NotSupportedError')) {
        return request(false).catch(() => false);
      }
      return false;
    }
  }
}
