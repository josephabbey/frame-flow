/** BLE Wi-Fi provisioning rendered directly inside the app's pairing sheet. */

import type { ImprovBluetoothWifiNetwork } from "@improv-wifi/ble-sdk/dist/ble.js";
import { ImprovBluetoothLE } from "@improv-wifi/ble-sdk/dist/ble.js";
import {
  hasGetWifiNetworksCapability,
  IMPROV_BLE_SERVICE,
  ImprovCurrentState,
} from "@improv-wifi/ble-sdk/dist/const.js";
import { styles as typescaleStyles } from "@material/web/typography/md-typescale-styles.js";
import { css, html, LitElement } from "lit";
import { customElement, state } from "lit/decorators.js";

import { navigate } from "@/navigation";

import "@material/web/button/filled-button.js";
import "@material/web/button/outlined-button.js";
import "@material/web/icon/icon.js";
import "@material/web/progress/linear-progress.js";
import "@material/web/textfield/outlined-text-field.js";

type PairingPhase =
  | "search"
  | "connecting"
  | "authorization"
  | "wifi"
  | "provisioning"
  | "provisioned"
  | "error";
type BluetoothDeviceHandle = ConstructorParameters<typeof ImprovBluetoothLE>[0];
interface BluetoothChooser {
  requestDevice(options: {
    filters: Array<{ services: string[] }>;
  }): Promise<BluetoothDeviceHandle>;
}

