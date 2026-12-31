import type { VehicleControlInput } from '../physics/vehiclePhysics';

export interface InputCallbacks {
  onOverdriveTap?: (nowMs: number) => void;
  onPauseToggle?: () => void;
  onHornChange?: (active: boolean) => void;
  onPerfToggle?: () => void;
  onAIDebugToggle?: () => void;
  onMotionDebugToggle?: () => void;
  onAnyInteraction?: () => void;
}

export class InputManager {
  private keys = new Set<string>();
  private touchState = {
    gas: false,
    brake: false,
    left: false,
    right: false,
    handbrake: false,
    horn: false,
  };
  private hornActive = false;
  private callbacks: InputCallbacks = {};
  private enabled = false;
  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundBlur: () => void;

  constructor(callbacks?: InputCallbacks) {
    if (callbacks) this.callbacks = callbacks;

    this.boundKeyDown = (e: KeyboardEvent) => {
      // Ignore keyboard when typing in inputs
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      this.callbacks.onAnyInteraction?.();

      const code = e.code;
      if (
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'Space'
      ) {
        e.preventDefault();
      }

      if (code === 'Escape' && !e.repeat) {
        this.callbacks.onPauseToggle?.();
        return;
      }

      if (code === 'KeyH' && !e.repeat && this.enabled) {
        this.keys.add(code);
        this.syncHornState();
        return;
      }

      if (code === 'KeyP' && !e.repeat) {
        this.callbacks.onPerfToggle?.();
        return;
      }

      if (code === 'KeyO' && !e.repeat) {
        this.callbacks.onAIDebugToggle?.();
        return;
      }

      if (code === 'KeyB' && !e.repeat) {
        this.callbacks.onMotionDebugToggle?.();
        return;
      }

      if (code === 'Space' && !e.repeat && this.enabled) {
        this.callbacks.onOverdriveTap?.(performance.now());
      }

      this.keys.add(code);
    };

    this.boundKeyUp = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyH') {
        this.syncHornState();
      }
    };

    this.boundBlur = () => {
      this.clearAll();
    };

    window.addEventListener('keydown', this.boundKeyDown, { passive: false });
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundBlur);
  }

  public setCallbacks(callbacks: InputCallbacks): void {
    this.callbacks = callbacks;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clearAll();
  }

  public setTouchControl(
    control: 'gas' | 'brake' | 'left' | 'right' | 'handbrake' | 'horn',
    pressed: boolean
  ): void {
    this.callbacks.onAnyInteraction?.();
    this.touchState[control] = pressed;
    if (control === 'horn') {
      this.syncHornState();
    }
  }

  private syncHornState(): void {
    const next = this.enabled && (this.keys.has('KeyH') || this.touchState.horn);
    if (next !== this.hornActive) {
      this.hornActive = next;
      this.callbacks.onHornChange?.(next);
    }
  }

  public triggerOverdriveTap(): void {
    this.callbacks.onAnyInteraction?.();
    if (this.enabled) {
      this.callbacks.onOverdriveTap?.(performance.now());
    }
  }

  public clearAll(): void {
    this.keys.clear();
    this.touchState.gas = false;
    this.touchState.brake = false;
    this.touchState.left = false;
    this.touchState.right = false;
    this.touchState.handbrake = false;
    this.touchState.horn = false;
    this.syncHornState();
  }

  public getVehicleInput(): VehicleControlInput {
    if (!this.enabled) {
      return { throttle: 0, brake: 0, steer: 0, handbrake: false };
    }

    const gas = this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchState.gas;
    const brake = this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touchState.brake;
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchState.left;
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchState.right;
    const handbrake =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchState.handbrake;

    return {
      throttle: gas ? 1 : 0,
      brake: brake ? 1 : 0,
      steer: (right ? 1 : 0) - (left ? 1 : 0),
      handbrake,
    };
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('blur', this.boundBlur);
  }
}
