# T3-Sidebar

<img src="assets/sidebar.png" alt="T3-Sidebar with private chat details covered" width="400">

A sidebar for Paseo with chat search, project filtering, working chats, and a settled shelf.

## What's new in 1.2.0

- On phones and other touch layouts, swipe a chat left to settle it. Swipe a settled chat to restore it, or a snoozed one to wake it. The action lights up once the swipe passes halfway; let go and the row folds away.
- Larger text and touch targets on mobile.
- Long-press a chat on a mobile browser to open its menu.

## What's new in 1.1.0

- Right-click a chat to open its context menu; left-click to open the chat.
- Settle or restore a chat, copy its workspace path, and manage workspace names, pins, labels, and archiving from the menu.
- Removed the sidebar divider lines for a cleaner layout.

Install from this repository with `paseo plugin install git:safouane2de-del/paseo-T3-Sidebar`, then select T3-Sidebar in Settings > Sidebar.

The checkmark settles a chat. Restore it from the Settled section. The project and overall counts reflect settled chats.

On desktop, right-click a chat for actions including settling, copying its workspace path, renaming or pinning its workspace, editing workspace labels, and archiving its workspace. Workspace actions affect all chats in that workspace. Left-click opens the chat.

Requires Paseo 0.21.0 or later. Paseo's own sidebar toggle, Search and New workspace buttons stay above the inbox. On desktop web, the menu button appears only when another plugin adds items to the sidebar header, and it opens those items. The sidebar stores settlement in agent metadata on the originating host. It reads project, workspace and agent data from connected hosts.

The provider icon assets are from Paseo and are covered by LICENSE.paseo. The initial sidebar design was informed by bb-plugin-t3sidebar, whose license is included in LICENSE.upstream.
