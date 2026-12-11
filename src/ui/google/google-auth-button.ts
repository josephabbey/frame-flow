import { css, html, LitElement } from "lit";
import { customElement } from "lit/decorators.js";

import { FLOW_CLIENT, FLOW_KEY } from "@/flow";
import { GOOGLE_CLIENT_ID, GOOGLE_REDIRECT_URI } from "@/google";
import { navigateToExternalUrl } from "@/navigation";
import { assert } from "@/utils";

import "@material/web/button/filled-button.js";
import "@material/web/icon/icon.js";

async function authenticate() {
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
  assert(FLOW_KEY !== null);
  url.searchParams.set("state", FLOW_KEY);
  navigateToExternalUrl(url);
}

@customElement("google-auth-button")
export class GoogleAuthButton extends LitElement {
  render() {
    return html`<md-filled-button @click=${authenticate}>
      <md-icon slot="icon">home_app_logo</md-icon>
      Connect Google
    </md-filled-button>`;
  }

  static styles = css``;
}

declare global {
  interface HTMLElementTagNameMap {
    "google-auth-button": GoogleAuthButton;
  }
}
