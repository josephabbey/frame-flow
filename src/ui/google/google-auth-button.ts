import { css, html, LitElement } from "lit";
import { customElement, state } from "lit/decorators.js";

import { FLOW_CLIENT, FLOW_KEY } from "@/flow";
import { GOOGLE_CLIENT_ID, GOOGLE_REDIRECT_URI } from "@/google";
import { navigateToExternalUrl } from "@/navigation";
import { assert } from "@/utils";

import "@material/web/button/filled-button.js";
import "@material/web/icon/icon.js";

@customElement("google-auth-button")
export class GoogleAuthButton extends LitElement {
  @state() private _error = "";
  @state() private _loading = false;

  private async _authenticate() {
    if (this._loading) return;
    this._loading = true;
    this._error = "";
    try {
      const response = await FLOW_CLIENT.sendMessageRequest(
        "google.account.authorization_url",
      );
      if (typeof response !== "object" || response === null) {
        throw new Error("Invalid Google authorization response");
      }
      const urlValue = Reflect.get(response, "url");
      if (typeof urlValue !== "string") {
        throw new Error("Invalid Google authorization response");
      }
      const url = new URL(
        urlValue
          .replace("__CLIENT_ID", GOOGLE_CLIENT_ID)
          .replace("__REDIRECT_URI", GOOGLE_REDIRECT_URI),
      );
      assert(FLOW_KEY !== null, "Missing flow key");
      url.searchParams.set("state", FLOW_KEY);
      navigateToExternalUrl(url);
    } catch (error) {
      console.error("Failed to start Google authentication", error);
      this._error =
        error instanceof Error
          ? error.message
          : "Failed to connect Google account";
    } finally {
      this._loading = false;
    }
  }

  render() {
    return html`<div class="auth-button">
      <md-filled-button ?disabled=${this._loading} @click=${this._authenticate}>
        <md-icon slot="icon">home_app_logo</md-icon>
        Connect Google
      </md-filled-button>
      ${this._error ? html`<p class="error" role="status">${this._error}</p>` : ""}
    </div>`;
  }

  static styles = css`
    .auth-button {
      display: inline-flex;
      flex-direction: column;
      gap: 8px;
    }
    .error {
      color: var(--md-sys-color-error, #ba1a1a);
      margin: 0;
      font-size: 14px;
    }
  `;
}

declare global {
  interface HTMLElementTagNameMap {
    "google-auth-button": GoogleAuthButton;
  }
}
