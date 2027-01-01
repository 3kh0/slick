# Changelog

What changed for people using Slick, newest first. Slick shows this list in the UI.

In a PR that changes something users will notice, add a line under **Unreleased**. Don't add anything chores, CI and dependency bumps, shit that people don't care about. Use `### New` and `### Fixed`, put an entry under `### Highlights` only when it is worth letting everyone know about, since Slick opens a What's new? popup for those. Leave the `## Build N` headings alone since a bot moves entries under them after each release.

## Unreleased

### New

- BetterHuddles on Linux lets you hold to talk outside Slack on X11 and Wayland desktops with global shortcut support.
- BetterHuddles on Windows lets you draw directly over a shared window or display from picture in picture.
- BetterHuddles on Linux lets you share desktop audio or a single app and switch sources without interrupting your screen share.
- BetterHuddles adds a screen picker on Windows and X11, isolated app audio on Windows 11 and quality settings up to 30 fps.
- BetterHuddles lets you move or hide the participant strip, resize or overlay captions, and double-click shared screens for full screen.
- BetterHuddles previews camera-off grouping in Layout settings and fades overflowing captions inside a steady panel.
- BetterHuddles lets you resize the participant strip beside a shared screen or pinned person.
- BetterHuddles adds six Slack camera backgrounds and a **More backgrounds** shortcut for “I use Slick” and uploads.
- BetterHuddles lets you hold your mute shortcut to talk and release it to mute again.
- BetterHuddles lets you start picture in picture as a card, a bar or a video preview.
- BetterHuddles lets you draw together on shared screens when the presenter allows it.
- BetterHuddles can share audio from the selected app or your whole screen without replaying the huddle on macOS 15.2 and later.
- BetterHuddles keeps the floating controls handy while you share and fits them in one row when you resize the window.
- BetterHuddles puts your call timer and connection on the left and centers the controls for pins and shared screens.
- BetterHuddles lets you pin people alongside shared screens and mute them from their tiles.
- BetterHuddles can show hidden speakers together at the bottom left, even when the controls hide.
- BetterHuddles opens Slack profiles from participant photos, names and the People list.
- BetterHuddles lets you join without a microphone and stays muted when you plug one in.
- BetterHuddles can show picture in picture when you switch away from a huddle on desktop.
- BetterHuddles plays Slack’s mute and unmute sounds for keyboard shortcuts, with separate switches for each.
- BetterHuddles shows Reactions and Raise hand on the default toolbar and moves Stickers to More.
- BetterHuddles stacks reactions vertically and highlights yours in blue.
- BetterHuddles can rejoin the same thread at 24 hours with your mic and camera as you left them.
- BetterHuddles gives the effect editor its own sidebar and a shortcut back to Video settings.
- BetterHuddles opens More below compact picture-in-picture controls and hides the duplicate sidebar card.
- BetterHuddles adds a Stickers button and lets you Shift-click to send several reactions from the toolbar.
- BetterHuddles shows the speaker’s camera in both mini cards and keeps their photo in view during pauses.
- BetterHuddles starts picture in picture compact for each huddle and remembers your size until you leave.
- BetterHuddles can hide both toolbars without moving tiles and adapts the controls to light and dark backgrounds.
- BetterHuddles lets you use Back and Forward to return to an active huddle inside Slack.
- BetterHuddles shows who reacted in a huddle and lets you click a reaction to send it again.
- BetterHuddles has a separate settings dialog where you can customise the sidebar, toolbar and mini card before joining.
- BetterHuddles now has a redesigned call window with chat, people, meeting notes, reactions and shared themes.
- BetterHuddles adds a Huddle tab to Slack's rail (Control-H), a mini huddle card at the bottom of the sidebar, and a picture-in-picture window that floats above other apps.
- BetterHuddles puts camera, screen sharing, More and Leave buttons on the mini huddle card, which now shows up to four people at once, cameras first.
- BetterHuddles lets you choose Voice Focus, your browser's noise suppression or none, and you can test your microphone and speaker in huddle settings.
- BetterHuddles starts and joins huddles from a popover under the Huddle button, with a camera preview, your microphone and speaker, and a choice of where the huddle opens.
- BetterHuddles can blur or replace your background, and keeps your own saved video effects, all picked from the camera menu.
- BetterHuddles has a searchable caption history in the call's sidebar that keeps everything said since you joined and can be downloaded as a text file.
- BetterHuddles shows the huddle preview when you right-click the Huddle or Join button, even with Skip huddle preview on.
- BetterHuddles lists people who've been invited to the huddle under People, and can show them as tiles until they join.
- BetterHuddles keeps people's tiles between a comfortable minimum and maximum size, and scrolls big huddles behind the controls.
- BetterHuddles shows people with their camera on before people without.
- BetterHuddles has a setting to turn off the glow around the active speaker.

