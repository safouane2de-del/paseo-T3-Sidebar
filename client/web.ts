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

const SECTION_HEIGHTS_KEY = "thread-inbox.section-heights.v1";

export interface StoredSectionHeights {
  working: number | null;
  settled: number | null;
}

function parseStoredHeight(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

export function loadSectionHeights(): StoredSectionHeights {
  if (Platform.OS !== "web" || typeof localStorage === "undefined") {
    return { working: null, settled: null };
  }
  try {
    const raw = localStorage.getItem(SECTION_HEIGHTS_KEY);
    if (!raw) return { working: null, settled: null };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { working: null, settled: null };
    const record = parsed as Record<string, unknown>;
    return {
      working: parseStoredHeight(record.working),
      settled: parseStoredHeight(record.settled),
    };
  } catch {
    return { working: null, settled: null };
  }
}

export function saveSectionHeights(heights: StoredSectionHeights): void {
  if (Platform.OS !== "web" || typeof localStorage === "undefined") return;
  try {
    if (heights.working === null && heights.settled === null) {
      localStorage.removeItem(SECTION_HEIGHTS_KEY);
    } else {
      localStorage.setItem(SECTION_HEIGHTS_KEY, JSON.stringify(heights));
    }
  } catch {
    // Ignore storage errors (e.g. private browsing or quota limits).
  }
}

export interface VerticalResizeCallbacks {
  label: string;
  onStart: () => void;
  onMove: (deltaY: number) => void;
  onEnd: (didDrag: boolean) => void;
  onReset: () => void;
  onStep: (deltaY: number) => void;
  onStateChange: (state: { hovered: boolean; dragging: boolean; focused: boolean }) => void;
}

export function attachVerticalResizeHandle(
  node: unknown,
  callbacks: VerticalResizeCallbacks,
): () => void {
  if (Platform.OS !== "web" || typeof document === "undefined" || !node || typeof node !== "object") {
    return () => {};
  }
  const element = node as HTMLElement;
  if (typeof element.addEventListener !== "function" || !element.style) {
    return () => {};
  }

  const previousCursor = element.style.cursor;
  const previousTouchAction = element.style.touchAction;
  const previousOutline = element.style.outline;
  const previousRole = element.getAttribute("role");
  const previousOrientation = element.getAttribute("aria-orientation");
  const previousAriaLabel = element.getAttribute("aria-label");
  const previousTabIndex = element.getAttribute("tabindex");

  element.style.cursor = "row-resize";
  element.style.touchAction = "none";
  element.style.outline = "none";
  element.setAttribute("role", "separator");
  element.setAttribute("aria-orientation", "horizontal");
  element.setAttribute("aria-label", callbacks.label);
  element.tabIndex = 0;

  let hovered = false;
  let dragging = false;
  let focused = false;
  let activePointerId: number | null = null;
  let startY = 0;
  let didDrag = false;
  let previousBodyCursor = "";
  let previousBodyUserSelect = "";

  const emitState = () => callbacks.onStateChange({ hovered, dragging, focused });

  const stopDrag = (notify: boolean, emit = true) => {
    if (activePointerId === null) return;
    const pointerId = activePointerId;
    const moved = didDrag;
    activePointerId = null;
    dragging = false;
    didDrag = false;
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    try {
      if (element.hasPointerCapture?.(pointerId)) element.releasePointerCapture(pointerId);
    } catch {
      // Ignore if pointer capture was already released.
    }
    document.body.style.cursor = previousBodyCursor;
    document.body.style.userSelect = previousBodyUserSelect;
    if (emit) emitState();
    if (notify) callbacks.onEnd(moved);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerId !== activePointerId) return;
    const deltaY = event.clientY - startY;
    if (!didDrag && Math.abs(deltaY) < 2) return;
    didDrag = true;
    callbacks.onMove(deltaY);
  };

  const onPointerUp = (event: PointerEvent) => {
    if (event.pointerId !== activePointerId) return;
    stopDrag(true);
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    stopDrag(false);
    activePointerId = event.pointerId;
    startY = event.clientY;
    didDrag = false;
    dragging = true;
    previousBodyCursor = document.body.style.cursor;
    previousBodyUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";
    try {
      element.setPointerCapture?.(event.pointerId);
    } catch {
      // Window listeners still track the drag if pointer capture is unsupported.
    }
    callbacks.onStart();
    emitState();
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  };

  const onPointerEnter = () => {
    hovered = true;
    emitState();
  };

  const onPointerLeave = () => {
    hovered = false;
    emitState();
  };

  const onFocus = () => {
    focused = true;
    emitState();
  };

  const onBlur = () => {
    focused = false;
    emitState();
  };

  const onDoubleClick = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    callbacks.onReset();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      callbacks.onStep(-24);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      callbacks.onStep(24);
    }
  };

  element.addEventListener("pointerdown", onPointerDown);
  element.addEventListener("pointerenter", onPointerEnter);
  element.addEventListener("pointerleave", onPointerLeave);
  element.addEventListener("focus", onFocus);
  element.addEventListener("blur", onBlur);
  element.addEventListener("dblclick", onDoubleClick);
  element.addEventListener("keydown", onKeyDown);

  return () => {
    stopDrag(true, false);
    element.removeEventListener("pointerdown", onPointerDown);
    element.removeEventListener("pointerenter", onPointerEnter);
    element.removeEventListener("pointerleave", onPointerLeave);
    element.removeEventListener("focus", onFocus);
    element.removeEventListener("blur", onBlur);
    element.removeEventListener("dblclick", onDoubleClick);
    element.removeEventListener("keydown", onKeyDown);
    element.style.cursor = previousCursor;
    element.style.touchAction = previousTouchAction;
    element.style.outline = previousOutline;
    if (previousRole === null) element.removeAttribute("role");
    else element.setAttribute("role", previousRole);
    if (previousOrientation === null) element.removeAttribute("aria-orientation");
    else element.setAttribute("aria-orientation", previousOrientation);
    if (previousAriaLabel === null) element.removeAttribute("aria-label");
    else element.setAttribute("aria-label", previousAriaLabel);
    if (previousTabIndex === null) element.removeAttribute("tabindex");
    else element.setAttribute("tabindex", previousTabIndex);
  };
}
