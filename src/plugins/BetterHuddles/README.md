# BetterHuddles

Slick uses Slack’s huddle rooms and connects to Chime for media. Slack still handles standalone huddles without a conversation.

## Platform support

**Yes** means implemented. **Check** means implementation exists but live verification is incomplete. **Varies** depends on the desktop or browser. Web covers the Chromium and Firefox extensions and the userscript.

| Feature                                               | macOS        | Windows          | Linux X11 | Linux Wayland | Web          |
| ----------------------------------------------------- | ------------ | ---------------- | --------- | ------------- | ------------ |
| Screen and window picker                              | System       | Slick            | Slick     | Portal        | Browser      |
| Remember window or screen tab                         | No           | Yes              | Yes       | No            | No           |
| Share one app’s audio                                 | Auto, 15.2+  | Auto, Windows 11 | Manual    | Manual        | Varies       |
| Desktop audio excluding Slick                         | 15.2+        | Windows 11       | Yes       | Yes           | No guarantee |
| Add or switch audio mid-share                         | No           | No               | Yes       | Yes           | Varies       |
| Draw inside the call when allowed                     | Yes          | Yes              | Check     | Check         | Check        |
| Draw and see strokes over the original app or display | Check, 15.2+ | Yes              | No        | No            | No           |
| Pen in picture in picture (PiP)                       | Check, 15.2+ | Check            | No        | No            | No           |
| Hide PiP from screen capture                          | Partial      | Check            | No        | No            | No           |
| Background mute shortcut                              | Yes          | Check            | Yes       | Portal        | No           |
| Report global shortcut conflicts                      | Check        | Check            | Yes       | Portal        | No           |
| Background hold to talk                               | 15.2+        | Yes              | Yes       | Portal        | No           |
| Cancel a hold or leave on screen lock                 | Check        | Check            | No        | No            | No           |
| Auto PiP on switching apps or while presenting        | Yes          | Check            | Check     | Varies        | No           |
| Keep PiP or pop-out on top                            | Yes          | Check            | Varies    | Varies        | No           |
| Drag PiP, and remember its size and position          | Yes          | Check            | Check     | Varies        | Varies       |
| Remember the pop-out’s size and position              | Yes          | Check            | Check     | Size only     | Varies       |
| Non-activating PiP with focusable menus               | Yes          | Check            | No        | No            | No           |
| Expand compact PiP downwards                          | Yes          | Check            | Check     | Varies        | Varies       |
| Rounded PiP and draggable pop-out header              | Yes          | No               | No        | No            | No           |
| Float over fullscreen apps                            | Check        | Varies           | Varies    | Varies        | No           |
| Follow across virtual desktops                        | Check        | No               | Check     | Varies        | No           |
| Hide from taskbar or Mission Control                  | Yes          | Check            | Varies    | Varies        | No           |
| Disable native minimise and maximise                  | Check        | Check            | No        | No            | No           |
| Restore Slack from PiP                                | Yes          | Yes              | Check     | Varies        | Varies       |
| Refocus the pop-out                                   | Yes          | Check            | Check     | Varies        | Varies       |
| Export captions                                       | Downloads    | Downloads        | Downloads | Downloads     | Browser      |

- **Linux audio** needs a PulseAudio-compatible server, `pactl` and `parec`. `pw-dump` helps identify native PipeWire clients. Desktop audio includes other apps even when sharing one window. Selecting an app limits capture to it, including after toggling audio. If it disappears, capture stays silent until it returns.
- **Wayland** controls stacking, placement and focus. GNOME can refocus Slack when PiP closes. Background shortcuts need the Global Shortcuts portal and desktop approval. GNOME 50 and Plasma 6.6 passed press and release tests. GNOME 46 only supported focused shortcuts.
- **Windows** requires the shared window to be in front for its drawing overlay. **macOS** screen recorders can include PiP despite capture protection. App audio can include multiple windows of the same app.
- **Web** uses ordinary popups. Speaker selection requires `setSinkId`. Voice Focus falls back to browser noise suppression. Camera effects need WebGL 2 and backgrounds also need workers and WebAssembly.

Focused hold to talk works on all targets. Join or leave with **⌘ Shift H** on Mac or **Ctrl Alt Shift H** elsewhere. Toggle the sidebar with **⌘ .** or **Ctrl .**. **Ctrl H** returns to the call everywhere.

## Privacy and recovery

- Opening the camera menu can start a local preview while your outgoing camera is off. Voice Focus and background processing run locally using assets from Chime’s CDN. Slack hosts its presets. Uploaded backgrounds and saved effects stay local. Chime meeting-event reporting is disabled.
- Opening caption history requests Slack transcription. BetterHuddles keeps received captions in memory for this visit, even if another participant enabled them. Export before leaving or reloading.
- Automatic rejoining is off by default. Near the 24-hour limit it can restart in the same thread with your previous mic and camera settings. Rejoining during a temporary hold restores mute.

## Testing gaps

Live calls covered Windows sharing to Linux, Wayland sharing to Mac and two-way drawing between Windows (100% scaling) and Mac (200%). X11 capture was tested locally. An always-on-top test window hid the overlay in one run.

The following cases still need live or hardware checks.

- A genuine 24-hour expiry, a disconnect during sharing, rapid restarts and simultaneous live shares. A simulated late stop from the old share could stop its replacement.
- Multi-monitor and fractional scaling, hardware encoding under load, sharing with camera on, and Linux window resize, minimise, close, picker cancellation and system stop controls.
- Physical USB hot-plug, camera switching, Voice Focus changes and background shortcuts with a live mic. Windows and Linux VM tests used simulated devices or incoming media.
- Switching devices mid-call, keyboard sounds and shortcut conflicts, profile links from floating windows, and focus after leaving or stopping a share on Linux.
- Browser calls end to end, transcript export, shared notes, reactions and GIFs, stock Slack drawing compatibility, per-device stickers, raised hands and remote muting across clients.
