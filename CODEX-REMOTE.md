# Try Codex on PC from HackGpt

## One-click Windows tray control

Run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\Install-HackGpt-Tray.ps1` once.
Then open **HackGpt Connection** on the desktop to start the server and tray controls.
Double-click the tray icon to turn the connection on or off, or right-click for status,
connection details, and logs. Turning it off stops the Codex server on port 4500,
including any active work on that server. Exiting the tray leaves the server running.
The launcher reuses the existing token and private Tailscale HTTPS mapping on port
8443, preserving other routes. Status distinguishes server off, Tailscale offline,
missing HTTPS mapping, ready, and an active TCP client connection (which does not
prove that a phone has authenticated). Installation is per-user in
`%LOCALAPPDATA%\HackGpt-Tray`; it does not enable Windows login startup.

## Switching between desktop and phone

### Token reporting and context limits (v1.0.47)

The phone requests the account usage snapshot without delaying quota rendering.
When the server supplies it, the settings panel reports lifetime account tokens
and the current thread's token groups. Codex still reports quota windows as
percentages and reset times; it does not provide a token capacity for those
windows, so the phone does not invent a token-remaining number.

### Exclusive chat handoff (v1.0.47)

Codex permits one writer per chat across its separate desktop and phone-bridge
processes. Browsing history does not claim that lock. Sending, or the device icon
in connection details, claims the chat for the phone; the same icon releases it
to PC when idle. The phone also unsubscribes after a completed/stopped/failed task,
when switching chats, leaving Codex mode, or backgrounding an idle app. A running
task continues in the background, then releases when complete. New empty chats
are released until the user sends. Failed release remains retryable and never
pretends that the PC has access.

The Windows tray starts its dedicated phone bridge with
`-c thread_unload_delay_secs=0`, so an inactive chat unloads immediately after its
last subscriber leaves. Reinstall/restart the tray to apply this startup setting
to an already running bridge. This does not change Desktop's configuration.

If Desktop still holds the chat, close that chat there and tap **Use on phone**
in the visible handoff notice. Merely switching focus does not necessarily close
a Desktop chat. There is no supported API to force Desktop to release another
process's writer lock; lock files must not be deleted to bypass it. On returning
to Desktop, **Retry** can reopen a released chat. No chat is forked or archived
for handoff, and draft text and attachments are retained.

A task already running on the phone bridge can be rejoined with **Follow task**,
then stopped using the existing double-tap spinner action if necessary. Read-only
active tasks are checked every five seconds while visible, so their completion
does not leave the composer disabled. Authoritative idle status overrides stale
in-progress turns saved in history. Ownership conflicts show recovery text rather
than an unexplained exclamation mark. A confirmed RPC rejection preserves the
draft and displays its error; transport uncertainty still requires reviewing
history before retrying a message.

### Matching model and control containers (v1.0.46)

Model and reasoning use equally sized bordered containers. Slider dots show one
stop per available model, highlighting the selected stop. Connection controls
share a separate bordered container with evenly distributed touch targets.

### Compact controls and anchored composer (v1.0.45)

Connection status, reconnect, task notifications and approval mode share one icon
row, with approval on the right. Filled bell/shield icons mean enabled; hollow
icons mean notifications off or ask each time. Accessible names describe each
state. The model slider shows the selected model name; reasoning stays separate.
Model ordering uses name/version heuristics, not measured pricing or capability.

The Android page stays inside the WebView viewport while the keyboard resizes it.
Input swipes cannot scroll the entire document or push the toolbar out of view;
messages and long text inputs retain their own scrolling. Native root padding
handles keyboard/system insets once, and WebView edge overscroll is disabled.

### Quota bars and image previews (v1.0.44)

The Codex usage details use two centered, symmetric rows, identified by a clock
and calendar icon. Blue bars show reported quota left and fill from right to
left; red bars fill toward each window's reset time. Percentages sit beside the
center icon. Text sizes and bar widths match, with no headings or dot separators.
Countdowns refresh while the settings are open. A reset becoming due does not
invent a new quota balance; the next server update supplies that balance. Codex
does not report a remaining token balance, so the token field shows `— tok`.
Antigravity keeps its own model-specific quota display.

Codex and Antigravity chats now preview completed image-generation items, image
view items, and supported inline MCP image results. PNG, JPEG, GIF, and WebP
thumbnails open the existing zoom/rotate viewer and provide its download action.
Saved PC image paths load through authenticated `fs/readFile` requests. Recent PC
image reads share a bounded memory cache; images are not embedded in the text
snapshot cache. Previews are limited to roughly 6 MB per image and four images
per tool item. Image results containing only an opaque file ID, without inline
bytes or a saved PC path, show an unavailable-preview message. Image failures do
not block the conversation and can be retried.

### Sync status row (v1.0.43)

While connecting or refreshing thread history, the row above the composer shows
only a centered spinner and **Syncing**. Model, attachment, quota, approval,
refresh, and detail text fade out until the whole history refresh completes.
The indicator then moves to the right while the usual data fades back in.
Normal reply generation keeps its indicator on the right. Failed or cancelled
refreshes release the loading state and show the applicable error/status.
Reduced-motion settings disable the transition.

Use the same PC project folder and Codex environment on both clients. Finish the
current task before switching. HackGpt refreshes the workspace thread list and
reloads the selected conversation when returning to the foreground while idle.
The refresh button also reloads the selected conversation. After reconnecting,
HackGpt restores the selected thread after the connection is ready; if restoration
fails, the thread picker remains available. Refresh does not send a prompt or
replay an unconfirmed message. Active phone turns are not interrupted by refresh.
This does not force the desktop UI to refresh or sync separate Codex environments.

### Opening desktop conversations (v1.0.41)

Opening or refreshing a saved thread now uses a metadata-only `thread/read` and
`thread/turns/list` pages of ten turns, rather than restoring the entire history
through `thread/resume`. Use **Load older messages** to read earlier turns.
Reading does not acquire the thread writer or interrupt desktop work. A running
desktop task blocks sending while leaving refresh available.

HackGpt acquires write access only when sending, using `thread/resume` with
`excludeTurns: true`. If another client holds the writer, HackGpt explains the
conflict and keeps the draft; it does not send or automatically retry the prompt.
Finish or release the desktop session before continuing it from the phone. The
connection diagnostic also tests metadata-only reads and reports history timings.

### Recent conversation cache (v1.0.38)

HackGpt keeps up to four recent conversation previews on the phone, scoped to the
connection mode, server URL, project folder, and thread. Each preview contains up
to 60 recent user/assistant messages, bounded to 100,000 JSON characters, and
expires after 24 hours. Disk storage uses Android Keystore encryption and is
excluded from cloud backup and device transfer. Cache I/O runs off the UI thread.

Cached previews appear while connecting or opening a thread; the existing loading
indicator shows sync progress without an extra cache-loading message. They never
restore tool approvals or running-task status, and sending
stays disabled until the server confirms the thread. A failed refresh leaves the
preview readable with sending disabled. Deleting a thread also removes its cached
preview. When live history is unchanged, refresh reuses the rendered messages and
preserves the scroll position. The PC remains the source of truth.

The v1.0.39 quick controls stay hidden until their data is ready: refresh after
the workspace list loads, approval mode after its saved preference loads and the
connection is ready, and each quota window after its own limit arrives. Missing
quota windows do not show placeholder percentages.

### Checking the connection

Run `powershell.exe -NoProfile -File tools\Test-HackGpt-Connection.ps1` on the PC.
The diagnostic reads the workspace thread list, checks the latest thread against
the local desktop session metadata, and compares recent turn IDs through two
independent authenticated connections. It sends no prompts. With
`-ExpectedUserText 'your test message'`, it also checks for an exact user message
in the recent history. The script currently uses this installation's Tailscale
endpoint and token file; adapt those for another PC.

On 2026-11-28, the live check matched the desktop project/session and five recent
turns across two connections. The phone test message was found in shared history,
and the user confirmed the handoff. This is a handoff check, not a guarantee of
continuous synchronization between desktop and phone interfaces.

## Manual connection

The v1.0.40 connection picker shows Codex, Antigravity, and + icons. Tap a saved
provider to open its workspace directly. Hold its icon to edit the existing
connection details (Shift+F10 also works with a keyboard). A provider without a
saved connection opens setup on a normal tap. The + icon opens new-connection
setup. Quota and approval shortcuts still open their detailed settings directly.

The regular-chat logo uses a stable screen anchor, separate from the composer
layout and keyboard insets, so showing/hiding the message field does not recenter it.

Tap the same spot in the main chat area seven times to open the Codex panel. Tap outside the panel to close it. HackGpt uses the Codex App Server protocol. Threads come from the App Server's Codex environment on your PC and are filtered by the project path you enter.

1. On the PC, install or update the Codex CLI and sign in. Connect the PC and phone to the same private Tailscale network. Tailscale Serve needs HTTPS enabled for that network.
2. In Windows PowerShell or PowerShell 7 on the PC, create the token file if it is missing or empty, then start Codex on loopback. Keep this window open during the test.

   ```powershell
   $codexTokenFile = Join-Path $env:LOCALAPPDATA 'HackGpt-codex-remote-token'
   if (-not (Test-Path -LiteralPath $codexTokenFile) -or
       (Get-Item -LiteralPath $codexTokenFile).Length -eq 0) {
       $bytes = New-Object byte[] 32
       $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
       try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
       [IO.File]::WriteAllText($codexTokenFile, [Convert]::ToBase64String($bytes))
   }
   codex app-server --listen ws://127.0.0.1:4500 --ws-auth capability-token --ws-token-file $codexTokenFile
   ```

3. In a second PowerShell window, run `tailscale serve 4500` and leave it running. Use the HTTPS address it prints, with `wss://` in place of `https://`. Use Serve for private access.
4. In HackGpt, open the Codex connection settings from the toolbar gear beside Appearance, or tap the chat area seven times. Enter the URL and the token from `Get-Content -LiteralPath (Join-Path $env:LOCALAPPDATA 'HackGpt-codex-remote-token')`. For the project folder, enter the full path to the repository on the PC. Run `(Get-Location).Path` from the repository to get that path. HackGpt saves the submitted details on this device using Android Keystore encryption. Leave the token field empty to reuse the saved token for the same URL.
5. Tap **Connect**, then use the circled folder beside Appearance to choose a project thread. The selected thread name appears above the message field. Use the circled **+** to start a thread and the circular arrows to refresh the list. Tap the square in the circle above the message field to interrupt a running turn.
6. Tap the pulsing **X** next to Appearance to return to your regular chat. Tap the chat seven times to reopen the connected Codex thread. Use the power icon in the top-right toolbar to disconnect.

