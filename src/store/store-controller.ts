import type { ReactiveController, ReactiveControllerHost } from "lit";

export class StoreController<T> implements ReactiveController {
  constructor(
    private host: ReactiveControllerHost,
    public key: string,
    private defaultValue: T,
  ) {
    this.host.addController(this);
  }

  get value(): T {
    try {
      const item = window.localStorage.getItem(this.key);
      return item !== null ? (JSON.parse(item) as T) : this.defaultValue;
    } catch {
      return this.defaultValue;
    }
  }

  set value(newValue: T) {
    try {
      if (newValue === undefined || newValue === null) {
        window.localStorage.removeItem(this.key);
      } else {
        window.localStorage.setItem(this.key, JSON.stringify(newValue));
      }
      // Trigger update on the current host
      this.host.requestUpdate();
    } catch (e) {
      console.error(`Error saving key "${this.key}" to localStorage:`, e);
    }
  }

  hostConnected() {
    window.addEventListener("storage", this._handleStorageEvent);
  }

  hostDisconnected() {
    window.removeEventListener("storage", this._handleStorageEvent);
  }

  private _handleStorageEvent = (e: StorageEvent) => {
    if (e.key === this.key || e.key === null) {
      this.host.requestUpdate();
    }
  };
}