@customElement("pair-sheet")
export class PairSheet extends LitElement {
  @state() private phase: PairingPhase = "search";
  @state() private scanError = "";
  @state() private error = "";
  @state() private wifiNetworks: ImprovBluetoothWifiNetwork[] = [];
  @state() private ssid = "";
  @state() private password = "";
  @state() private scanning = false;
  private client?: ImprovBluetoothLE;
  private stream?: MediaStream;
  private scanTimer?: number;
  private video?: HTMLVideoElement;

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopScanner();
    this.client?.close();
  }

  private async connectToFrame(): Promise<void> {
    this.phase = "connecting";
    this.error = "";
    try {
      const bluetooth = (
        navigator as Navigator & { bluetooth?: BluetoothChooser }
      ).bluetooth;
      if (!bluetooth)
        throw new Error(
          "Bluetooth setup needs Chrome or Edge on Android or desktop.",
        );
      const device = await bluetooth.requestDevice({
        filters: [{ services: [IMPROV_BLE_SERVICE] }],
      });
      const client = new ImprovBluetoothLE(device, console);
      this.client = client;
      client.addEventListener("state-changed", () => this.readDeviceState());
      client.addEventListener("error-changed", () => {
        if (client.errorState !== 0) {
          this.phase = "wifi";
          this.error =
            client.errorState === 3
              ? "The Frame could not connect to that Wi-Fi network. Check the password and try again."
              : `The Frame reported a setup error (${client.errorState}).`;
        }
      });
      client.addEventListener("disconnect", () => {
        if (this.phase !== "provisioned") {
          this.phase = "error";
          this.error =
            "The Frame disconnected during setup. Try connecting again.";
        }
      });
      await client.initialize();
      if (client.currentState !== undefined) this.readDeviceState();
      this.wifiNetworks = client.wifiNetworks;
      if (this.wifiNetworks.length) this.ssid = this.wifiNetworks[0].ssid;
    } catch (error) {
      this.phase = "error";
      this.error =
        error instanceof Error
          ? error.message
          : "Could not connect to the Frame.";
    }
  }

  private readDeviceState(): void {
    const state = this.client?.currentState;
    if (state === ImprovCurrentState.AUTHORIZATION_REQUIRED)
      this.phase = "authorization";
    if (state === ImprovCurrentState.AUTHORIZED) {
      this.phase = "wifi";
      if (this.client) this.wifiNetworks = this.client.wifiNetworks;
    }
    if (state === ImprovCurrentState.PROVISIONING) this.phase = "provisioning";
    if (state === ImprovCurrentState.PROVISIONED) this.phase = "provisioned";
  }

  private async refreshNetworks(): Promise<void> {
    if (!this.client || !hasGetWifiNetworksCapability(this.client.capabilities))
      return;
    this.error = "";
    try {
      await this.client.scanWifiNetworks();
      this.wifiNetworks = this.client.wifiNetworks;
      if (!this.ssid && this.wifiNetworks.length)
        this.ssid = this.wifiNetworks[0].ssid;
    } catch (error) {
      this.error =
        error instanceof Error
          ? error.message
          : "Could not scan for Wi-Fi networks.";
    }
  }

  private async provision(): Promise<void> {
    if (!this.client || !this.ssid.trim()) {
      this.error = "Enter the name of your Wi-Fi network.";
      return;
    }
    this.error = "";
    this.phase = "provisioning";
    const next = await this.client.provision(this.ssid.trim(), this.password);
    if (next !== undefined) {
      const nextUrl = new URL(next);
      const key = nextUrl?.searchParams.get("key");
      if (key) {
        navigate({
          pathname: "/",
          search: {
            key,
          },
        });
      }
    }
    this.readDeviceState();
  }

  private async startScanner(): Promise<void> {
    this.scanError = "";
    const detectorConstructor = window.BarcodeDetector;
    if (!navigator.mediaDevices?.getUserMedia || !detectorConstructor) {
      this.scanError =
        "QR scanning needs a recent Chrome or Edge browser with camera access.";
      return;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      this.scanning = true;
      await this.updateComplete;
      this.video = this.renderRoot.querySelector("video") ?? undefined;
      if (!this.video) throw new Error("Camera preview could not start");
      this.video.srcObject = this.stream;
      await this.video.play();
      const detector = new detectorConstructor({ formats: ["qr_code"] });
      const scan = async () => {
        if (!this.scanning || !this.video) return;
        try {
          const [result] = await detector.detect(this.video);
          const resultUrl = result && new URL(result.rawValue);
          const key = resultUrl?.searchParams.get("key");
          if (key) {
            navigate({
              pathname: "/",
              search: {
                key,
              },
            });
            this.stopScanner();
            return;
          }
        } catch {
          /* Continue scanning while the camera settles. */
        }
        this.scanTimer = window.setTimeout(scan, 300);
      };
      void scan();
    } catch (error) {
      this.scanError =
        error instanceof Error ? error.message : "Could not open the camera.";
      this.stopScanner();
    }
  }

  private stopScanner(): void {
    this.scanning = false;
    if (this.scanTimer) window.clearTimeout(this.scanTimer);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = undefined;
    this.video = undefined;
  }

  private fieldValue(event: Event): string {
    return (event.currentTarget as HTMLInputElement).value;
  }

  protected render() {
    const stepTwo = this.phase === "provisioned";
    const headings: Record<PairingPhase, string> = {
      search: "Connect your Frame to Wi-Fi",
      connecting: "Connecting to your Frame",
      authorization: "Authorize your Frame",
      wifi: "Choose a Wi-Fi network",
      provisioning: "Connecting to Wi-Fi",
      provisioned: "Scan your Frame’s QR code",
      error: "Couldn’t connect to your Frame",
    };
    return html`
      <div class="content">
        <span class="step-icon"
          ><md-icon>${stepTwo ? "qr_code_scanner" : "wifi"}</md-icon></span
        >
        <p class="eyebrow">${stepTwo ? "STEP 2 OF 2" : "STEP 1 OF 2"}</p>
        <h1 class="md-typescale-headline-medium">${headings[this.phase]}</h1>
        ${
          this.phase === "search"
            ? html`
                <p class="description">
                  Power on your Frame. It will appear over Bluetooth while it is
                  not connected to Wi-Fi.
                </p>
                <md-filled-button @click=${this.connectToFrame}
                  ><md-icon slot="icon">bluetooth_searching</md-icon>Find nearby
                  Frame</md-filled-button
                >
              `
            : ""
        }
        ${
          this.phase === "connecting" || this.phase === "provisioning"
            ? html`
                <md-linear-progress indeterminate></md-linear-progress>
                <p class="description">
                  Keep the Frame nearby while it connects.
                </p>
              `
            : ""
        }
        ${
          this.phase === "authorization"
            ? html`
                <p class="description">
                  Press the authorize button on your Frame, then continue here.
                </p>
                <md-linear-progress indeterminate></md-linear-progress>
              `
            : ""
        }
        ${
          this.phase === "wifi"
            ? html`
                <p class="description">
                  Select a network and enter its password.
                </p>
                ${
                  this.wifiNetworks.length
                    ? html`<div class="networks">
                        ${this.wifiNetworks.map(
                          (network) =>
                            html` <md-outlined-button
                              class=${this.ssid === network.ssid ? "selected" : ""}
                              @click=${() => (this.ssid = network.ssid)}
                            >
                              <md-icon slot="icon"
                                >${network.rssi > -65 ? "wifi" : "wifi_2_bar"}</md-icon
                              >${network.ssid}
                            </md-outlined-button>`,
                        )}
                        <md-outlined-button @click=${this.refreshNetworks}
                          ><md-icon slot="icon">refresh</md-icon>Refresh
                          networks</md-outlined-button
                        >
                      </div>`
                    : ""
                }
                <md-outlined-text-field
                  label="Wi-Fi network name"
                  .value=${this.ssid}
                  @input=${(e: Event) => (this.ssid = this.fieldValue(e))}
                ></md-outlined-text-field>
                <md-outlined-text-field
                  label="Wi-Fi password"
                  type="password"
                  .value=${this.password}
                  @input=${(e: Event) => (this.password = this.fieldValue(e))}
                ></md-outlined-text-field>
                <md-filled-button @click=${this.provision}
                  >Connect to Wi-Fi</md-filled-button
                >
              `
            : ""
        }
        ${
          this.phase === "provisioned"
            ? html`
                <p class="description">
                  Wi-Fi is set up. Scan the QR code displayed by your Frame to
                  save it and finish pairing.
                </p>
                ${
                  this.scanning
                    ? html`<div class="camera">
                        <video playsinline muted></video
                        ><span class="scan-mark"></span>
                      </div>`
                    : html`
                        <div class="qr-illustration">
                          <md-icon>qr_code_2</md-icon>
                        </div>
                        <md-filled-button @click=${this.startScanner}
                          ><md-icon slot="icon">photo_camera</md-icon>Scan QR
                          code</md-filled-button
                        >
                      `
                }
                ${this.scanning ? html`<md-outlined-button @click=${this.stopScanner}>Stop scanning</md-outlined-button>` : ""}
                ${this.scanError ? html`<p class="error" role="status">${this.scanError}</p>` : ""}
              `
            : ""
        }
        ${
          this.phase === "error"
            ? html`
                <p class="error" role="status">${this.error}</p>
                <md-filled-button @click=${this.connectToFrame}
                  >Try again</md-filled-button
                >
              `
            : ""
        }
        ${this.error && this.phase !== "error" ? html`<p class="error" role="status">${this.error}</p>` : ""}
        <p class="footnote">
          Your frame key is saved in this browser so you can reconnect later.
        </p>
      </div>
    `;
  }

  static styles = [
    typescaleStyles,
    css`
      :host {
        display: block;
        font-family: var(--md-ref-typeface-plain, Roboto, sans-serif);
      }
      .content {
        min-height: 450px;
        padding: 32px 8px 8px;
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: 16px;
      }
      .step-icon {
        width: 64px;
        height: 64px;
        display: grid;
        place-items: center;
        border-radius: 22px;
        background: var(--md-sys-color-primary-container, #eaddff);
        color: var(--md-sys-color-on-primary-container, #21005d);
      }
      .step-icon md-icon {
        --md-icon-size: 32px;
      }
      .eyebrow {
        margin: 8px 0 -12px;
        color: var(--md-sys-color-primary, #6750a4);
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.12em;
      }
      h1 {
        max-width: 18ch;
        margin: 0;
        font-weight: 400;
      }
      .description {
        max-width: 42ch;
        margin: 0 0 8px;
        color: var(--md-sys-color-on-surface-variant, #49454f);
        line-height: 1.5;
      }
      md-linear-progress,
      md-outlined-text-field {
        width: min(100%, 420px);
      }
      .networks {
        width: min(100%, 420px);
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 8px;
      }
      .networks .selected {
        --md-outlined-button-outline-color: var(
          --md-sys-color-primary,
          #6750a4
        );
        --md-outlined-button-label-text-color: var(
          --md-sys-color-primary,
          #6750a4
        );
      }
      .footnote {
        font-size: 12px;
        color: var(--md-sys-color-on-surface-variant, #49454f);
        margin: 4px 0 0;
      }
      .qr-illustration {
        width: 112px;
        height: 112px;
        border-radius: 28px;
        background: var(--md-sys-color-surface-container-high, #ece6f0);
        display: grid;
        place-items: center;
        color: var(--md-sys-color-primary, #6750a4);
      }
      .qr-illustration md-icon {
        --md-icon-size: 64px;
      }
      .camera {
        width: min(100%, 400px);
        aspect-ratio: 4/3;
        border-radius: 24px;
        overflow: hidden;
        position: relative;
        background: #111;
      }
      video {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .scan-mark {
        position: absolute;
        inset: 18% 20%;
        border: 3px solid white;
        border-radius: 20px;
        box-shadow: 0 0 0 999px #0004;
      }
      .error {
        color: var(--md-sys-color-error, #ba1a1a);
        margin: 0;
        font-size: 14px;
      }
      @media (max-width: 500px) {
        .content {
          min-height: 400px;
          padding-top: 28px;
        }
      }
    `,
  ];
}

declare global {
  interface HTMLElementTagNameMap {
    "pair-sheet": PairSheet;
  }
}
