import * as React from "react";
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { PluginAgentSnapshot } from "@getpaseo/plugin";
import {
  useAgent, useAgents, useHosts, usePaseo, useProject, useProjects, useWorkspace, useWorkspaces,
  type AgentRef, type PluginClientContext, type PluginSidebarViewProps, type ProjectRef, type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, copyText } from "@getpaseo/plugin/client/ui";
import {
  attachContextMenu, attachVerticalResizeHandle, getPopoverPosition, installPopoverStyles,
  loadSectionHeights, saveSectionHeights, type StoredSectionHeights,
} from "./client/web";
import { providerIcons } from "./client/provider-icons";

const settledKey = "thread-inbox.settled";
const MIN_SECTION_HEIGHT = 56;
type Props = PluginSidebarViewProps;
type Colors = Props["theme"]["colors"];
type Shelf = "inbox" | "working" | "settled";
type ResizableSection = "working" | "settled";
type Change = (reference: AgentRef, settled: boolean, title: string) => void;

function isWaitingForInput(agent: Pick<PluginAgentSnapshot, "status" | "attentionReason" | "requiresAttention">) {
  if (agent.status === "error" || agent.status === "closed") return false;
  if (agent.attentionReason === "permission") return true;
  return (agent.status === "running" || agent.status === "initializing")
    && agent.requiresAttention
    && agent.attentionReason !== "finished"
    && agent.attentionReason !== "error";
}

