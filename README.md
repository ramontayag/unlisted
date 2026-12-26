# Unlisted

Unlisted is an accountless, offline-first to-do list progressive web app (PWA) where a secret URL hash is both your shared room link and your end-to-end encryption key.

> **Status:** Architecture and protocol specification (pre-implementation).

## Why Unlisted

Shared checklists for groceries, trips, chores, or a shared toolbox usually require everyone to create an account, install a native app, or maintain a central database.

Unlisted removes accounts and central task databases:

- **No sign-up or login:** Opening the app creates a list immediately in your browser's local database.
- **The link is the key:** Sharing `https://unlisted.example/#<secret>` gives collaborators the room ID and encryption key. Browsers never send the `#<secret>` portion of a URL to the static web host.
- **Offline-first with conflict-free merging:** Every device reads and writes its local database first. Instead of overwriting the whole list on reconnect, devices record each task creation, title edit, and completion toggle separately and merge them automatically.
- **Direct browser-to-browser sync plus optional relay storage:** Two people with the app open online sync directly over WebRTC. Devices that can reach a Nostr relay — including a private relay inside a personal VPN — also get asynchronous store-and-forward sync when devices are not open at the same time, and automatically bridge edits from WebRTC-only collaborators.
- **One-tap sharing via QR, share sheet, or NFC sticker:** Collaborators join by opening a link, scanning a QR code, or tapping their phone against a passive NFC sticker stuck to a fridge or toolbox.

## How a shared list works

Suppose Maya runs a private relay on her home VPN (connected on her phone and laptop) and shares a grocery list at `https://unlisted.example/#k9x2-m4p8` (example secret) with Sam, who is not on Maya's VPN:

1. **Create and join:** Maya creates the list on her phone and writes the URL onto a passive NFC sticker on the fridge. Sam taps his unlocked phone to the sticker. His phone opens `https://unlisted.example/#k9x2-m4p8` in the browser, caches the app for offline use, reads `k9x2-m4p8` locally from the URL hash, and saves an empty list in Sam's local database.
2. **Edit offline without the VPN:** Sam walks into a store without internet. His browser tries Maya's private VPN relay, fails harmlessly because Sam is not on the VPN, and marks the relay unavailable. Sam adds `"Buy oat milk"` (example task). The app writes `"create task: Buy oat milk"` to Sam's local database and shows `"Saved on this device — waiting for peers"`.
3. **Sync directly when both phones are open:** Later, Sam and Maya both have the list open online. Their browsers exchange encrypted network addresses through a public signaling broker, open a direct encrypted WebRTC connection, and sync `"Buy oat milk"` straight from Sam's phone to Maya's phone. Both screens show `"1 peer connected"`.
4. **Bridge to the private relay for async sync:** Because Maya's phone is on her VPN, her browser automatically encrypts the merged list with `k9x2-m4p8` and publishes her device snapshot to her private VPN relay. Both Maya and Sam lock their phones. An hour later, while both phones remain asleep, Maya opens her laptop on the VPN. Her laptop downloads Maya's phone snapshot from the private relay, decrypts it locally, and shows `"Buy oat milk"`.

## Architecture

```text
[Static Host: HTML / CSS / JS / Service Worker]
  (serves static files; never receives tasks or URL #secret)

  Sam's Browser (No VPN)                   Maya's Phone (On VPN)                Maya's Laptop (On VPN)
  - IndexedDB                              - IndexedDB                          - IndexedDB
  - Yjs CRDT                               - Yjs CRDT                           - Yjs CRDT
  - WebRTC          <==== Direct P2P ====> - WebRTC                             - WebRTC
  - Nostr (offline)                        - Nostr (connected)                  - Nostr (connected)
                                                   |                                    ^
                                                   +---> [Private VPN Nostr Relay] -----+
                                                          (or optional public relays)
```

### Data model (`Yjs` + `IndexedDB`)

- Each list is a `Y.Doc` persisted locally through `y-indexeddb`. On startup, the app calls `navigator.storage.persist()` to protect local data from browser cache eviction.
- Tasks live in a root `Y.Map` keyed by task UUID. Each task is a nested `Y.Map` holding `title`, `completed`, `createdAt`, and `updatedAt`, allowing one peer to rename a task while another checks it off without losing either edit.
- A separate local index in `IndexedDB` remembers the `#secret` keys and titles of multiple lists on that device so a user can switch between lists offline.

### Cryptography (`HKDF` + `AES-256-GCM`)

Users never create, save, or see a Nostr keypair (`nsec` / `npub`). The URL `#secret` is the only credential in the system.

When a user creates a list, the browser generates 32 random bytes and encodes them into the URL `#hash` fragment. Using the browser Web Crypto API (`crypto.subtle`), `HKDF-SHA256` deterministically derives two keys in memory from that `#secret`:

1. **Ephemeral list signing keypair (`secp256k1`):** Signs and queries Nostr events solely because standard Nostr relays (`NIP-01`) reject unsigned messages. Derived on the fly and discarded when the tab closes.
2. **Symmetric encryption key (`AES-256-GCM`):** Encrypts every CRDT snapshot sent to Nostr relays and every WebRTC signaling payload.

### Three sync layers and loop-free bridging