### Fixed

- BetterHuddles on macOS keeps Slack in the background when you drag picture in picture and accepts the first click back in the huddle window.
- BetterHuddles on macOS mutes you again when you release Space or M after holding to talk, even if you keep holding Command.
- BetterHuddles keeps picture in picture the same size when you reopen it on Linux.
- BetterHuddles centers incomplete rows of profile photos and groups invitees with people whose cameras are off.
- BetterHuddles lets you leave or stop sharing from picture in picture without bringing Slack forward.
- BetterHuddles always returns to the full call in Slack when you click the Huddle tab.
- BetterHuddles keeps the grid steady as captions grow and lays out audio-only calls evenly.
- BetterHuddles lets you drag the picture-in-picture window by its details or previews without resizing it.
- BetterHuddles no longer asks you to pick a screen twice on macOS.
- BetterHuddles keeps the top bar steady when you pin or unpin someone.
- BetterHuddles brings your popped-out huddle back to the front when you return from picture in picture.
- BetterHuddles shows a raised hand only on the device that raised it.

## Build 183

### New

- Plugin pages now show the authors’ GitHub usernames.
- QuoteMessage also has a button that adds a link to a message to your reply.
- SlackFixes collects fixes for small Slack bugs, starting with quotes showing as plain text in message link previews.

### Fixed

- MessageLogger shows mentions, channel names and emoji in edit history instead of raw IDs.
- WhoReacted no longer ignores clicks near the edges of a reaction.
- Update sizes and download rates use the next unit when rounding crosses a boundary.
- AdminBackend, HaikuWarning, HcaStatus and HideResolved now run only in the Hack Club workspace by default.
- Snappy shows messages sooner when you open Slack on desktop.
- ChatTabs sizes the tab bar without interrupting the first workspace render.
- Slick loads plugin menus, dialogs and message formatting tools on demand.
- ChannelListTyping does less work when opening a workspace with a long sidebar.
- bChannel does less work in the background shortly after Slack opens.
- RichBlocks suggestions now look like Slack's own menus, and the close-block row is no longer unnamed.
- NeutralPronouns no longer sends broken verbs, like turning "he lies" into "they ly".
- MessageLogger now tells screen readers which messages were deleted and what a message said before it was edited.
- NotShitMarkdown no longer breaks links that contain `_`, `*` or `~`, like a link to `__init__.py`.
- MessageLogger no longer turns button text red in deleted messages.

## Build 182

### New

- NotShitMarkdown now copies messages as real Markdown.
- SkipConfirm lets you skip selected confirmation dialogs every time or while holding a key.
- MessageLogger can ignore edits and deletes in channels you pick.
- MessageLogger lets you search for the people and apps to ignore instead of pasting IDs.
- Unsubscribe adds a composer button that turns off notifications for thread replies.
- QuoteMessage adds a button to the message toolbar that quotes a message in your reply, formatting included.

### Fixed

- RichBlocks no longer deletes hex color codes like #ec3750 when sending or editing.
- MessageLogger keeps hex color codes, and logs edits that only change one.
- bChannel no longer drops hex color codes from notification text.
- CustomAppIcon now changes the icon of a pinned Slick on the Windows taskbar, once you sign in to Windows again or restart Explorer.

## Build 181

### New

- RichBlocks lets you add buttons, cards, and collapsible sections to messages.

### Fixed