type DragSnapshot = {
  target: ResizableSection;
  workingShown: boolean;
  settledOpen: boolean;
  startInbox: number;
  startWorking: number;
  startSettled: number;
  settledCappedBelowAuto: boolean;
  initialStored: StoredSectionHeights;
  minEach: number;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function resolveSectionHeights({
  sectionsHeight,
  fixedChromeHeight,
  workingShown,
  settledOpen,
  stored,
}: {
  sectionsHeight: number;
  fixedChromeHeight: number;
  workingShown: boolean;
  settledOpen: boolean;
  stored: StoredSectionHeights;
}) {
  if (sectionsHeight <= 0) {
    return {
      workingHeight: workingShown && stored.working !== null ? Math.max(MIN_SECTION_HEIGHT, stored.working) : null,
      settledHeight: settledOpen && stored.settled !== null ? Math.max(MIN_SECTION_HEIGHT, stored.settled) : null,
      workingMaxAuto: null as number | null,
      settledMaxAuto: null as number | null,
      autoCap: null as number | null,
    };
  }
  const budget = Math.max(0, sectionsHeight - fixedChromeHeight);
  const openCount = 1 + (workingShown ? 1 : 0) + (settledOpen ? 1 : 0);
  const minEach = Math.min(MIN_SECTION_HEIGHT, Math.floor(budget / openCount));
  const autoCap = Math.max(minEach, Math.floor(budget * 0.4));

  if (!workingShown && !settledOpen) {
    return { workingHeight: null, settledHeight: null, workingMaxAuto: null, settledMaxAuto: null, autoCap };
  }
  if (workingShown && !settledOpen) {
    const maxWorking = Math.max(minEach, budget - minEach);
    return {
      workingHeight: stored.working !== null ? clamp(stored.working, minEach, maxWorking) : null,
      settledHeight: null,
      workingMaxAuto: stored.working === null ? Math.min(autoCap, maxWorking) : null,
      settledMaxAuto: null,
      autoCap,
    };
  }
  if (!workingShown && settledOpen) {
    const maxSettled = Math.max(minEach, budget - minEach);
    return {
      workingHeight: null,
      settledHeight: stored.settled !== null ? clamp(stored.settled, minEach, maxSettled) : null,
      workingMaxAuto: null,
      settledMaxAuto: stored.settled === null ? Math.min(autoCap, maxSettled) : null,
      autoCap,
    };
  }

  const maxCombined = Math.max(2 * minEach, budget - minEach);
  if (stored.working !== null && stored.settled !== null) {
    const working = Math.max(minEach, stored.working);
    const settled = Math.max(minEach, stored.settled);
    if (working + settled <= maxCombined) {
      return { workingHeight: working, settledHeight: settled, workingMaxAuto: null, settledMaxAuto: null, autoCap };
    }
    const extra = maxCombined - 2 * minEach;
    const workingExcess = working - minEach;
    const settledExcess = settled - minEach;
    const totalExcess = workingExcess + settledExcess;
    const workingHeight = totalExcess > 0
      ? minEach + Math.round((extra * workingExcess) / totalExcess)
      : minEach + Math.floor(extra / 2);
    return {
      workingHeight,
      settledHeight: maxCombined - workingHeight,
      workingMaxAuto: null,
      settledMaxAuto: null,
      autoCap,
    };
  }
  if (stored.working !== null) {
    const maxWorking = Math.max(minEach, budget - 2 * minEach);
    const workingHeight = clamp(stored.working, minEach, maxWorking);
    return {
      workingHeight,
      settledHeight: null,
      workingMaxAuto: null,
      settledMaxAuto: Math.min(autoCap, Math.max(minEach, budget - minEach - workingHeight)),
      autoCap,
    };
  }
  if (stored.settled !== null) {
    const maxSettled = Math.max(minEach, budget - 2 * minEach);
    const settledHeight = clamp(stored.settled, minEach, maxSettled);
    return {
      workingHeight: null,
      settledHeight,
      workingMaxAuto: Math.min(autoCap, Math.max(minEach, budget - minEach - settledHeight)),
      settledMaxAuto: null,
      autoCap,
    };
  }
  const sharedAutoCap = Math.min(autoCap, Math.max(minEach, Math.floor((budget - minEach) / 2)));
  return {
    workingHeight: null,
    settledHeight: null,
    workingMaxAuto: sharedAutoCap,
    settledMaxAuto: sharedAutoCap,
    autoCap,
  };
}

function computeDragResize(snapshot: DragSnapshot, deltaY: number): StoredSectionHeights {
  const {
    target, workingShown, settledOpen, startInbox, startWorking, startSettled,
    settledCappedBelowAuto, initialStored, minEach,
  } = snapshot;
  const total = startInbox + startWorking + startSettled;

  if (target === "working") {
    if (!settledOpen) {
      const rawWorking = startWorking - deltaY;
      if (initialStored.working === null && rawWorking < minEach) return initialStored;
      const maxWorking = Math.max(minEach, total - minEach);
      return {
        working: Math.round(clamp(rawWorking, minEach, maxWorking)),
        settled: initialStored.settled,
      };
    }

    const anchorSettled = initialStored.settled !== null || (deltaY > 0 && settledCappedBelowAuto);
    const anchoredSettled = anchorSettled ? Math.round(Math.max(minEach, startSettled)) : null;

    if (deltaY <= 0) {
      const rawWorking = startWorking - deltaY;
      if (initialStored.working === null && rawWorking < minEach) {
        return { working: null, settled: anchoredSettled };
      }
      const maxWorking = Math.max(minEach, total - minEach - Math.max(minEach, startSettled));
      return {
        working: Math.round(clamp(rawWorking, minEach, maxWorking)),
        settled: anchoredSettled,
      };
    }

    const workingShrink = Math.min(deltaY, Math.max(0, startWorking - minEach));
    const nextWorking = Math.round(Math.max(minEach, startWorking - workingShrink));
    const overflow = deltaY - workingShrink;
    if (overflow > 0 && startSettled > minEach) {
      const settledShrink = Math.min(overflow, startSettled - minEach);
      return {
        working: nextWorking,
        settled: Math.round(Math.max(minEach, startSettled - settledShrink)),
      };
    }
    return { working: nextWorking, settled: anchoredSettled };
  }

  const rawSettled = startSettled - deltaY;
  if (initialStored.settled === null && rawSettled < minEach) {
    return initialStored;
  }

  if (!workingShown) {
    const maxSettled = Math.max(minEach, total - minEach);
    return {
      working: initialStored.working,
      settled: Math.round(clamp(rawSettled, minEach, maxSettled)),
    };
  }

  const maxSettled = Math.max(minEach, total - 2 * minEach);
  const nextSettled = Math.round(clamp(rawSettled, minEach, maxSettled));

  if (initialStored.working === null) {
    return { working: null, settled: nextSettled };
  }

  const settledDelta = nextSettled - startSettled;
  const maxWorking = Math.max(minEach, total - minEach - nextSettled);
  const nextWorking = Math.round(clamp(startWorking - settledDelta, minEach, maxWorking));
  return { working: nextWorking, settled: nextSettled };
}

function SectionResizeHandle({ label, colors, onStart, onMove, onEnd, onReset, onStep }: {
  label: string;
  colors: Colors;
  onStart: () => void;
  onMove: (deltaY: number) => void;
  onEnd: (didDrag: boolean) => void;
  onReset: () => void;
  onStep: (deltaY: number) => void;
}) {
  const handleRef = React.useRef<View>(null);
  const [visualState, setVisualState] = React.useState({ hovered: false, dragging: false, focused: false });
  const callbacksRef = React.useRef({ onStart, onMove, onEnd, onReset, onStep });
  callbacksRef.current = { onStart, onMove, onEnd, onReset, onStep };

  React.useEffect(() => attachVerticalResizeHandle(handleRef.current, {
    label,
    onStart: () => callbacksRef.current.onStart(),
    onMove: deltaY => callbacksRef.current.onMove(deltaY),
    onEnd: didDrag => callbacksRef.current.onEnd(didDrag),
    onReset: () => callbacksRef.current.onReset(),
    onStep: deltaY => callbacksRef.current.onStep(deltaY),
    onStateChange: setVisualState,
  }), [label]);

  const active = visualState.dragging;
  const highlighted = active || visualState.hovered || visualState.focused;
  return <View style={s.resizeAnchor}>
    <View ref={handleRef} style={s.resizeHitArea}>
      <View style={[s.resizeLine, highlighted && { backgroundColor: colors.accent, opacity: active ? 1 : 0.6 }]} />
    </View>
  </View>;
}

function WorkingTime({ since }: { since: string | null }) {
  const [mounted] = React.useState(Date.now);
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const start = Date.parse(since ?? "");
  const seconds = Math.max(0, Math.floor((now - (Number.isFinite(start) ? start : mounted)) / 1000));
  const duration = seconds < 60 ? seconds + "s" : Math.floor(seconds / 60) + "m " + seconds % 60 + "s";
  return <View style={s.status}>
    <ActivityIndicator size={13} color="#469fff" />
    <Text style={[s.statusLabel, { color: "#469fff", fontVariant: ["tabular-nums"] }]}>Working {duration}</Text>
  </View>;
}

function ThreadRow({ reference, shelf, pending, change, view }: {
  reference: AgentRef; shelf: Shelf; pending: boolean; change: Change; view: Props;
}) {
  const agent = useAgent(reference);
  if (!agent) return null;
  const failed = agent.status === "error" || agent.attentionReason === "error";
  const needsInput = isWaitingForInput(agent);
  const done = !needsInput && agent.status === "idle" && agent.attentionReason === "finished";
  return <ThreadCard reference={reference} workspace={agent.workspace} shelf={shelf} pending={pending}
    change={change} view={view} title={agent.title || "Untitled thread"} provider={agent.provider}
    activity={agent.lastActivityAt} failed={failed} needsInput={needsInput} done={done}
    attention={agent.requiresAttention && !done && !needsInput} />;
}

function ThreadCard({ reference, workspace, shelf, pending, change, view, title, provider, activity,
  failed, needsInput, done, attention }: {
  reference: AgentRef; workspace: WorkspaceRef; shelf: Shelf; pending: boolean; change: Change; view: Props;
  title: string; provider: string; activity: string; failed: boolean; needsInput: boolean; done: boolean; attention: boolean;
}) {
  const item = useWorkspace(workspace);
  const hosts = useHosts();
  const [hover, setHover] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [menuPosition, setMenuPosition] = React.useState({ left: 8, top: 8 });
  const cardRef = React.useRef<any>(null);
  const [menuError, setMenuError] = React.useState("");
  const [menuPage, setMenuPage] = React.useState<"main" | "rename" | "labels" | "archive">("main");
  const [editValue, setEditValue] = React.useState("");
  const [menuBusy, setMenuBusy] = React.useState(false);
  const paseo = usePaseo();
  React.useEffect(() => {
    return attachContextMenu(cardRef.current, (position) => {
      setMenuPosition(position);
      setMenuError("");
      setMenuPage("main");
      setMenuOpen(true);
    });
  }, [item]);
  if (!item) return null;
  const { colors } = view.theme;
  const selected = view.active.agent?.key === reference.key;
  const working = shelf === "working";
  const settled = shelf === "settled";
  const card = !settled && (working || done || needsInput);
  const brand = providerIcons[provider === "claude-code" ? "claude" : provider];
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(activity)) / 60000));
  const age = !Number.isFinite(minutes) ? "" : minutes < 1 ? "now" : minutes < 60 ? minutes + "m" :
    minutes < 1440 ? Math.floor(minutes / 60) + "h" : Math.floor(minutes / 1440) + "d";
  const status = settled ? "Settled" : failed ? "Failed" : needsInput ? "Needs input" : working ? "Working" : done ? "Done" : attention ? "Needs attention" : age;
  const project = item.projectDisplayName;
  const host = hosts.find(entry => entry.serverId === reference.hostId)?.label ?? item.name;
  const action = settled ? "Restore" : "Settle";
  return <View ref={cardRef} style={[
    s.card,
    { backgroundColor: card || selected || hover ? colors.surface2 : colors.surface0 },
    !settled && needsInput && { borderLeftWidth: 3, borderLeftColor: colors.statusWarning },
  ]}>
    <Pressable accessibilityRole="button" accessibilityLabel={[title, project, provider, status].join(", ")}
      accessibilityState={{ selected }} onPress={() => view.navigation.openAgent(reference)}
      onLongPress={() => { if (Platform.OS !== "web") { setMenuError(""); setMenuPage("main"); setMenuOpen(true); } }}
      onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
      style={{ paddingLeft: !settled && needsInput ? 7 : 10, paddingRight: 10, paddingVertical: settled ? 5 : 8 }}>
      <View style={s.line}>
        {settled || card ? <View style={[s.initials, { backgroundColor: settled ? colors.surface2 : "#38232c" }]}>
          <Text style={{ fontSize: 9, fontWeight: "700", color: settled ? colors.foregroundMuted : "#ff708c" }}>
            {project.slice(0, 2).toUpperCase()}
          </Text>
        </View> : <Icon name="Folder" size={12} color={colors.foregroundMuted} />}
        {settled ? <View style={s.grow}>
          <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: selected ? "600" : "400", color: colors.foreground }}>{title}</Text>
          <Text numberOfLines={1} style={[s.small, { color: colors.foregroundMuted }]}>{project}</Text>
        </View> : <Text numberOfLines={1} style={[s.small, s.grow, { color: colors.foregroundMuted }]}>{project}</Text>}
        <View style={{ marginRight: 25 }}>
          {settled ? <Text style={[s.small, { color: colors.foregroundMuted }]}>{age}</Text> :
            failed ? <Icon name="CircleX" size={14} color={colors.statusDanger} /> :
            needsInput ? <View style={s.status}>
              <Icon name="CircleAlert" size={14} color={colors.statusWarning} />
              <Text style={[s.statusLabel, { color: colors.statusWarning }]}>Needs input</Text>
            </View> :
            working ? <WorkingTime since={item.status === "running" ? item.statusEnteredAt : null} /> :
            done ? <View style={s.status}>
              <Icon name="CircleCheck" size={14} color={colors.statusSuccess} />
              <Text style={[s.statusLabel, { color: colors.statusSuccess }]}>Done</Text>
            </View> :
            attention ? <Icon name="CircleDot" size={12} color={colors.accent} /> :
            <Text style={[s.small, { color: colors.foregroundMuted }]}>{age}</Text>}
        </View>
      </View>
      {!settled && <>
        <Text numberOfLines={1} style={[s.title, { color: colors.foreground, fontWeight: selected || done || needsInput ? "600" : "400" }]}>{title}</Text>
        <View style={[s.line, { minHeight: 16 }]}>
          {card && <Icon name="Server" size={13} color={colors.foregroundMuted} />}
          <Text numberOfLines={1} style={[s.small, s.grow, { color: colors.foregroundMuted }]}>
            {card ? host : item.branch ? "\u2442  " + item.branch : item.name}
          </Text>
          <View accessibilityRole="image" accessibilityLabel={provider}>
            <Icon icon={brand ?? "Bot"} size={15} color={colors.foregroundMuted} />
          </View>
        </View>
      </>}
    </Pressable>
    <Modal transparent visible={menuOpen} animationType="fade" onRequestClose={() => setMenuOpen(false)}>
      <View style={s.menuBackdrop}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close chat menu" onPress={() => setMenuOpen(false)} style={s.menuDismiss} />
        <View accessibilityViewIsModal style={[s.menu, Platform.OS === "web" ? { position: "absolute", left: menuPosition.left, top: menuPosition.top } : null, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
          {menuPage === "main" && <>
            <Pressable accessibilityRole="button" style={s.menuItem} disabled={pending}
              onPress={() => { setMenuOpen(false); change(reference, !settled, title); }}>
              <Text style={{ color: colors.foreground }}>{settled ? "Restore thread" : "Settle thread"}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={s.menuItem} disabled={menuBusy} onPress={async () => {
              setMenuBusy(true); setMenuError("");
              try { await copyText(item.directory); setMenuOpen(false); }
              catch (cause) { setMenuError(cause instanceof Error ? cause.message : String(cause)); }
              finally { setMenuBusy(false); }
            }}><Text style={{ color: colors.foreground }}>Copy path</Text></Pressable>
            <Pressable accessibilityRole="button" style={s.menuItem} onPress={() => {
              setEditValue(item.title ?? item.name); setMenuError(""); setMenuPage("rename");
            }}><Text style={{ color: colors.foreground }}>Rename workspace</Text></Pressable>
            <Pressable accessibilityRole="button" style={s.menuItem} disabled={menuBusy} onPress={async () => {
              setMenuBusy(true); setMenuError("");
              try { await paseo.workspaces.ref(workspace).setPinned(!item.pinnedAt); setMenuOpen(false); }
              catch (cause) { setMenuError(cause instanceof Error ? cause.message : String(cause)); }
              finally { setMenuBusy(false); }
            }}><Text style={{ color: colors.foreground }}>{item.pinnedAt ? "Unpin workspace" : "Pin workspace"}</Text></Pressable>
            <Pressable accessibilityRole="button" style={s.menuItem} onPress={() => {
              setEditValue(""); setMenuError(""); setMenuPage("labels");
            }}><Text style={{ color: colors.foreground }}>Labels</Text></Pressable>
            <Pressable accessibilityRole="button" style={s.menuItem} onPress={() => {
              setMenuError(""); setMenuPage("archive");
            }}><Text style={{ color: colors.foreground }}>Archive workspace</Text></Pressable>
          </>}
          {menuPage === "rename" && <>
            <Text style={[s.message, { color: colors.foregroundMuted }]}>Workspace name</Text>
            <TextInput accessibilityLabel="Workspace name" value={editValue} onChangeText={setEditValue}
              autoFocus style={[s.menuInput, { color: colors.foreground, borderColor: colors.border }]} />
            <Pressable accessibilityRole="button" accessibilityLabel="Save workspace name" style={s.menuItem}
              disabled={menuBusy || !editValue.trim()} onPress={async () => {
                setMenuBusy(true); setMenuError("");
                try { await paseo.workspaces.ref(workspace).setTitle(editValue.trim()); setMenuOpen(false); }
                catch (cause) { setMenuError(cause instanceof Error ? cause.message : String(cause)); }
                finally { setMenuBusy(false); }
              }}><Text style={{ color: colors.foreground }}>Save</Text></Pressable>
          </>}
          {menuPage === "labels" && <>
            <Text style={[s.message, { color: colors.foregroundMuted }]}>Current workspace labels</Text>
            {item.labels.map(label => <Pressable key={label} accessibilityRole="button" style={s.menuItem}
              disabled={menuBusy} onPress={async () => {
                setMenuBusy(true); setMenuError("");
                try { await paseo.workspaces.ref(workspace).setLabel(label, { assigned: false }); }
                catch (cause) { setMenuError(cause instanceof Error ? cause.message : String(cause)); }
                finally { setMenuBusy(false); }
              }}><Text style={{ color: colors.foreground }}>Remove {label}</Text></Pressable>)}
            <TextInput accessibilityLabel="New label" placeholder="Add label" placeholderTextColor={colors.foregroundMuted}
              value={editValue} onChangeText={setEditValue} style={[s.menuInput, { color: colors.foreground, borderColor: colors.border }]} />
            <Pressable accessibilityRole="button" style={s.menuItem} disabled={menuBusy || !editValue.trim()} onPress={async () => {
              setMenuBusy(true); setMenuError("");
              try { await paseo.workspaces.ref(workspace).setLabel(editValue.trim(), { assigned: true }); setEditValue(""); }
              catch (cause) { setMenuError(cause instanceof Error ? cause.message : String(cause)); }
              finally { setMenuBusy(false); }
            }}><Text style={{ color: colors.foreground }}>Add label</Text></Pressable>
          </>}
          {menuPage === "archive" && <>
            <Text style={[s.message, { color: colors.foreground }]}>Archive this workspace and its chats?</Text>
            <Pressable accessibilityRole="button" style={s.menuItem} disabled={menuBusy} onPress={async () => {
              setMenuBusy(true); setMenuError("");
              try { await paseo.workspaces.ref(workspace).archive(); setMenuOpen(false); }
              catch (cause) { setMenuError(cause instanceof Error ? cause.message : String(cause)); }
              finally { setMenuBusy(false); }
            }}><Text style={{ color: colors.statusDanger }}>Archive workspace</Text></Pressable>
          </>}
          {!!menuError && <Text accessibilityRole="alert" style={[s.message, { color: colors.statusDanger }]}>{menuError}</Text>}
          <Pressable accessibilityRole="button" style={s.menuItem} onPress={() => setMenuOpen(false)}>
            <Text style={{ color: colors.foregroundMuted }}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
    <Pressable accessibilityRole="button" accessibilityLabel={action + " " + title}
      onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
      disabled={pending} onPress={() => change(reference, !settled, title)}
      style={[s.action, { opacity: pending ? 0.45 : 1 }]}>
      <Icon name={settled ? "Undo2" : "Check"} size={14} color={colors.foregroundMuted} />
    </Pressable>
  </View>;
}

function PopoverOption({ label, selected, colors, onPress }: {
  label: string; selected: boolean; colors: Colors; onPress: () => void;
}) {
  const [hover, setHover] = React.useState(false);
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }}
    onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
    onPress={onPress} style={[s.popoverRow, (selected || hover) && { backgroundColor: colors.surface2 }]}>
    <Icon name="Folder" size={14} color={colors.foregroundMuted} />
    <Text numberOfLines={1} style={[s.projectLabel, { color: colors.foreground }]}>{label}</Text>
    {selected && <Icon name="Check" size={13} color={colors.foreground} />}
  </Pressable>;
}

