import { Task } from "@lit/task";
import { css, html, LitElement } from "lit";
import { customElement, state } from "lit/decorators.js";
import { map } from "lit/directives/map.js";

import { FLOW_CLIENT } from "../../flow";
import { openPhotoPicker } from "../../google/picker";

import "@material/web/labs/card/elevated-card";
import "@material/web/progress/linear-progress";

export interface Album {
  id: string;
  title: string;
  cover_photo_url: string;
}

interface ListAlbumsResponse {
  albums: Album[];
}

function isAlbum(value: unknown): value is Album {
  if (typeof value !== "object" || value === null) return false;
  const album = value as Record<string, unknown>;
  return (
    typeof album.id === "string" &&
    typeof album.title === "string" &&
    typeof album.cover_photo_url === "string"
  );
}

function isListAlbumsResponse(value: unknown): value is ListAlbumsResponse {
  if (typeof value !== "object" || value === null) return false;
  const response = value as Record<string, unknown>;
  return Array.isArray(response.albums) && response.albums.every(isAlbum);
}

@customElement("album-list")
export class AlbumList extends LitElement {
  @state() private _error = "";

  private _albums = new Task(this, {
    task: async () => {
      await FLOW_CLIENT.deviceConnected.wait();
      const response = await FLOW_CLIENT.sendMessageRequest(
        "data.photos.list_albums",
      );
      if (!isListAlbumsResponse(response)) {
        throw new Error("Invalid album list response");
      }
      return response.albums;
    },
    args: () => [],
  });

  async addToAlbum(albumId: string) {
    this._error = "";
    try {
      await openPhotoPicker(albumId);
    } catch (error) {
      console.error("Failed to open photo picker", error);
      this._error =
        error instanceof Error ? error.message : "Failed to open photo picker";
    }
  }

  render() {
    return html`
      ${this._albums.render({
        pending: () =>
          html`<md-linear-progress indeterminate></md-linear-progress>`,
        complete: (albums) => html`
          <div class="album-list">
            ${map(
              albums,
              ({ id, title, cover_photo_url }) =>
                html`<md-elevated-card
                  role="button"
                  @click=${() => this.addToAlbum(id)}
                >
                  <div
                    data-img="${cover_photo_url}"
                    style="background-image: url('${cover_photo_url}');"
                  >
                    ${title}
                  </div>
                </md-elevated-card>`,
            )}
          </div>
        `,
        error: (e) =>
          html`<p class="error" role="status">
            Error: ${e instanceof Error ? e.message : String(e)}
          </p>`,
      })}
      ${this._error ? html`<p class="error" role="status">${this._error}</p>` : ""}
    `;
  }

  static styles = css`
    .error {
      color: var(--md-sys-color-error, #ba1a1a);
      margin: 8px 0 0;
      font-size: 14px;
    }
    .album-list {
      display: flex;
      flex-direction: row;
      flex-wrap: nowrap;
      overflow-x: scroll;
      gap: 1em;

      > md-elevated-card {
        width: 10em;
        height: 10em;
        overflow: hidden;
        cursor: pointer;
        > div {
          /*background-image: url(attr(data-img));*/
          background-size: cover;

          width: 100%;
          height: 100%;
          padding: 0.5em;
          box-sizing: border-box;

          display: flex;
          align-items: flex-end;
          justify-content: center;

          color: white;
        }
      }
    }
  `;
}

declare global {
  interface HTMLElementTagNameMap {
    "album-list": AlbumList;
  }
}