To end the test, disconnect in HackGpt and interrupt both PowerShell processes with Ctrl+C. The Windows PC must remain awake while connected.

[Codex App Server protocol](https://learn.chatgpt.com/docs/app-server)

## Antigravity model and quota display

Run the metadata helper on the PC alongside the Antigravity-backed Codex server.
Set `HACKGPT_ANTIGRAVITY_KEY` in the helper process environment and pass the
same capability-token file used by the Codex server:

```powershell
node preview/antigravity-metadata.cjs $codexTokenFile
```

Use private Tailscale Serve to map the Antigravity connection path plus
`/metadata` to `http://127.0.0.1:4502`. For example:

```powershell
tailscale serve --bg --https 8443 --set-path /antigravity/metadata http://127.0.0.1:4502
```

The helper sends only model metadata and per-model quota for the currently
active account. Antigravity Tools may choose another account for a request.


### v1.0.42 phone-only history timeout investigation

The screenshot in “Fix thread sync error” reports `thread/turns/list` timing out in v1.0.41.
The affected HackGPT conversation (`01a221a1-bdfc-7022-9c95-ac7e4913ad08`) returns ten recent
turns in a 1,208,850-character WebSocket response. Android emulator tests against the live
server passed three concurrent history/metadata read pairs with zero prompts sent, and
full saved-thread restoration reached Ready. The old single-call delivery also passed;
therefore response size is a transport hardening concern, not a confirmed root cause.

The v1.0.42 candidate splits native-to-WebView event delivery into 16K-character chunks,
awaits each IPC callback, preserves event order, rejects stale socket events, and avoids
splitting surrogate pairs. Timeout errors include the RPC ID and native received/delivered
counts, plus the last response size. `adb logcat -s HackGptTransport:I` records request IDs,
method names and received sizes without tokens, message bodies or conversation text.

Release build, lint, browser regressions and emulator live-read checks passed. The signed
candidate is `output/HackGpt-v1.0.42-transport-diagnostics.apk`. Repeated synchronization
on the affected physical phone is still required; the reported bug remains unconfirmed
as resolved. Conversations and drafts have not been deleted or migrated.