function ProjectChoice({ project, selected, colors, pick }: {
  project: ProjectRef; selected: boolean; colors: Colors; pick: (name: string) => void;
}) {
  const item = useProject(project);
  if (!item) return null;
  return <PopoverOption label={item.displayName} selected={selected} colors={colors}
    onPress={() => pick(item.displayName)} />;
}

function SettledProject({ project, chats, renderChat, colors }: {
  project: ProjectRef;
  chats: readonly AgentRef[];
  renderChat: (reference: AgentRef) => React.ReactNode;
  colors: Colors;
}) {
  const item = useProject(project);
  const [expanded, setExpanded] = React.useState<boolean | null>(null);
  const open = expanded ?? chats.length > 0;
  if (!item) return null;
  return <View>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
      accessibilityLabel={item.displayName + ", " + chats.length + " settled chats"}
      onPress={() => setExpanded(!open)} style={s.projectRow}>
      <Icon name="Folder" size={14} color={colors.foregroundMuted} />
      <Text numberOfLines={1} style={[s.projectLabel, { color: colors.foreground }]}>{item.displayName}</Text>
      <Text style={[s.small, { color: colors.foregroundMuted }]}>{chats.length}</Text>
      <Icon name={open ? "ChevronDown" : "ChevronRight"} size={12} color={colors.foregroundMuted} />
    </Pressable>
    {open && <View style={s.settledProjectChats}>
      {chats.length > 0 ? chats.map(renderChat) :
        <Text style={[s.message, { color: colors.foregroundMuted }]}>No settled chats yet</Text>}
    </View>}
  </View>;
}

