import { styles as typescaleStyles } from "@material/web/typography/md-typescale-styles.js";
import { css, html, LitElement } from "lit";
import { customElement, state } from "lit/decorators.js";

import { ConnectionController } from "@/flow/connection-controller";
import { openPhotoPicker } from "@/google/picker";
import { back, navigate, Route } from "@/navigation";
import { NavigationController } from "@/navigation/navigation-controller";
import { StoreController } from "@/store/store-controller";

import "@material/web/button/filled-button.js";
import "@material/web/divider/divider.js";
import "@material/web/fab/fab.js";
import "@material/web/icon/icon.js";
import "@material/web/iconbutton/icon-button.js";
import "@material/web/labs/card/elevated-card.js";
import "@material/web/ripple/ripple.js";

import "./google/google-auth-button";
import "./pair/pair-sheet";
import "./photos/album-list";
import "./settings/settings-list";

@customElement("app-root")
export class AppRoot extends LitElement {
  private connection = new ConnectionController(this);
  private navigation = new NavigationController(this);
  private keys = new StoreController<string[]>(this, "keys", []);
  @state() private _pickerError = "";
  @state() private _creatingAlbum = false;

  connectedCallback(): void {
    super.connectedCallback();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
  }

  private async _createAlbum(): Promise<void> {
    if (this._creatingAlbum) return;
    this._creatingAlbum = true;
    this._pickerError = "";
    try {
      await openPhotoPicker();
    } catch (error) {
      console.error("Failed to create album", error);
      this._pickerError =
        error instanceof Error ? error.message : "Failed to open photo picker";
    } finally {
      this._creatingAlbum = false;
    }
  }

  protected render() {
    return html`
      <main>
        <header class="topbar">
          ${
            this.navigation.route === Route.HOME
              ? html`<span class="brand-icon">▧</span><span>Frame</span>`
              : html`<md-icon-button @click=${() => back()}
                  ><md-icon>arrow_back</md-icon></md-icon-button
                >`
          }
        </header>
        ${
          this.navigation.route === Route.DEVICE
            ? html`<section class="frame-view">
                <h1>Frame settings</h1>
                ${
                  this.connection.deviceConnected
                    ? html` <div class="actions">
                          <google-auth-button></google-auth-button>
                          <md-filled-button
                            ?disabled=${this._creatingAlbum}
                            @click=${this._createAlbum}
                            ><md-icon slot="icon">new_window</md-icon>New
                            album</md-filled-button
                          >
                        </div>
                        ${
                          this._pickerError
                            ? html`<p class="error" role="status">
                                ${this._pickerError}
                              </p>`
                            : ""
                        }
                        <h2>Albums</h2>
                        <album-list></album-list>
                        <md-divider></md-divider>
                        <h2>Settings</h2>
                        <settings-list></settings-list>`
                    : html`<div class="empty-card">
                        <md-icon>sync</md-icon>
                        <h2>Connecting to your Frame</h2>
                        <p>
                          Make sure it is powered on and connected to Wi-Fi.
                        </p>
                      </div>`
                }
              </section>`
            : html`<section class="home">
                ${
                  this.keys.value.length
                    ? html`<div class="frame-list">
                        <h2>Your frames</h2>
                        ${this.keys.value.map(
                          (key) =>
                            html` <md-elevated-card
                              class="frame-tile"
                              @click=${() =>
                                navigate({
                                  pathname: "/",
                                  search: {
                                    key,
                                  },
                                })}
                            >
                              <span class="frame-glyph"
                                ><md-icon>photo_frame</md-icon></span
                              >
                              <span class="frame-info"
                                ><strong>Frame</strong
                                ><small>•••• ${key.slice(-6)}</small></span
                              >
                              <md-icon class="chevron">chevron_right</md-icon>
                              <md-ripple></md-ripple>
                            </md-elevated-card>`,
                        )}
                      </div>`
                    : html`<div class="no-frames">
                        <span class="frame-art"
                          ><md-icon>photo_frame</md-icon></span
                        >
                        <h2>No frames paired yet</h2>
                        <p>Add a frame to get started.</p>
                      </div>`
                }
                <md-fab
                  class="add-frame"
                  aria-label="Add a frame"
                  @click=${() =>
                    navigate({
                      pathname: "/pair",
                    })}
                >
                  <md-icon slot="icon">add</md-icon>
                </md-fab>
              </section>`
        }
      </main>
      ${
        this.navigation.route === Route.PAIR
          ? html`<div
              class="scrim"
              @click=${() =>
                navigate({
                  pathname: "/",
                })}
            >
              <section
                class="sheet"
                role="dialog"
                aria-modal="true"
                aria-label="Pair a frame"
                @click=${(e: Event) => e.stopPropagation()}
              >
                <button
                  class="close-sheet"
                  aria-label="Close"
                  @click=${() =>
                    navigate({
                      pathname: "/",
                    })}
                >
                  <md-icon>close</md-icon>
                </button>
                <div class="handle"></div>
                <pair-sheet></pair-sheet>
              </section>
            </div>`
          : ""
      }
    `;
  }