1. **Local database (`y-indexeddb`):** Writes every keystroke and checkbox toggle immediately on the device.
2. **Direct peer-to-peer (`WebRTC` via `Trystero`):** Exchanges encrypted `SDP` and `ICE` connection handshakes over public signaling relays (such as WebTorrent trackers or public Nostr relays), then transfers CRDT updates directly browser-to-browser over an `RTCDataChannel`.
3. **Asynchronous store-and-forward (`Nostr` `NIP-78`, `kind: 30078`):**
   - Each browser generates a persistent random `deviceId` in local storage.
   - After local edits settle (debounced by 1–2 seconds), the browser compresses `Y.encodeStateAsUpdate(ydoc)`, encrypts it with `AES-256-GCM` and a fresh random IV, and publishes a replaceable `kind: 30078` event authored by the list's derived `pubkey` with tag `["d", deviceId]`.
   - **One replaceable slot per device:** Nostr relays retain only the newest event per `(pubkey, kind, d)`. Assigning each device its own `d` tag caps relay storage at **one row per device** (~3–10 KB) while ensuring an offline device with a newer clock never overwrites another device's unmerged edits.

To bridge transports without echo loops, incoming `Y.applyUpdate` calls carry an `origin` label:

- Local user edits (`origin === null`) broadcast to connected WebRTC peers and publish to connected Nostr relays.
- Incoming WebRTC updates (`origin === "webrtc"`) publish the newly merged snapshot to connected Nostr relays, without echoing back to WebRTC.
- Incoming Nostr snapshots (`origin === "nostr"`) broadcast to connected WebRTC peers, without re-publishing back to Nostr.

## Sharing and physical NFC tags

- **QR code:** Rendered offline inside the PWA for camera pairing across iOS and Android.
- **Native share sheet (`navigator.share`):** Triggers native OS proximity sharing such as iOS AirDrop tap and Android Quick Share.
- **Passive NFC stickers:** A `#secret` URL is roughly 45–60 bytes and fits on an inexpensive `NTAG213` (144-byte) sticker.
  - *Writing:* Chrome on Android can write the list URL directly from the PWA via the Web NFC API (`NDEFReader.write()`). iPhone users can write the copied URL once with any free NDEF tag utility or Apple Shortcuts.
  - *Tapping:* Both iOS and Android read standard NDEF URL tags natively at the operating-system level, so tapping an unlocked phone to the sticker opens the list directly in the browser without requiring Web NFC API support on iOS.
  - *(Note: Browsers do not support direct phone-to-phone NFC data transfer; NFC is used strictly via passive tags to launch the `#secret` URL.)*

## Self-hosting a lightweight Nostr relay (optional)

Unlisted works without running any server, or you can run a tiny private Nostr relay for guaranteed asynchronous storage across your own devices.

A single `nostr-rs-relay` (Rust + SQLite) binary uses **30–50 MB of RAM**, near-zero idle CPU, and **15–30 MB of disk** for 3,000 active device snapshots (because each device overwrites its single `kind: 30078` slot).

Minimal `config.toml` for `nostr-rs-relay` locked down to app snapshots:

```toml
[network]
port = 8080

[limits]
event_kind_allowlist = [30078]   # Reject general Nostr social posts
max_event_bytes = 65536          # 64 KB cap per encrypted list snapshot
messages_per_sec = 5             # Throttle write bursts
limit_scrapers = true            # Block wildcard queries
```

### Running the relay inside a private VPN

If you host the relay inside Tailscale or WireGuard so it is unreachable from the public internet:

1. **Serve `wss://` with a valid TLS certificate:** Service Workers require `https://`, and browsers block `https://` PWAs from connecting to unencrypted `ws://` addresses or untrusted self-signed certificates. Use `tailscale cert` / `tailscale serve` on Tailscale, or a Let's Encrypt **DNS-01** certificate (for example via Caddy) for a domain pointing to your private VPN IP.
2. **Keep split-tunnel VPN routing:** Standard split-tunnel VPNs (default Tailscale or subnet-scoped WireGuard) preserve normal public UDP behavior so direct WebRTC connections still succeed with outside collaborators.

## Planned stack

- **App shell & PWA:** Vite, TypeScript, `vite-plugin-pwa` (Service Worker + Web App Manifest)
- **CRDT & persistence:** `yjs`, `y-indexeddb`
- **WebRTC signaling & data channels:** `trystero`
- **Nostr client:** `nostr-tools` (`NIP-01`, `NIP-78` `kind: 30078`)
- **Encryption:** Browser Web Crypto API (`HKDF-SHA256`, `AES-256-GCM`), `CompressionStream` (`deflate-raw`)

## Known constraints

- **Simultaneous window for WebRTC-only peers:** When two collaborators cannot reach a shared Nostr relay, both devices must have the app open online at the same time to sync over WebRTC (mobile browsers suspend WebSockets and WebRTC within seconds of locking the screen).
- **Strict NATs on WebRTC-only connections:** Without a TURN relay, roughly 10–20% of strict corporate firewalls or symmetric cellular NATs block direct WebRTC. Connections to a Nostr relay use standard `wss://` on port 443 and are unaffected.
- **iOS unpinned storage eviction:** Safari on iOS clears browser storage for unpinned websites after 7 days without visits. Installing the PWA to the Home Screen preserves local `IndexedDB` storage.