function ShelfButton({ label, count, open, toggle, view }: {
  label: string; count: number; open: boolean; toggle: () => void; view: Props;
}) {
  const { colors } = view.theme;
  return <Pressable accessibilityRole="button" accessibilityLabel={label + ", " + count}
    accessibilityState={{ expanded: open }} onPress={toggle}
    style={[s.toggle, { minHeight: view.layout.compact ? 44 : 36, borderColor: colors.border }]}>
    <Text style={[s.label, s.grow, { color: colors.foregroundMuted }]}>{label}</Text>
    <Text style={[s.label, { color: colors.foregroundMuted }]}>{count}</Text>
    <Icon name={open ? "ChevronDown" : "ChevronRight"} size={12} color={colors.foregroundMuted} />
  </Pressable>;
}

function Inbox(view: Props) {
  const { colors } = view.theme;
  React.useEffect(installPopoverStyles, []);
  const paseo = usePaseo();
  const [scope, setScope] = React.useState<{ key: string; name: string } | null>(null);
  const [picker, setPicker] = React.useState(false);
  const [filterHover, setFilterHover] = React.useState(false);
  const [popoverPosition, setPopoverPosition] = React.useState<{ left: number; top: number } | null>(null);
  const filterRef = React.useRef<any>(null);
  const [projectSearch, setProjectSearch] = React.useState("");
  const [workingOpen, setWorkingOpen] = React.useState(true);
  const [settledOpen, setSettledOpen] = React.useState(true);
  const [sectionHeights, setSectionHeights] = React.useState<StoredSectionHeights>(loadSectionHeights);
  const [sectionsHeight, setSectionsHeight] = React.useState(0);
  const [errorHeight, setErrorHeight] = React.useState(0);
  const storedHeightsRef = React.useRef(sectionHeights);
  storedHeightsRef.current = sectionHeights;
  const inboxHeightRef = React.useRef(0);
  const workingHeightRef = React.useRef(0);
  const settledHeightRef = React.useRef(0);
  const dragSnapshotRef = React.useRef<DragSnapshot | null>(null);
  const dragDirtyRef = React.useRef(false);
  const [error, setError] = React.useState("");
  const [pending, setPending] = React.useState<ReadonlyMap<string, boolean>>(new Map());
  const locks = React.useRef(new Set<string>());
  const projects = useProjects({ orderBy: "displayName" });
  const showProjectSearch = projects.length > 5;
  const projectQuery = showProjectSearch ? projectSearch.trim().toLowerCase() : "";
  const matchingProjects = useProjects({
    orderBy: "displayName", where: project => project.displayName.toLowerCase().includes(projectQuery),
  });
  const selectedProject = projects.find(project => project.key === scope?.key);
  const pinnedWorkspaces = useWorkspaces({ where: item => item.pinnedAt !== null });
  const pinnedKeys = React.useMemo(() => new Set(pinnedWorkspaces.map(item => item.key)), [pinnedWorkspaces]);
  // Exclude background workspaces so their threads stay hidden from every shelf.
  const workspaceGroups = useWorkspaces({ where: item => !item.background, groupBy: item => item.project.key });
  const projectByWorkspace = React.useMemo(() => {
    const lookup = new Map<string, string>();
    for (const group of workspaceGroups) {
      for (const workspace of group.items) lookup.set(workspace.key, group.key);
    }
    return lookup;
  }, [workspaceGroups]);
  // Index non-background agents in visible workspaces so we only hide children whose parent is visible alongside them.
  const visibleAgentGroups = useAgents({
    where: agent => !agent.background && projectByWorkspace.has(agent.workspace.key),
    groupBy: agent => agent.workspace.key,
  });
  const workspaceByAgent = React.useMemo(() => {
    const lookup = new Map<string, string>();
    for (const group of visibleAgentGroups) {
      for (const agent of group.items) lookup.set(agent.key, group.key);
    }
    return lookup;
  }, [visibleAgentGroups]);
  const isSettled = (key: string, stored: unknown) => pending.get(key) ?? (stored === true);
  const shelves = useAgents({
    where: agent => {
      // Hide background helper agents from all top-level shelves.
      if (agent.background) return false;
      // Check workspace visibility before settled state so settled threads in background workspaces stay hidden.
      const projectKey = projectByWorkspace.get(agent.workspace.key);
      if (projectKey === undefined) return false;
      // Hide subagents whose parent is visible in the same workspace; keep cross-workspace and orphaned children reachable.
      if (agent.parentAgent && workspaceByAgent.get(agent.parentAgent.key) === agent.workspace.key) return false;
      // Keep settled threads available for the cross-project Settled drawer; scope Inbox and Working to the selected project.
      const settled = isSettled(agent.ref.key, agent.metadata?.[settledKey]);
      return settled || !selectedProject || projectKey === selectedProject.key;
    },
    orderBy: (left, right) => {
      const inputOrder = Number(isWaitingForInput(right)) - Number(isWaitingForInput(left));
      if (inputOrder) return inputOrder;
      const pinOrder = Number(pinnedKeys.has(right.workspace.key)) - Number(pinnedKeys.has(left.workspace.key));
      return pinOrder || right.createdAt.localeCompare(left.createdAt);
    },
    groupBy: agent => {
      if (isSettled(agent.ref.key, agent.metadata?.[settledKey])) {
        return "settled:" + (projectByWorkspace.get(agent.workspace.key) ?? "");
      }
      if (!isWaitingForInput(agent) && agent.attentionReason !== "error" && (agent.status === "running" || agent.status === "initializing")) return "working";
      return "inbox";
    },
  });

  function closePicker() {
    setPicker(false);
    setFilterHover(false);
    setProjectSearch("");
  }

  function togglePicker() {
    if (picker) {
      closePicker();
      return;
    }
    setFilterHover(false);
    setPopoverPosition(getPopoverPosition(filterRef.current, 236, 340));
    setPicker(true);
  }

  const change: Change = async (agent, settled, title) => {
    if (locks.current.has(agent.key)) return;
    locks.current.add(agent.key);
    setPending(previous => new Map(previous).set(agent.key, settled));
    setError("");
    try {
      await paseo.agents.ref(agent).setMetadata({ [settledKey]: settled || null });
    } catch (cause) {
      setError("Could not " + (settled ? "settle " : "restore ") + title + ". " +
        (cause instanceof Error ? cause.message : String(cause)));
    } finally {
      locks.current.delete(agent.key);
      setPending(previous => {
        const next = new Map(previous);
        next.delete(agent.key);
        return next;
      });
    }
  };

  const workingCount = shelves.find(group => group.key === "working")?.items.length ?? 0;
  const workingShown = workingCount > 0 && workingOpen;
  const resizable = Platform.OS === "web" && !view.layout.compact;
  const toggleHeight = view.layout.compact ? 44 : 36;
  const fixedChromeHeight = (workingCount > 0 ? toggleHeight : 0) + toggleHeight + (error ? errorHeight : 0);
  const resolvedHeights = resizable
    ? resolveSectionHeights({
        sectionsHeight,
        fixedChromeHeight,
        workingShown,
        settledOpen,
        stored: sectionHeights,
      })
    : { workingHeight: null, settledHeight: null, workingMaxAuto: null, settledMaxAuto: null, autoCap: null };

  React.useEffect(() => {
    const snapshot = dragSnapshotRef.current;
    if (!snapshot) return;
    if (snapshot.workingShown === workingShown && snapshot.settledOpen === settledOpen) return;
    dragSnapshotRef.current = null;
    if (dragDirtyRef.current) {
      dragDirtyRef.current = false;
      saveSectionHeights(storedHeightsRef.current);
    }
  }, [workingShown, settledOpen]);

  const captureDragSnapshot = (target: ResizableSection): DragSnapshot | null => {
    const startInbox = inboxHeightRef.current;
    const startWorking = workingShown ? workingHeightRef.current : 0;
    const startSettled = settledOpen ? settledHeightRef.current : 0;
    const openCount = 1 + (workingShown ? 1 : 0) + (settledOpen ? 1 : 0);
    const total = startInbox + startWorking + startSettled;
    if (total <= 0) return null;
    const settledCappedBelowAuto = settledOpen
      && storedHeightsRef.current.settled === null
      && resolvedHeights.settledMaxAuto !== null
      && resolvedHeights.autoCap !== null
      && resolvedHeights.settledMaxAuto < resolvedHeights.autoCap
      && startSettled >= resolvedHeights.settledMaxAuto - 1;
    return {
      target,
      workingShown,
      settledOpen,
      startInbox,
      startWorking,
      startSettled,
      settledCappedBelowAuto,
      initialStored: storedHeightsRef.current,
      minEach: Math.min(MIN_SECTION_HEIGHT, Math.floor(total / openCount)),
    };
  };

  const beginResize = (target: ResizableSection) => {
    dragDirtyRef.current = false;
    dragSnapshotRef.current = captureDragSnapshot(target);
  };

  const updateResize = (deltaY: number) => {
    const snapshot = dragSnapshotRef.current;
    if (!snapshot) return;
    const next = computeDragResize(snapshot, deltaY);
    dragDirtyRef.current = true;
    storedHeightsRef.current = next;
    setSectionHeights(next);
  };

  const finishResize = (didDrag: boolean) => {
    const shouldSave = didDrag && dragDirtyRef.current;
    dragSnapshotRef.current = null;
    dragDirtyRef.current = false;
    if (shouldSave) saveSectionHeights(storedHeightsRef.current);
  };

  const resetSection = (target: ResizableSection) => {
    const next: StoredSectionHeights = { ...storedHeightsRef.current, [target]: null };
    storedHeightsRef.current = next;
    setSectionHeights(next);
    saveSectionHeights(next);
  };

  const stepResize = (target: ResizableSection, deltaY: number) => {
    const snapshot = captureDragSnapshot(target);
    if (!snapshot) return;
    const next = computeDragResize(snapshot, deltaY);
    storedHeightsRef.current = next;
    setSectionHeights(next);
    saveSectionHeights(next);
  };

  const workingDrawerStyle = resolvedHeights.workingHeight !== null
    ? [s.drawerFixed, { height: resolvedHeights.workingHeight }]
    : resolvedHeights.workingMaxAuto !== null
      ? [s.drawerAuto, { maxHeight: resolvedHeights.workingMaxAuto }]
      : s.drawer;
  const settledDrawerStyle = resolvedHeights.settledHeight !== null
    ? [s.drawerFixed, { height: resolvedHeights.settledHeight }]
    : resolvedHeights.settledMaxAuto !== null
      ? [s.drawerAuto, { maxHeight: resolvedHeights.settledMaxAuto }]
      : s.drawer;
  const settledGroups = shelves.filter(group => group.key.startsWith("settled:"));
  const settledCount = settledGroups.reduce((total, group) => total + group.items.length, 0);
  const chatsByProject = new Map(settledGroups.map(group => [group.key.slice("settled:".length), group.items]));
  const projectKeys = new Set(projects.map(project => project.key));
  const otherSettledChats = settledGroups.flatMap(group =>
    projectKeys.has(group.key.slice("settled:".length)) ? [] : group.items);
  const renderChat = (reference: AgentRef, shelf: Shelf) =>
    <ThreadRow key={reference.key} reference={reference} shelf={shelf} pending={pending.has(reference.key)} change={change} view={view} />;
  const rows = (shelf: "inbox" | "working") => shelves.find(group => group.key === shelf)?.items.map(reference =>
    renderChat(reference, shelf));

  return <View testID="thread-inbox-layout" style={[s.panel, { backgroundColor: colors.surface0 }]}>
    <View style={[s.sectionHeader, { minHeight: view.layout.compact ? 40 : 32 }]}>
      <Text style={[s.label, s.grow, { color: colors.foregroundMuted }]}>Inbox</Text>
      {selectedProject && scope ? <View ref={filterRef} style={[s.filterChip, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
        <Pressable accessibilityRole="button"
          accessibilityLabel={"Filter by project, " + scope.name}
          accessibilityState={{ expanded: picker }} onPress={togglePicker}
          style={[s.filterChipTrigger, view.layout.compact && s.filterChipTriggerCompact]}>
          <Icon name="ListFilter" size={12} color={colors.foregroundMuted} />
          <Text numberOfLines={1} style={[s.filterChipLabel, { color: colors.foreground }]}>{scope.name}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Clear project filter" hitSlop={4}
          onPress={() => { setScope(null); closePicker(); }}
          style={[s.filterChipClear, view.layout.compact && s.filterChipClearCompact]}>
          <Icon name="X" size={12} color={colors.foregroundMuted} />
        </Pressable>
      </View> : <Pressable ref={filterRef} accessibilityRole="button" accessibilityLabel="Filter by project"
        accessibilityState={{ expanded: picker }} hitSlop={4}
        onHoverIn={() => setFilterHover(true)} onHoverOut={() => setFilterHover(false)}
        onPress={togglePicker}
        style={[
          s.filterIconButton,
          view.layout.compact && s.filterIconButtonCompact,
          (filterHover || picker) && { backgroundColor: colors.surface2 },
        ]}>
        <Icon name="ListFilter" size={14} color={picker || filterHover ? colors.foreground : colors.foregroundMuted} />
      </Pressable>}
    </View>
    <Modal transparent visible={picker} animationType="fade" onRequestClose={closePicker}>
      <View style={s.menuBackdrop}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close project filter" onPress={closePicker} style={s.menuDismiss} />
        <View testID="thread-inbox-project-popover" accessibilityViewIsModal style={[
          s.popover,
          Platform.OS === "web" && popoverPosition
            ? { position: "absolute", left: popoverPosition.left, top: popoverPosition.top }
            : null,
          { backgroundColor: colors.surface1, borderColor: colors.border },
        ]}>
          {showProjectSearch && <View style={[s.popoverSearch, { borderBottomColor: colors.border }]}>
            <Icon name="Search" size={13} color={colors.foregroundMuted} />
            <TextInput autoFocus accessibilityLabel="Filter projects" placeholder="Filter projects..."
              value={projectSearch} onChangeText={setProjectSearch} placeholderTextColor={colors.foregroundMuted}
              autoCorrect={false} autoCapitalize="none" style={[s.popoverSearchInput, { color: colors.foreground }]} />
            {projectSearch !== "" && <Pressable accessibilityRole="button" accessibilityLabel="Clear project search" hitSlop={4}
              onPress={() => setProjectSearch("")} style={[s.filterChipClear, view.layout.compact && s.filterChipClearCompact]}>
              <Icon name="X" size={12} color={colors.foregroundMuted} />
            </Pressable>}
          </View>}
          <ScrollView style={s.popoverList} contentContainerStyle={s.popoverListContent} keyboardShouldPersistTaps="handled">
            {(!projectQuery || "all projects".includes(projectQuery)) && <PopoverOption label="All projects"
              selected={!selectedProject} colors={colors} onPress={() => { setScope(null); closePicker(); }} />}
            {matchingProjects.map(project => <ProjectChoice key={project.key} project={project} colors={colors}
              selected={selectedProject?.key === project.key} pick={name => { setScope({ key: project.key, name }); closePicker(); }} />)}
            {matchingProjects.length === 0 && projectQuery !== "" && !"all projects".includes(projectQuery) &&
              <Text style={[s.message, { color: colors.foregroundMuted }]}>No matching projects</Text>}
            {projects.length === 0 && <Text style={[s.message, { color: colors.foregroundMuted }]}>No projects yet</Text>}
          </ScrollView>
        </View>
      </View>
    </Modal>
    <View style={s.sections} onLayout={event => setSectionsHeight(event.nativeEvent.layout.height)}>
      <ScrollView
        style={s.inboxScroll}
        contentContainerStyle={s.list}
        keyboardShouldPersistTaps="handled"
        onLayout={event => { inboxHeightRef.current = event.nativeEvent.layout.height; }}
      >
        {rows("inbox")}
      </ScrollView>
      {!!error && <Text accessibilityRole="alert"
        onLayout={event => setErrorHeight(event.nativeEvent.layout.height)}
        style={[s.message, { color: colors.statusDanger }]}>{error}</Text>}
      {workingCount > 0 && <>
        {resizable && workingOpen && (
          <SectionResizeHandle
            label="Resize Working section"
            colors={colors}
            onStart={() => beginResize("working")}
            onMove={updateResize}
            onEnd={finishResize}
            onReset={() => resetSection("working")}
            onStep={deltaY => stepResize("working", deltaY)}
          />
        )}
        <ShelfButton label="Working" count={workingCount} open={workingOpen} toggle={() => setWorkingOpen(open => !open)} view={view} />
        {workingOpen && <ScrollView
          style={workingDrawerStyle}
          contentContainerStyle={s.list}
          onLayout={event => { workingHeightRef.current = event.nativeEvent.layout.height; }}
        >{rows("working")}</ScrollView>}
      </>}
      {resizable && settledOpen && (
        <SectionResizeHandle
          label="Resize Settled section"
          colors={colors}
          onStart={() => beginResize("settled")}
          onMove={updateResize}
          onEnd={finishResize}
          onReset={() => resetSection("settled")}
          onStep={deltaY => stepResize("settled", deltaY)}
        />
      )}
      <ShelfButton label="Settled" count={settledCount} open={settledOpen} toggle={() => setSettledOpen(open => !open)} view={view} />
      {settledOpen && <ScrollView
        style={settledDrawerStyle}
        contentContainerStyle={s.list}
        keyboardShouldPersistTaps="handled"
        onLayout={event => { settledHeightRef.current = event.nativeEvent.layout.height; }}
      >
        {projects.map(project => <SettledProject key={project.key} project={project}
          chats={chatsByProject.get(project.key) ?? []} colors={colors}
          renderChat={reference => renderChat(reference, "settled")} />)}
        {otherSettledChats.map(reference => renderChat(reference, "settled"))}
        {projects.length === 0 && settledCount === 0 &&
          <Text style={[s.message, { color: colors.foregroundMuted }]}>No projects yet</Text>}
      </ScrollView>}
    </View>
  </View>;
}

const s = StyleSheet.create({
  panel: { flex: 1, minHeight: 0 },
  menuBackdrop: { flex: 1, justifyContent: "center", padding: 8 },
  menuDismiss: { ...StyleSheet.absoluteFillObject },
  menu: { width: 216, alignSelf: "center", borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingVertical: 6 },
  menuHeading: { paddingHorizontal: 16, paddingVertical: 8, fontSize: 12 },
  menuItem: { minHeight: 32, justifyContent: "center", paddingHorizontal: 16 },
  menuInput: { minHeight: 38, marginHorizontal: 16, paddingHorizontal: 8, borderWidth: 1, borderRadius: 6 },
  grow: { flex: 1, minWidth: 0 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 14, paddingRight: 10 },
  filterIconButton: { width: 26, height: 26, borderRadius: 6, alignItems: "center", justifyContent: "center" },
  filterIconButtonCompact: { width: 36, height: 36 },
  filterChip: { flexDirection: "row", alignItems: "center", borderRadius: 6, borderWidth: StyleSheet.hairlineWidth, maxWidth: 168 },
  filterChipTrigger: { flexDirection: "row", alignItems: "center", gap: 5, paddingLeft: 7, paddingRight: 4, minHeight: 24, maxWidth: 144 },
  filterChipTriggerCompact: { minHeight: 34 },
  filterChipLabel: { flexShrink: 1, fontSize: 12, fontWeight: "500" },
  filterChipClear: { width: 22, height: 24, alignItems: "center", justifyContent: "center" },
  filterChipClearCompact: { width: 32, height: 34 },
  popover: { width: 236, maxHeight: 340, alignSelf: "center", borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, overflow: "hidden",
    shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
  popoverSearch: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  popoverSearchInput: { flex: 1, minWidth: 0, minHeight: 34, fontSize: 13, paddingVertical: 6 },
  popoverList: { maxHeight: 296 },
  popoverListContent: { padding: 4 },
  popoverRow: { minHeight: 30, flexDirection: "row", gap: 8, alignItems: "center", paddingHorizontal: 8, borderRadius: 6 },
  projectRow: { minHeight: 32, flexDirection: "row", gap: 8, alignItems: "center", paddingHorizontal: 8, borderRadius: 4 },
  settledProjectChats: { paddingLeft: 12 },
  projectLabel: { flex: 1, fontSize: 13, fontWeight: "500" },
  list: { paddingHorizontal: 6, paddingVertical: 4 },
  card: { marginHorizontal: 4, marginVertical: 1, borderRadius: 6 },
  line: { flexDirection: "row", alignItems: "center", minHeight: 20, gap: 6 },
  initials: { minWidth: 18, borderRadius: 4, height: 16, justifyContent: "center", alignItems: "center" },
  status: { flexDirection: "row", alignItems: "center", gap: 4 },
  statusLabel: { fontSize: 12, fontWeight: "600" },
  title: { fontSize: 14, lineHeight: 20, marginVertical: 2 },
  small: { fontSize: 11, lineHeight: 16 },
  action: { position: "absolute", right: 2, top: 2, width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  toggle: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14 },
  label: { fontSize: 12, fontWeight: "500" },
  sections: { flex: 1, minHeight: 0 },
  inboxScroll: { flex: 1, minHeight: 0, minWidth: 0 },
  resizeAnchor: { height: 0, zIndex: 10, overflow: "visible" },
  resizeHitArea: { position: "absolute", top: -4, left: 0, right: 0, height: 9, justifyContent: "center" },
  resizeLine: { height: 2, backgroundColor: "transparent" },
  drawer: { flexGrow: 0, maxHeight: "40%" },
  drawerAuto: { flexGrow: 0 },
  drawerFixed: { flexGrow: 0, flexShrink: 0 },
  message: { padding: 8, fontSize: 12 },
});

export default function contribute(client: PluginClientContext) {
  return client.addSidebarView({ id: "inbox", title: "T3-Sidebar", Component: Inbox });
}
