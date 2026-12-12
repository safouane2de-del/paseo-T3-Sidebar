/// <reference lib="dom" />
import { Platform } from "react-native";

export function installPopoverStyles() {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  const style = document.createElement("style");
  style.textContent = '[data-testid="thread-inbox-project-popover"] input:focus { outline: none; box-shadow: none; }';
  document.head.append(style);
  return () => style.remove();
}

export function getPopoverPosition(node: unknown, width: number, maxHeight: number) {
  if (Platform.OS !== "web" || !node || typeof (node as Element).getBoundingClientRect !== "function") {
    return null;
  }
  const rect = (node as Element).getBoundingClientRect();
  return {
    left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
    top: Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - maxHeight - 8)),
  };
}

export function attachContextMenu(
  node: unknown,
  onOpen: (position: { left: number; top: number }) => void,
) {
  if (Platform.OS !== "web" || !node || typeof (node as EventTarget).addEventListener !== "function") {
    return;
  }
  const target = node as EventTarget;
  const openMenu = (event: Event) => {
    const mouseEvent = event as MouseEvent;
    mouseEvent.preventDefault();
    mouseEvent.stopPropagation();
    onOpen({
      left: Math.max(8, Math.min(mouseEvent.clientX, window.innerWidth - 224)),
      top: Math.max(8, Math.min(mouseEvent.clientY, window.innerHeight - 340)),
    });
  };
  target.addEventListener("contextmenu", openMenu);
  return () => target.removeEventListener("contextmenu", openMenu);
}