  static styles = [
    typescaleStyles,
    css`
      :host {
        display: block;
        min-height: 100%;
        color: var(--md-sys-color-on-surface, #1c1b1f);
      }
      main {
        max-width: 760px;
        min-height: 100dvh;
        margin: auto;
        padding: 0 24px 96px;
        box-sizing: border-box;
      }
      .topbar {
        height: 72px;
        display: flex;
        align-items: center;
        gap: 12px;
        font-weight: 600;
        letter-spacing: 0.02em;
      }
      .brand-icon {
        width: 34px;
        height: 34px;
        display: grid;
        place-items: center;
        border-radius: 12px;
        background: var(--md-sys-color-primary-container, #eaddff);
        color: var(--md-sys-color-on-primary-container, #21005d);
        font-size: 24px;
      }
      .home {
        padding-top: 48px;
      }
      .welcome {
        max-width: 560px;
      }
      .eyebrow {
        margin: 0 0 12px;
        color: var(--md-sys-color-primary, #6750a4);
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.12em;
      }
      h1 {
        font-size: clamp(40px, 8vw, 64px);
        font-weight: 400;
        line-height: 1.06;
        letter-spacing: -0.04em;
        margin: 0;
      }
      .welcome > p:last-child {
        max-width: 40ch;
        color: var(--md-sys-color-on-surface-variant, #49454f);
        font-size: 17px;
        line-height: 1.5;
        margin: 20px 0 0;
      }
      .no-frames {
        text-align: center;
        max-width: 360px;
        margin: 64px auto 36px;
      }
      .frame-art {
        width: 96px;
        height: 96px;
        display: grid;
        place-items: center;
        margin: auto auto 24px;
        border-radius: 32px;
        background: var(--md-sys-color-secondary-container, #e8def8);
        color: var(--md-sys-color-on-secondary-container, #1d192b);
      }
      .frame-art md-icon {
        --md-icon-size: 48px;
      }
      .no-frames h2 {
        font-size: 22px;
        font-weight: 500;
        margin: 0 0 8px;
      }
      .no-frames p {
        color: var(--md-sys-color-on-surface-variant, #49454f);
        line-height: 1.5;
        margin: 0;
      }
      .add-frame {
        position: fixed;
        right: 24px;
        bottom: 24px;
        z-index: 2;
      }
      .frame-list {
        margin: 48px 0 28px;
        display: grid;
        gap: 12px;
      }
      .frame-list h2 {
        font-size: 20px;
        font-weight: 500;
        margin: 0 0 4px;
      }
      .frame-tile {
        cursor: pointer;
        padding: 16px;
        display: flex;
        flex-direction: row;
        align-items: center;
        gap: 16px;
        border-radius: 20px;
        -webkit-tap-highlight-color: transparent;
      }
      .frame-glyph {
        width: 48px;
        height: 48px;
        border-radius: 16px;
        display: grid;
        place-items: center;
        background: var(--md-sys-color-secondary-container, #e8def8);
        color: var(--md-sys-color-on-secondary-container, #1d192b);
      }
      .frame-info {
        flex: 1;
        display: grid;
        gap: 4px;
      }
      .frame-info small {
        color: var(--md-sys-color-on-surface-variant, #49454f);
      }
      .chevron {
        color: var(--md-sys-color-on-surface-variant, #49454f);
      }
      .frame-view {
        padding-top: 40px;
      }
      .frame-heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 24px;
        gap: 16px;
      }
      .frame-heading h1 {
        font-size: 36px;
      }
      .settings-card {
        padding: 24px;
        border-radius: 28px;
      }
      .settings-card h2 {
        font-size: 22px;
        font-weight: 500;
        margin: 24px 0 16px;
      }
      .settings-card h2:first-child {
        margin-top: 0;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        gap: 12px;
      }
      .error {
        color: var(--md-sys-color-error, #ba1a1a);
        margin: 12px 0 0;
        font-size: 14px;
      }
      .empty-card {
        text-align: center;
        margin: 72px auto;
        padding: 32px;
        max-width: 400px;
        border-radius: 28px;
        background: var(--md-sys-color-surface-container, #f3f0f7);
      }
      .empty-card md-icon {
        font-size: 32px;
        color: var(--md-sys-color-primary, #6750a4);
      }
      .empty-card p {
        color: var(--md-sys-color-on-surface-variant, #49454f);
      }
      .scrim {
        position: fixed;
        inset: 0;
        z-index: 10;
        background: #17151dcc;
        display: flex;
        align-items: flex-end;
        justify-content: center;
      }
      .sheet {
        width: min(100%, 720px);
        max-height: min(90dvh, 820px);
        overflow: auto;
        position: relative;
        box-sizing: border-box;
        border-radius: 28px 28px 0 0;
        background: var(--md-sys-color-surface-container-low, #f7f2fa);
        padding: 16px 24px max(28px, env(safe-area-inset-bottom));
        box-shadow: 0 -8px 32px #0002;
      }
      .handle {
        width: 32px;
        height: 4px;
        border-radius: 10px;
        background: var(--md-sys-color-outline-variant, #c9c5d0);
        margin: 0 auto 12px;
      }
      .close-sheet {
        position: absolute;
        right: 16px;
        top: 16px;
        width: 40px;
        height: 40px;
        border: 0;
        border-radius: 50%;
        background: transparent;
        color: inherit;
        display: grid;
        place-items: center;
        cursor: pointer;
      }
      .home-fab {
        position: fixed;
        left: 24px;
        bottom: 24px;
        z-index: 2;
      }
      @media (min-width: 700px) {
        .scrim {
          align-items: center;
          padding: 24px;
          box-sizing: border-box;
        }
        .sheet {
          border-radius: 28px;
          max-height: 90dvh;
        }
      }
    `,
  ];
}

declare global {
  interface HTMLElementTagNameMap {
    "app-root": AppRoot;
  }
}
