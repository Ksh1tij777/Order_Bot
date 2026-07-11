# Order Replicator — Setup Guide

This tool copies a trading order placed in **one** Chrome profile (broker account)
into one or more **other** Chrome profiles automatically.

It has two parts that must both be running:

1. **The Chrome extension** — lives in each Chrome profile.
2. **A tiny local server** (`server.py`) — the messenger between the profiles.
   It runs only on your own PC (`127.0.0.1`); nothing leaves the machine.

---

## 1. One-time setup (do this once per computer)

### Step 1 — Install Python (skip if already installed)
1. Download from <https://www.python.org/downloads/>
2. On the **first** install screen, **tick "Add Python to PATH"**, then finish.

### Step 2 — Run the setup script
1. Find **`SETUP.bat`** in this folder.
2. **Right-click it → "Run as administrator".**
3. It will:
   - install the required libraries,
   - make the server start **automatically and invisibly** every time you log in,
   - start the server immediately.

That's it — you never need to open `SETUP.bat` again. The server is now always on.

> **You do NOT need Redis.** The server runs in simple memory mode by default.

### Step 3 — Load the extension in each Chrome profile
Do this in **every** Chrome profile that should take part (source and targets):

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top-right toggle).
3. Click **"Load unpacked"**.
4. Select **the folder you extracted this project into** — the one that
   contains `manifest.json` (for example `...\Downloads\order-replicator-extension`).
5. The **Order Replicator** icon appears in the toolbar.

> After a Windows restart, the extension may show "Load unpacked extensions
> disabled" — just open `chrome://extensions`, toggle **Developer mode** back
> on, and it re-enables. (This is normal for unpacked extensions.)

---

## 2. Everyday use

1. Make sure the server is running (it starts on login automatically).
   - Check by opening <http://127.0.0.1:5000/health> — you should see
     `{"ok":true,"storage":"MemoryStorage"}`.
2. In the **source** profile, click the extension icon to open the popup.
3. Tick the **target account(s)** you want orders copied to.
4. Trade normally. When you fill/submit an order on the source, the targets
   copy it and submit automatically.

Toasts (small pop-ups) tell you what's happening:
- **"Buy sent → N targets"** (source) — your Buy click was detected and sent.
- **"Form filled"** (target) — the target copied the fields.
- **"Order submitted"** (target, green) — the target placed the order.

---

## 3. Where things are

| Item | Location |
|------|----------|
| Audit log (every order, with time) | `order_audit.log` in this folder |
| Server health check | <http://127.0.0.1:5000/health> |
| Start server manually | double-click `start_server.bat` |
| Turn OFF auto-start | run `uninstall_autostart.bat` |

---

## 4. Troubleshooting

**Nothing copies at all**
- Is the server running? Open <http://127.0.0.1:5000/health>. If it fails,
  double-click `start_server.bat` and read the window for errors.
- In the source popup, is at least one **target account ticked**?

**Fields copy, but Buy doesn't submit on the target**
- Reload the extension: `chrome://extensions` → ↻ on Order Replicator, then
  **close and reopen** the broker tab (a plain refresh isn't always enough).

**"Cannot load extension ... `__pycache__` ..."**
- Delete any `__pycache__` folders here and load again. (The launch scripts
  already use `python -B` to prevent these from being created.)

**Extension seems to run old code**
- In `chrome://extensions`, click **Details** on Order Replicator and check
  **"Loaded from"** — it must point at this exact folder.

---

## 5. Notes for the technical maintainer

- Single-machine model: each user runs their own local server. Order data never
  leaves the PC.
- `storage/` supports Redis as an *optional* backend for a future shared-server
  setup; it is **off by default** and requires no extra install.
- The server is a Flask dev server bound to loopback only. Fine for local use.
