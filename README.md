# T3-Sidebar

<img src="assets/sidebar.png" alt="T3-Sidebar on a phone, with a chat being swiped to settle it and private details covered" width="400">

A sidebar for Paseo with chat search, project filtering, and shelves for working, settled and snoozed chats.

## What's new in 1.3.0

- Open chats in the same workspace share one card, "2 tabs in ...", with a row for each chat.
- Simpler two-line cards: the title with its time or status, then the agent, project, host and branch.
- A chevron opens a chat's subagents, including on settled and snoozed chats.
- Rename a chat from its menu. Paseo's own tabs keep the original title, which plugins cannot change.
- Sections and subagent lists open and close with an animation.
- On desktop, pin and settle appear over the end of the title on hover. On touch layouts, swipe to settle and long-press for the menu.
- Removed the background task indicator.

## What's new in 1.2.0

- On phones and other touch layouts, swipe a chat left to settle it. Swipe a settled chat to restore it, or a snoozed one to wake it. The action lights up once the swipe passes halfway; let go and the row folds away.
- Larger text and touch targets on mobile.
- Long-press a chat on a mobile browser to open its menu.

## What's new in 1.1.0

- Right-click a chat to open its context menu; left-click to open the chat.
- Settle or restore a chat, copy its workspace path, and manage workspace names, pins, labels, and archiving from the menu.
- Removed the sidebar divider lines for a cleaner layout.

## Install

Install from this repository with `paseo plugin install git:safouane2de-del/paseo-T3-Sidebar`, then select T3-Sidebar in Settings > Sidebar.

## Use

Hover a chat on desktop and click the checkmark to settle it, or swipe it left on a touch screen. Restore it the same way from the Settled section. Snooze a chat from its menu to hide it until a time you choose. A settled or snoozed chat also returns by itself when you start a new draft in it or it begins a new turn.

Right-click a chat on desktop, or long-press it on a touch screen, for actions including settling, snoozing, renaming, copying its workspace path, pinning its workspace, editing workspace labels, and archiving its workspace. Workspace actions affect all chats in that workspace. Renaming a chat that has a card to itself renames its workspace too. Clear the name to bring back the chat's original title.

## Requirements and data

Requires Paseo 0.21.0 or later. Paseo's own sidebar toggle, Search and New workspace buttons stay above the inbox. On desktop web, the menu button appears only when another plugin adds items to the sidebar header, and it opens those items. The sidebar stores settlement, snoozes and chat names in agent metadata on the originating host. It reads project, workspace and agent data from connected hosts.

## Credits

The provider icon assets are from Paseo and are covered by LICENSE.paseo. The initial sidebar design was informed by bb-plugin-t3sidebar, whose license is included in LICENSE.upstream.