- ClearURLs, NotShitMarkdown and bChannel no longer treat code block contents as normal text.

## Build 180

### New

- Themes can be imported from a URL.
- Nicknames lets you set a nickname by right-clicking someone's name or avatar.
- LocalTime shows the time a message was sent, not the sender's time now.

## Build 179

### New

- AntiZalgo stops zalgo text in messages and profiles from covering the screen.
- MessageLogger can hide deletes and edits while Streamer Mode is on.
- FocusProfiles can now ask you to choose a profile or continue without one when Slack opens.
- BetterHuddles can keep the huddle window on top of your other windows.

### Fixed

- The `Sign In with cookies` button on the sign-in screen now opens its window.
- MessageLogger keeps a deleted message at the top of its thread.
- InstalledApps shows who authorized an app and which channels it's in again.
- FocusProfiles lets you pick icons for your profiles again.
- Changing several settings quickly no longer loses one of them.

## Build 178

### New

- BetterMentions shows who’s out of office or missing from the channel when you mention a person or group.
- RestrictedChannelWarning asks before sending a thread reply to an admins-only channel.

### Fixed

- BetterTypingIndicator no longer flickers between names and an others count when there is room in a thread.
- Slick's window opens right away instead of staying hidden until Slack has loaded, and your theme and custom CSS now show from the start instead of after Slack has loaded.

## Build 177

### Fixed

- ChatTabs no longer lets Slack's pane resize line overlap the top tab bar.
- BetterBlock hides files from blocked users in messages again.
- MessageLogger restores saved deleted images inside the message file gallery again.

## Build 176

### New

- ReplyActions lets you send and close a thread, add your message to Saved or To-dos, or set a reminder with one shortcut.
- ChatTabs now shows tabs in a full-width bar that stays in place as you switch views; set Tab bar position to Above the chat for the old layout.

### Fixed

- PrivateChannelMapper names private channel mentions in messages again.
- AdminBackend, BetterBlock, FocusProfiles and Nicknames no longer duplicate their profile menu items into submenus.
- Desktop startup is faster; Slick now loads optional main-process plugins and updater code only when needed.

## Build 175

### New

- Slick settings now let you pause all plugins for troubleshooting, inspect runtime patch errors, and retry failed plugins in one click.
- BetterHuddles now uses Amazon Voice Focus for noise suppression, enables fullband audio redundancy, highlights the active speaker, and shows connection details.
- DeArrow also covers YouTube link hover cards and can clean up ALL CAPS titles when no crowdsourced title exists.

### Fixed

- DeArrow now replaces thumbnails with DeArrow's frame preview or a YouTube video frame when a video has no crowdsourced thumbnail submission.
- DeArrow thumbnails are no longer stretched to 4:3 when replacing YouTube's default thumbnail.

## Build 174

### New

- AccountSwitcher can add accounts from xoxc and xoxd tokens, one at a time or in bulk.

### Fixed

- Catppuccin and other built-in themes no longer tint the active sidebar rail button or darken the thread panel background.
- Canvas text in the "i hate myself" theme is now black instead of light gray.
- AccountSwitcher, Nicknames, SwipeActions, FocusProfiles, BetterBlock and AdminBackend show their menu items again after a Slack update hid them.
- FocusProfiles shows your profiles in its menu again instead of "MenuItem unavailable".

## Build 173

### New

- HideResolved has a priority button in the message box that turns hiding resolved tickets on and off.
- BetterHuddles has a setting to skip the start huddle window and join as soon as you click.

### Fixed

- LastSeen no longer shows relative times in your OS language when it differs from Slack's.
- BetterHuddles joins huddles on your system speaker when your saved speaker can't be used, instead of failing.
- BetterHuddles enforces a minimum window size to prevent you losing it.
- BetterHuddles lets you paste images and files into the huddle chat in a separate window.

## Build 172

### New

- FocusProfiles opens its switcher as a menu like Slack's Create menu, with a short description under each profile.
- FocusProfiles hides sidebar sections that have nothing left to show.
- FocusProfiles can hide any sidebar page, including ones Slack adds later, like Agent sessions.

### Fixed

