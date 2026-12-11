import type { ReactiveController, ReactiveControllerHost } from "lit";

import { getRoute, onNavigationChange } from ".";

export class NavigationController implements ReactiveController {
  constructor(public host: ReactiveControllerHost) {
    this.host.addController(this);
  }

  get route() {
    return getRoute();
  }

  _listener: (() => void) | undefined = undefined;

  async hostConnected() {
    this._listener = onNavigationChange((url) => {
      this.host.requestUpdate();
    });
  }

  hostDisconnected() {
    this._listener?.();
  }
}