- FocusProfiles no longer lets a profile's emoji spill outside its round button.
- FocusProfiles shows its switcher and replaces Slack's focus button as soon as you turn it on, without a restart.
- FocusProfiles profiles show up in the macOS Focus filter picker again.
- FocusProfiles keeps hidden conversations out of badges, the thread pane, Threads, Unreads and sidebar section menus.
- FocusProfiles keeps hidden conversations out of New message, so you can't pick, preview or message them there.
- FocusProfiles shows a sharper profile icon, in a circle, on pages it hides.
- ChatTabs shows Open in new Slick tab again when you right-click a channel.
- LastSeen shows when someone was last around on their full profile again.
- CustomAppIcon keeps your icon on Slack's browser tab after a Slack update.

## Build 171

### Highlights

- AccountSwitcher can send, react, edit and run slash commands as another saved account without switching. Turn on Send as other accounts in its settings.

### New

- BetterMessageMenu rounds the message menu and its buttons and drops the theme's border. Turn off Rounded buttons in its settings to go back.
- Slick's settings can copy a diagnostics summary for bug reports, or a fuller report to share privately.
- FocusProfiles can switch profiles automatically when a macOS Focus starts or ends.
- FocusProfiles limits Slack to the channels and people you choose, and hides or quiets the rest.
- NotificationRules lets you hide, redact or silence message alerts by sender, channel, workspace, mention or text.
- BetterHuddles shows the huddle thread beside the call in a resizable pane, with a badge for new replies while it's closed.
- AccountSwitcher has a Manage accounts window, where each account can get its own keyboard shortcut.
- AccountSwitcher keeps you signed in while you add another account in your browser.

### Fixed

- Saving plugin data from multiple Slack windows at once no longer corrupts it.
- Enterprise Grid workspaces no longer appear twice when choosing where a plugin runs.
- MessageLogger keeps deleted messages inline without adding them to Slack's channel unread history.

## Build 170

### Highlights

- BetterHuddles lets you choose toolbar buttons and hide controls when idle.
- BetterHuddles lets you shrink individual screen shares to participant tiles.

### Fixed

- BetterHuddles fits participant photos beside shared screens when space allows.
- BetterHuddles floats captions over the call without shrinking the video.
- ChatTabs keeps context menus positioned correctly in compact mode and the tab bar background consistent after settings changes.

## Build 169

### New

- Australian now turns images upside down before they upload while you're sending upside down.
- BetterHuddles lets you add or change the huddle topic from the call controls.
- BetterHuddles can show live captions, using Slack's own huddle transcription.

## Build 168

### New

- BetterHuddles can hide participants with their cameras off while keeping raised hands and screen shares visible.
- BetterHuddles lets you raise and lower your hand and see raised hands from other participants.

### Fixed

- WhoReacted no longer clips the edges of people's avatars.
- Nix builds now use Electron 45 to match newer Slack installations.

## Build 167

### Highlights

- SwipeActions lets you swipe a message or Activity item sideways with two fingers on a trackpad to run an action you pick, like replying, saving, reacting or clearing it.

### New

- Slack windows now rubber-band when you scroll past the edge on macOS.

## Build 166

### New

- HoldForActions hides the message hover toolbar until you hold Shift (or a key you pick), and lets you arrange which buttons show.
- Censorship can now substitute or remove words as well as mask them, and catches stretched or spaced-out swear words like "fuuuck" and "f-u-c-k".

## Build 165

### New

- Australian adds an Australia button to the message box that sends your messages upside down, with Australian versions of emoji.
- MessageLogger can show just a message's original text, without the edits in between, from the message menu.

### Fixed

- MessageLogger keeps a message's original text even when it's edited many times before being deleted.

## Build 164

### New

- CustomAppIcon now works in the browser extension and userscript, where it changes the tab icon.
- NeutralPronouns leaves a pronoun alone when you type `\` before it, like `\she`. You can change or turn off the escape in its settings.

### Fixed

- CustomAppIcon clears the browser tab's notification badge when notifications are read, without a refresh.
- IgnoreTime keeps timestamps out of Slack's formatted message copies.

## Build 163

### New

- CustomAppIcon adds a Slack Inverted icon.
- CustomAppIcon's System appearance now switches between light and dark icons on Windows and Linux.
- MessageLogger collapses messages edited more than once into one change you can click to expand.

### Fixed

- CustomAppIcon's System appearance follows macOS light and dark mode instead of Slack's theme.
- UserPronouns shows pronouns on channel messages again.
- LocalTime shows local times on channel messages again.

## Build 162

### New

- Slick's settings now have a Check for updates button, so you can look for a new build without restarting.

### Fixed

- AMOLED keeps the conversation sidebar true black.
- Media keys and your system's media controls now work in the desktop app, for Slack's own clips and for plugins that show what's playing.
- ChatTabs now returns to the canvas, files or pins you had open in a channel instead of its messages.

## Build 161

### Highlights

- Slick is now powered by a new loader that is faster and more reliable, and delivers better performance in the browser.

### New

- Snappy's Faster navigation setting now works in browsers.
- CustomAppIcon lets you swap Slick's dock and taskbar icon for a built-in design, Slack's own icon, or your own image.

### Fixed

- BetterBlock no longer hides videos and files in messages forwarded from conversations you can't see.
- MessageLogger only saves image previews hosted by Slack, so a message can no longer reveal your connection to external hosts.

## Build 160

### Fixed

- BetterMessageMenu shows the Delete icon instead of the word "trash".

## Build 159

### New

- NeutralPronouns can rewrite he/she pronouns and nearby verbs in messages you send.
- SlickMCP adds tool controls, agent setup prompts, and linked message attribution.

### Fixed

- Slick’s settings credits include recent contributors.

## Build 158

### Fixed

- Slick shows the latest release notes after updating.

## Build 157

### Highlights

- SlickMCP connects local AI agents to Slack with search, messaging, and desktop controls.

### New

- New docs for AI Agents working on Slick
- BetterMessageMenu lets you reorder, rename, hide, and group message actions, with large buttons near the cursor and optional Vim navigation.

### Fixed

- Slick finds Slack installed as a Flatpak, including in a custom data directory.
- WhoReacted uses each reaction's workspace to show profile pictures when switching workspaces.
- BetterHuddles lets you search for people and invite them to your huddle.
- Nix packages use Slack's matching Electron version to avoid the version mismatch dialog.
- Chat Tabs: Option+Shift+Left/Right no longer switches tabs while you're typing in a message, so it selects by word again. The shortcut and this behaviour can be changed in settings.
- ChatTabs keeps arrow shortcuts in the composer when your draft contains only emoji.

## Build 156

### Highlights

- HideResolved: hide help-channel threads once they are marked resolved.

### New

- MessageLogger can show edit history again.
- ChatTabs now has a "Only keep chats I add" option.
- HaikuWarning only warns when Orpheus is in the channel.
- Slick finds Slack installed from the MSIX package or a direct download on Windows.

### Fixed

- LocalTime no longer shows a time that matches your own.
- The browser extension no longer bundles Slack's remote Chime loaders.

## Build 154

### New

- MessageLogger shows edits as a `git diff` style comparison.
- LetMeSee uses the drawing icons for its drawings button.

### Fixed

- MessageLogger handles thread purges.
- BetterBlock shows the real name of blocked people.
- BetterGIFs works again.
- NoUpsell hides more promo panels.
- Huddle overlays on desktop.
- slack:// links in the Flatpak.
- The Windows installer no longer exits early.
- ChatTabs is more reliable.
- Streamer mode hides recent channels.
- Typing indicators no longer show for threads.

## Build 153

### New

- Self Care plugin.

## Build 152

### Fixed

- BetterHuddles shows more controls.

## Build 151

### New

- BetterHuddles can pop huddles out in the main window.

## Build 150

### Highlights

- New plugins: NoUpsell, BetterHuddles and LocalTime.

### Fixed

- Tab transparency.
- ChatTabs can block the activity tab and has more ways to close tabs.

## Build 148

### Fixed

- ChatTabs works with streamer mode.
- OnlineCount shows real numbers.
