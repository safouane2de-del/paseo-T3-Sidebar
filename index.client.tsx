import * as React from "react";
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import {
  useAgent, useAgents, useComposers, useHosts, usePaseo, useProject, useProjects, useWorkspace, useWorkspaces,
  type AgentRef, type PluginClientContext, type PluginSidebarViewProps, type ProjectRef, type WorkspaceRef,
} from "@getpaseo/plugin/client";
import type { PluginAgentSnapshot, PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { FlatList, Icon, copyText } from "@getpaseo/plugin/client/ui";
import {
  dockNavigation, elementTop, navigateHistory, onCardPointer, openAddProject, viewportSize,
} from "./client/web";
import { projectBadgeColors } from "./client/project-color";
import { pinFilled } from "./client/pin-icon";
import { providerIcons } from "./client/provider-icons";
import { SwipeRow } from "./client/swipe-row";
import { Collapse, useLingering } from "./client/collapse";
import { TypeScaleContext, typeScaleFor, useTypeScale } from "./client/typography";

const settledKey = "thread-inbox.settled";
/** No longer written; still cleared on restore so older settles do not leave it behind. */
const settledAtKey = "thread-inbox.settledAt";
const snoozedUntilKey = "thread-inbox.snoozedUntil";
/** A chat name given in this sidebar. Paseo does not let plugins change an agent's own title. */
const chatNameKey = "thread-inbox.name";
type Props = PluginSidebarViewProps;
type Colors = Props["theme"]["colors"];
type Shelf = "inbox" | "working" | "settled" | "snoozed";

function snoozeChoices() {
  const now = new Date();
  const clock = (value: Date) => value.getHours() + ":" + String(value.getMinutes()).padStart(2, "0");
  const next = (dayOffset: number, hours: number) => {
    const value = new Date(now);
    value.setDate(value.getDate() + dayOffset);
    value.setHours(hours, 0, 0, 0);
    return value;
  };
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const nextMonday = new Date(now);
  nextMonday.setDate(nextMonday.getDate() + (((8 - nextMonday.getDay()) % 7) || 7));
  nextMonday.setHours(9, 0, 0, 0);
  const evening = next(0, 18);
  const choices = [
    { label: "In 1 hour (" + clock(new Date(now.getTime() + 3600e3)) + ")", until: new Date(now.getTime() + 3600e3).toISOString() },
    { label: "In 3 hours (" + clock(new Date(now.getTime() + 3 * 3600e3)) + ")", until: new Date(now.getTime() + 3 * 3600e3).toISOString() },
  ];
  if (evening > now) choices.push({ label: "This evening (" + clock(evening) + ")", until: evening.toISOString() });
  choices.push({ label: "Tomorrow (" + clock(next(1, 9)) + ")", until: next(1, 9).toISOString() });
  choices.push({ label: "Next week (" + weekdays[nextMonday.getDay()] + " " + clock(nextMonday) + ")", until: nextMonday.toISOString() });
  return choices;
}

function parseSnoozeDuration(input: string): number | null {
  const match = /^(\d+(?:[.,]\d+)?)(m|min|h|hr|d)?$/.exec(input.trim().toLowerCase());
  if (!match) return null;
  const amount = Number(match[1].replace(",", "."));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const factor = match[2] === "m" || match[2] === "min" ? 60e3 : match[2] === "d" ? 86400e3 : 3600e3;
  return Math.round(amount * factor);
}
type Change = (reference: AgentRef, settled: boolean, title: string) => void;
/** Clears settled and snoozed state so a chat returns to the inbox. */
type Revive = (reference: AgentRef) => Promise<void>;
/** Child agents by `childrenKey(workspace, parent id)`, built once for the whole sidebar. */
type ChildrenOf = ReadonlyMap<string, readonly AgentRef[]>;
const noChildren: readonly AgentRef[] = Object.freeze([]);
/** Open chats by workspace key, newest first, for workspaces with more than one; they share one card. */
type ChatsOf = ReadonlyMap<string, readonly AgentRef[]>;
/**
 * Spawned agents name their parent through parentAgent or, on older hosts, the paseo.parent-agent-id label.
 * Only children in the parent's own workspace count, so a thread started in another project keeps its own cell.
 */
const parentIdOf = (agent: PluginAgentSnapshot) => agent.parentAgent?.id ?? agent.labels?.["paseo.parent-agent-id"] ?? null;
const childrenKey = (workspaceKey: string, parentId: string) => workspaceKey + "\n" + parentId;

/** Short span such as "now", "5m", "3h" or "2d"; empty for an invalid value. */
function formatSpan(milliseconds: number, round: (value: number) => number): string {
  if (!Number.isFinite(milliseconds)) return "";
  if (milliseconds < 60e3) return "now";
  const minutes = round(milliseconds / 60e3);
  if (minutes < 60) return minutes + "m";
  if (minutes < 1440) return round(minutes / 60) + "h";
  return round(minutes / 1440) + "d";
}

/** Time since an ISO timestamp, rounded down. */
const formatAge = (since: string) => formatSpan(Date.now() - Date.parse(since), Math.floor);

/** Time until an ISO timestamp, rounded up. */
const formatRemaining = (until: string) => formatSpan(Date.parse(until) - Date.now(), Math.ceil);

/** The status rules shared by thread cards, subagent cells and shelf grouping. */
function agentPhase(agent: Pick<PluginAgentSnapshot, "status" | "attentionReason">) {
  const failed = agent.status === "error" || agent.attentionReason === "error";
  return {
    failed,
    working: !failed && (agent.status === "running" || agent.status === "initializing"),
    done: (agent.status === "idle" && agent.attentionReason === "finished") || agent.status === "closed",
  };
}

/** The name given in this sidebar, else Paseo's title. */
function chatTitle(agent: Pick<PluginAgentSnapshot, "title" | "metadata">, fallback = "Untitled thread") {
  const name = agent.metadata?.[chatNameKey];
  return (typeof name === "string" && name) || agent.title || fallback;
}

const providerBrand = (provider: string) => providerIcons[provider === "claude-code" ? "claude" : provider];

const errorText = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

/** Right-hand status of a thread or subagent: failed, working timer, done, attention dot, or age. */
function StatusIndicator({ failed, working, done, attention, age, workingSince, colors }: {
  failed: boolean; working: boolean; done: boolean; attention: boolean; age: string;
  workingSince: string | null; colors: Colors;
}) {
  const { t, icon } = useTypeScale();
  if (failed) return <Icon name="CircleX" size={icon(14)} color={colors.statusDanger} />;
  if (working) return <WorkingTime since={workingSince} />;
  if (done) return <View style={s.status}>
    <Icon name="CircleCheck" size={icon(14)} color={colors.statusSuccess} />
    <Text style={[t.statusLabel, { color: colors.statusSuccess }]}>Done</Text>
  </View>;
  if (attention) return <Icon name="CircleDot" size={icon(12)} color={colors.accent} />;
  return <Text style={[t.small, { color: colors.foregroundMuted }]}>{age}</Text>;
}

const hoveredThread = { key: null as string | null, listeners: new Set<(key: string | null) => void>() };

function setHoveredThread(key: string | null) {
  if (hoveredThread.key === key) return;
  hoveredThread.key = key;
  for (const listener of hoveredThread.listeners) listener(key);
}

/** One interval per period shared by every subscriber, instead of one timer per row. */
const clocks = new Map<number, { timer: ReturnType<typeof setInterval>; listeners: Set<() => void> }>();

function subscribeClock(period: number, listener: () => void) {
  let clock = clocks.get(period);
  if (!clock) {
    const listeners = new Set<() => void>();
    clock = { listeners, timer: setInterval(() => { for (const notify of listeners) notify(); }, period) };
    clocks.set(period, clock);
  }
  clock.listeners.add(listener);
  return () => {
    clock.listeners.delete(listener);
    if (clock.listeners.size === 0) { clearInterval(clock.timer); clocks.delete(period); }
  };
}

/** The current time, refreshed every `period` ms; pass null to stop ticking. */
function useNow(period: number | null) {
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => period == null ? undefined : subscribeClock(period, () => setNow(Date.now())), [period]);
  return now;
}

function WorkingTime({ since }: { since: string | null }) {
  const { t, icon } = useTypeScale();
  const [mounted] = React.useState(Date.now);
  const now = useNow(1000);
  const start = Date.parse(since ?? "");
  const seconds = Math.max(0, Math.floor((now - (Number.isFinite(start) ? start : mounted)) / 1000));
  const duration = seconds < 60 ? seconds + "s" : Math.floor(seconds / 60) + "m " + seconds % 60 + "s";
  return <View style={s.status}>
    <ActivityIndicator size={icon(13)} color="#469fff" />
    <Text style={[t.statusLabel, { color: "#469fff", fontVariant: ["tabular-nums"] }]}>{duration}</Text>
  </View>;
}

function MenuRow({ label, colors, icon, danger, muted, chevron, disabled, highlight, onPress, onHoverIn }: {
  label: string; colors: Colors; icon?: string; danger?: boolean; muted?: boolean; chevron?: boolean;
  disabled?: boolean; highlight?: boolean; onPress: (top: number) => void; onHoverIn?: (top: number) => void;
}) {
  const [hover, setHover] = React.useState(false);
  const { t } = useTypeScale();
  const rowRef = React.useRef<any>(null);
  const rowTop = () => elementTop(rowRef.current);
  return <View ref={rowRef}>
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
      onPress={() => onPress(rowTop())}
      onHoverIn={() => { setHover(true); onHoverIn?.(rowTop()); }} onHoverOut={() => setHover(false)}
      style={[s.menuItem, t.menuItem, (hover || highlight === true) && { backgroundColor: colors.surface2 }]}>
      {icon ? <Icon name={icon} size={14} color={danger ? colors.statusDanger : colors.foregroundMuted} /> : null}
      <Text numberOfLines={1} style={[t.menuText, { flex: 1,
        color: danger ? colors.statusDanger : muted ? colors.foregroundMuted : colors.foreground }]}>{label}</Text>
      {chevron ? <Icon name="ChevronRight" size={14} color={colors.foregroundMuted} /> : null}
    </Pressable>
  </View>;
}

function MenuDivider({ colors }: { colors: Colors }) {
  return <View style={[s.menuDivider, { backgroundColor: colors.border }]} />;
}

/** The leading chevron that folds a chat's subagents open; a rounded button that lights up on hover. */
function FoldChevron({ count, open, toggle, colors }: {
  count: number; open: boolean; toggle: () => void; colors: Colors;
}) {
  const [hover, setHover] = React.useState(false);
  const { t, icon } = useTypeScale();
  // Rows already take surface2 on hover, so the button steps up to the border tone.
  return <Pressable accessibilityRole="button" accessibilityLabel={count + " subagents"}
    accessibilityState={{ expanded: open }} onPress={toggle}
    onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
    hitSlop={6} style={[s.initials, t.initials, hover && { backgroundColor: colors.border }]}>
    <Icon name={open ? "ChevronDown" : "ChevronRight"} size={icon(13)} color={hover ? colors.foreground : colors.foregroundMuted} />
  </Pressable>;
}

function SubagentRow({ reference, view }: { reference: AgentRef; view: Props }) {
  const agent = useAgent(reference);
  if (!agent) return null;
  return <SubagentCell reference={reference} workspace={agent.workspace} view={view}
    title={chatTitle(agent, "Subagent")} provider={agent.provider} activity={agent.lastActivityAt}
    {...agentPhase(agent)} attention={agent.requiresAttention} />;
}

/** A compact, indented cell for one child agent in the unfolded subagent list. */
function SubagentCell({ reference, workspace, view, title, provider, activity, working, failed, done, attention }: {
  reference: AgentRef; workspace: WorkspaceRef; view: Props; title: string; provider: string; activity: string;
  working: boolean; failed: boolean; done: boolean; attention: boolean;
}) {
  const { colors } = view.theme;
  const item = useWorkspace(workspace);
  const { t, icon } = useTypeScale();
  const [hover, setHover] = React.useState(false);
  const selected = view.active.agent?.key === reference.key;
  const brand = providerBrand(provider);
  const age = formatAge(activity);
  const status = failed ? "Failed" : working ? "Working" : done ? "Done" : attention ? "Needs attention" : age;
  return <Pressable accessibilityRole="button" accessibilityLabel={[title, provider, status].join(", ")}
    accessibilityState={{ selected }} onPress={() => view.navigation.openAgent(reference)}
    onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
    style={[s.subagentRow, { backgroundColor: selected || hover ? colors.surface2 : "transparent" }]}>
    <Text numberOfLines={1} style={[t.subagentTitle, s.grow,
      { color: colors.foreground, fontWeight: selected || done ? "600" : "400" }]}>{title}</Text>
    <View accessibilityRole="image" accessibilityLabel={provider}>
      <Icon icon={brand ?? "Bot"} size={icon(13)} color={colors.foregroundMuted} />
    </View>
    <StatusIndicator failed={failed} working={working} done={done} attention={attention} age={age}
      workingSince={item?.status === "running" ? item.statusEnteredAt : null} colors={colors} />
  </Pressable>;
}

/**
 * One chat of a shared workspace card on a single line: title, branch, agent. A running chat's title turns
 * blue; the card above carries the time. On hover the settle tick takes the agent icon's place, and touch
 * layouts settle with a swipe.
 */
function WorkspaceChatRow({ reference, item, view, pending, change, subagents, indent }: {
  reference: AgentRef; item: PluginWorkspaceSnapshot; view: Props; pending: boolean; change: Change;
  subagents: readonly AgentRef[];
  /** Some chat on the card has subagents, so every row keeps the chevron's column. */
  indent: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const agent = useAgent(reference);
  const { t, icon, compact } = useTypeScale();
  const [hover, setHover] = React.useState(false);
  const [settleHover, setSettleHover] = React.useState(false);
  // Hover is read from the whole row, so moving onto the tick does not hide it.
  const rowRef = React.useRef<any>(null);
  const hasAgent = agent != null;
  const [menuAnchor, setMenuAnchor] = React.useState<{ x: number; y: number } | null>(null);
  React.useEffect(() => onCardPointer(rowRef.current, {
    contextMenu: setMenuAnchor, enter: () => setHover(true), leave: () => setHover(false),
  }), [hasAgent]);
  if (!agent) return null;
  const { colors } = view.theme;
  const { failed, working, done } = agentPhase(agent);
  const attention = agent.requiresAttention && !done;
  const title = chatTitle(agent);
  const selected = view.active.agent?.key === reference.key;
  const status = failed ? "Failed" : working ? "Working" : done ? "Done" : attention ? "Needs attention" : "";
  const brand = providerBrand(agent.provider);
  const swipe = compact || Platform.OS !== "web";
  const showTick = !swipe && hover;
  const settle = () => change(reference, true, title);
  return <>
  <SwipeRow enabled={swipe} locked={pending} label="Settle" icon="Check"
    tint={colors.statusSuccess} tintForeground="#fff" idle={colors.surface2} idleForeground={colors.foregroundMuted}
    onCommit={settle}>
    <View ref={rowRef} style={[s.line, s.chatRow, indent && s.chatRowIndent,
      { backgroundColor: selected || hover ? colors.surface2 : "transparent" }]}>
      {subagents.length > 0 ? <FoldChevron count={subagents.length} open={open}
        toggle={() => setOpen(value => !value)} colors={colors} /> : indent && <View style={[s.initials, t.initials]} />}
      <Pressable accessibilityRole="button" accessibilityLabel={[title, agent.provider, status].filter(Boolean).join(", ")}
        accessibilityState={{ selected }} onPress={() => view.navigation.openAgent(reference)}
        onLongPress={() => { if (swipe) setMenuAnchor({ x: 0, y: 0 }); }}
        style={[s.line, s.grow, s.chatPress, indent && { paddingLeft: 2 }]}>
        <Text numberOfLines={1} style={[t.subagentTitle, s.grow, {
          color: working ? "#469fff" : failed ? colors.statusDanger : colors.foreground,
          fontWeight: selected || done ? "600" : "400",
        }]}>{title}</Text>
        {attention && <Icon name="CircleDot" size={icon(10)} color={colors.accent} />}
        {!!item.branch && <Text numberOfLines={1} style={[t.small, s.shrink, { color: colors.foregroundMuted }]}>
          {"\u2442 " + item.branch}
        </Text>}
        {!showTick && <View accessibilityRole="image" accessibilityLabel={agent.provider} style={s.chatIcon}>
          <Icon icon={brand ?? "Bot"} size={icon(13)} color={colors.foregroundMuted} />
        </View>}
      </Pressable>
      {showTick && <Pressable accessibilityRole="button" accessibilityLabel={"Settle " + title} disabled={pending}
        onPress={settle} onHoverIn={() => setSettleHover(true)} onHoverOut={() => setSettleHover(false)}
        style={[s.chatIcon, { opacity: pending ? 0.45 : 1 }]}>
        <Icon name="Check" size={icon(13)} color={settleHover ? colors.statusSuccess : colors.foregroundMuted} />
      </Pressable>}
    </View>
  </SwipeRow>
  {menuAnchor && <ThreadMenu reference={reference} workspace={agent.workspace} item={item} title={title}
    settled={false} snoozed={false} pending={pending} change={change} anchor={menuAnchor}
    compact={view.layout.compact} colors={colors} onClose={() => setMenuAnchor(null)} covers="chat" />}
  {subagents.length > 0 && <Collapse open={open} style={s.chatSubagents}>
    {subagents.map(child => <SubagentRow key={child.key} reference={child} view={view} />)}
  </Collapse>}
  </>;
}

/** The newest activity of a shared card's chats, as an age. */
function SharedAge({ chats, colors }: { chats: readonly AgentRef[]; colors: Colors }) {
  const keys = React.useMemo(() => new Set(chats.map(chat => chat.key)), [chats]);
  const [latest] = useAgents({
    where: agent => keys.has(agent.ref.key),
    orderBy: (left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt),
  });
  return latest ? <AgentAge reference={latest} colors={colors} /> : null;
}

function AgentAge({ reference, colors }: { reference: AgentRef; colors: Colors }) {
  const { t } = useTypeScale();
  const activity = useAgent(reference, agent => agent.lastActivityAt);
  useNow(60000);
  return activity ? <Text style={[t.small, { color: colors.foregroundMuted }]}>{formatAge(activity)}</Text> : null;
}

/**
 * Brings a settled or snoozed chat back to the inbox when the user starts a new draft in it. Only the
 * empty-to-non-empty transition counts, so a draft that was already there when the chat was settled
 * does not undo the settle.
 */
function DraftReviver({ reference, revive }: { reference: AgentRef; revive: Revive }) {
  const composers = useComposers({ agentId: reference.id });
  const hasDraft = (composers.find(entry => entry.context === "agent")?.prompt.trim() ?? "") !== "";
  const hadDraft = React.useRef<boolean | null>(null);
  React.useEffect(() => {
    const before = hadDraft.current;
    hadDraft.current = hasDraft;
    if (before === false && hasDraft) void revive(reference);
  }, [hasDraft, reference, revive]);
  return null;
}

const ThreadRow = React.memo(function ThreadRow({ reference, shelf, pending, change, revive, notify, view, childrenOf,
  chatsOf, pendingKeys }: {
  reference: AgentRef; shelf: Shelf; pending: boolean; change: Change; revive: Revive; childrenOf: ChildrenOf;
  chatsOf: ChatsOf; pendingKeys: ReadonlyMap<string, boolean>;
  notify: (message: string) => void; view: Props;
}) {
  const agent = useAgent(reference);
  if (!agent) return null;
  const { failed, done } = agentPhase(agent);
  const snoozeStored = agent.metadata?.[snoozedUntilKey];
  return <ThreadCard reference={reference} workspace={agent.workspace} shelf={shelf} pending={pending}
    change={change} revive={revive} notify={notify} view={view} title={chatTitle(agent)}
    subagents={childrenOf.get(childrenKey(agent.workspace.key, reference.id)) ?? noChildren} provider={agent.provider}
    chats={shelf === "inbox" || shelf === "working" ? chatsOf.get(agent.workspace.key) ?? noChildren : noChildren}
    childrenOf={childrenOf}
    pendingKeys={pendingKeys}
    activity={agent.lastActivityAt} failed={failed} done={done} attention={agent.requiresAttention && !done}
    snoozedUntil={typeof snoozeStored === "string" ? snoozeStored : null} />;
});

/** Menu panel width; must match s.menuPanel. */
const menuWidth = 216;
/** A flyout sheet opens this far to the side of the main menu: one panel width plus a gap. */
const flyoutOffset = menuWidth + 6;
const viewportMargin = 8;
/** Tallest the main menu and a sheet get, used to keep them on screen. */
const menuMaxHeight = 340;
const sheetMaxHeight = 300;

type MenuSheet = "snooze" | "custom" | "labels" | "rename" | "renameChat" | "archive";

/**
 * The chat context menu. `covers` says what it acts on: a single-chat card stands for its chat and its
 * workspace, a shared card for the workspace alone, and a row on it for one chat.
 * Mounted only while open, so its sheets are not built for every row. On wide web
 * layouts sheets fly out beside the menu; elsewhere they replace it.
 */
function ThreadMenu({ reference, workspace, item, title, settled, snoozed, pending, change, anchor, compact, colors, onClose,
  covers }: {
  reference: AgentRef; workspace: WorkspaceRef; item: PluginWorkspaceSnapshot; title: string; covers: "both" | "workspace" | "chat";
  settled: boolean; snoozed: boolean; pending: boolean; change: Change; anchor: { x: number; y: number };
  compact: boolean; colors: Colors; onClose: () => void;
}) {
  const paseo = usePaseo();
  const { t } = useTypeScale();
  const [menuError, setMenuError] = React.useState("");
  const originalTitle = useAgent(reference, agent => agent.title);
  const [sheet, setSheet] = React.useState<MenuSheet | null>(null);
  const [sheetTop, setSheetTop] = React.useState(viewportMargin);
  const [editValue, setEditValue] = React.useState("");
  const [menuBusy, setMenuBusy] = React.useState(false);
  const flyoutMode = Platform.OS === "web" && !compact;
  const viewport = viewportSize();
  const menuPosition = {
    left: Math.max(viewportMargin, Math.min(anchor.x, viewport.width - menuWidth - viewportMargin)),
    top: Math.max(viewportMargin, Math.min(anchor.y, viewport.height - menuMaxHeight)),
  };
  const flyoutFitsRight = menuPosition.left + 2 * flyoutOffset <= viewport.width;
  const openSheet = (next: MenuSheet, top: number) => {
    // Re-hovering the row of the open sheet must not discard what the user typed in it.
    if (next === sheet) return;
    if (next === "rename") setEditValue(item.title ?? item.name);
    if (next === "renameChat") setEditValue(title);
    if (next === "labels") setEditValue("");
    if (flyoutMode) setSheetTop(Math.max(viewportMargin, Math.min(top, viewport.height - sheetMaxHeight)));
    setSheet(next);
  };
  const clearSheet = () => setSheet(null);
  const closeMenu = onClose;
  const applySnooze = async (until: string | null) => {
    setMenuBusy(true); setMenuError("");
    try { await paseo.agents.ref(reference).setMetadata({ [snoozedUntilKey]: until }); closeMenu(); }
    catch (cause) { setMenuError(errorText(cause)); }
    finally { setMenuBusy(false); }
  };
  const errorNode = !!menuError && <Text accessibilityRole="alert" style={[t.message, { color: colors.statusDanger }]}>{menuError}</Text>;
  const mainMenu = <>
    {covers !== "chat" && <MenuRow colors={colors} disabled={menuBusy} onHoverIn={flyoutMode ? clearSheet : undefined}
      label={item.pinnedAt ? "Unpin workspace" : "Pin workspace"}
      onPress={async () => {
        setMenuBusy(true); setMenuError("");
        try { await paseo.workspaces.ref(workspace).setPinned(!item.pinnedAt); closeMenu(); }
        catch (cause) { setMenuError(errorText(cause)); }
        finally { setMenuBusy(false); }
      }} />}
    {/* A shared workspace card stands for several chats; each has a menu on its own row. */}
    {covers !== "workspace" && <>
    <MenuRow colors={colors} disabled={pending || menuBusy} onHoverIn={flyoutMode ? clearSheet : undefined}
      label={snoozed ? "Wake thread" : settled ? "Restore thread" : "Settle thread"}
      onPress={() => {
        if (snoozed) { void applySnooze(null); return; }
        closeMenu(); change(reference, !settled, title);
      }} />
    <MenuRow colors={colors} chevron highlight={sheet === "snooze"} label="Snooze"
      onHoverIn={flyoutMode ? top => openSheet("snooze", top) : undefined}
      onPress={top => {
        if (flyoutMode && sheet === "snooze") { setSheet(null); return; }
        openSheet("snooze", top);
      }} />
    <MenuRow colors={colors} chevron highlight={sheet === "renameChat"} label="Rename"
      onHoverIn={flyoutMode ? top => openSheet("renameChat", top) : undefined}
      onPress={top => openSheet("renameChat", top)} />
    </>}
    {covers !== "chat" && <>
    <MenuDivider colors={colors} />
    <MenuRow colors={colors} disabled={menuBusy} label="Copy path" onHoverIn={flyoutMode ? clearSheet : undefined}
      onPress={async () => {
        setMenuBusy(true); setMenuError("");
        try { await copyText(item.directory); closeMenu(); }
        catch (cause) { setMenuError(errorText(cause)); }
        finally { setMenuBusy(false); }
      }} />
    {covers === "workspace" && <MenuRow colors={colors} chevron highlight={sheet === "rename"} label="Rename workspace"
      onHoverIn={flyoutMode ? top => openSheet("rename", top) : undefined}
      onPress={top => openSheet("rename", top)} />}
    <MenuRow colors={colors} chevron highlight={sheet === "labels"} label="Labels"
      onHoverIn={flyoutMode ? top => openSheet("labels", top) : undefined}
      onPress={top => openSheet("labels", top)} />
    <MenuDivider colors={colors} />
    <MenuRow colors={colors} chevron danger icon="Trash2" highlight={sheet === "archive"} label="Archive workspace"
      onHoverIn={flyoutMode ? top => openSheet("archive", top) : undefined}
      onPress={top => openSheet("archive", top)} />
    </>}
  </>;
  const snoozeSheet = <>
    <Text style={[t.message, { color: colors.foregroundMuted }]}>Hide this chat until</Text>
    {snoozeChoices().map(choice =>
      <MenuRow key={choice.label} colors={colors} disabled={menuBusy} label={choice.label}
        onPress={() => { void applySnooze(choice.until); }} />)}
    <MenuDivider colors={colors} />
    <Pressable accessibilityRole="button" accessibilityLabel="Custom snooze"
      onPress={() => { setEditValue(""); setMenuError(""); setSheet("custom"); }}
      style={[s.menuPrimary, { backgroundColor: colors.accent }]}>
      <Text style={{ color: colors.accentForeground, fontWeight: "600" }}>Custom…</Text>
    </Pressable>
  </>;
  const customSheet = <>
    <Text style={[t.message, { color: colors.foregroundMuted }]}>Snooze for</Text>
    <TextInput accessibilityLabel="Custom duration" value={editValue} onChangeText={setEditValue} autoFocus
      placeholder="45m, 2h, 1d" placeholderTextColor={colors.foregroundMuted} autoCorrect={false} autoCapitalize="none"
      style={[s.menuInput, t.searchInput, { color: colors.foreground, borderColor: colors.border }]} />
    <Pressable accessibilityRole="button" accessibilityLabel="Start snooze" disabled={menuBusy}
      onPress={() => {
        const duration = parseSnoozeDuration(editValue);
        if (duration == null) { setMenuError("Use a duration like 45m, 2h or 1d"); return; }
        void applySnooze(new Date(Date.now() + duration).toISOString());
      }}
      style={[s.menuPrimary, { backgroundColor: colors.accent, opacity: menuBusy ? 0.6 : 1 }]}>
      <Text style={{ color: colors.accentForeground, fontWeight: "600" }}>Snooze</Text>
    </Pressable>
  </>;
  const labelsSheet = <>
    <Text style={[t.message, { color: colors.foregroundMuted }]}>Current workspace labels</Text>
    {item.labels.map(label => <MenuRow key={label} colors={colors} disabled={menuBusy} label={"Remove " + label}
      onPress={async () => {
        setMenuBusy(true); setMenuError("");
        try { await paseo.workspaces.ref(workspace).setLabel(label, { assigned: false }); }
        catch (cause) { setMenuError(errorText(cause)); }
        finally { setMenuBusy(false); }
      }} />)}
    <TextInput accessibilityLabel="New label" placeholder="Add label" placeholderTextColor={colors.foregroundMuted}
      value={editValue} onChangeText={setEditValue} style={[s.menuInput, t.searchInput, { color: colors.foreground, borderColor: colors.border }]} />
    <MenuRow colors={colors} disabled={menuBusy || !editValue.trim()} label="Add label"
      onPress={async () => {
        setMenuBusy(true); setMenuError("");
        try { await paseo.workspaces.ref(workspace).setLabel(editValue.trim(), { assigned: true }); setEditValue(""); }
        catch (cause) { setMenuError(errorText(cause)); }
        finally { setMenuBusy(false); }
      }} />
  </>;
  const renameWorkspace = async () => {
    const name = editValue.trim();
    if (menuBusy || !name) return;
    setMenuBusy(true); setMenuError("");
    try { await paseo.workspaces.ref(workspace).setTitle(name); closeMenu(); }
    catch (cause) { setMenuError(errorText(cause)); }
    finally { setMenuBusy(false); }
  };
  // An empty name, or Paseo's own title, drops the given name so the chat follows Paseo's title again.
  // A single-chat card stands for its workspace too, so a new name goes to both.
  const renameChat = async () => {
    if (menuBusy) return;
    const name = editValue.trim();
    setMenuBusy(true); setMenuError("");
    try {
      await paseo.agents.ref(reference).setMetadata({ [chatNameKey]: name && name !== originalTitle ? name : null });
      if (covers === "both" && name && name !== title) await paseo.workspaces.ref(workspace).setTitle(name);
      closeMenu();
    }
    catch (cause) { setMenuError(errorText(cause)); }
    finally { setMenuBusy(false); }
  };
  const renameSheet = <React.Fragment key="rename">
    <Text style={[t.message, { color: colors.foregroundMuted }]}>Workspace name</Text>
    <TextInput accessibilityLabel="Workspace name" value={editValue} onChangeText={setEditValue} autoFocus
      returnKeyType="done" onSubmitEditing={() => { void renameWorkspace(); }}
      style={[s.menuInput, t.searchInput, { color: colors.foreground, borderColor: colors.border }]} />
    <MenuRow colors={colors} disabled={menuBusy || !editValue.trim()} label="Save" onPress={() => { void renameWorkspace(); }} />
  </React.Fragment>;
  const renameChatSheet = <React.Fragment key="renameChat">
    <Text style={[t.message, { color: colors.foregroundMuted }]}>
      {covers === "both" ? "Chat and workspace name" : "Chat name in this sidebar"}
    </Text>
    <TextInput accessibilityLabel="Chat name" value={editValue} onChangeText={setEditValue} autoFocus
      placeholder={originalTitle || "Untitled thread"} placeholderTextColor={colors.foregroundMuted}
      returnKeyType="done" onSubmitEditing={() => { void renameChat(); }}
      style={[s.menuInput, t.searchInput, { color: colors.foreground, borderColor: colors.border }]} />
    <MenuRow colors={colors} disabled={menuBusy} label={editValue.trim() ? "Save" : "Use original title"}
      onPress={() => { void renameChat(); }} />
  </React.Fragment>;
  const archiveSheet = <>
    <Text style={[t.message, { color: colors.foreground }]}>Archive this workspace and its chats?</Text>
    <MenuRow colors={colors} danger disabled={menuBusy} label="Archive workspace"
      onPress={async () => {
        setMenuBusy(true); setMenuError("");
        try { await paseo.workspaces.ref(workspace).archive(); closeMenu(); }
        catch (cause) { setMenuError(errorText(cause)); }
        finally { setMenuBusy(false); }
      }} />
  </>;
  const sheetNode = sheet === "snooze" ? snoozeSheet : sheet === "custom" ? customSheet
    : sheet === "labels" ? labelsSheet : sheet === "rename" ? renameSheet
    : sheet === "renameChat" ? renameChatSheet : archiveSheet;
  return <Modal transparent visible animationType="fade" onRequestClose={closeMenu}>
    <View style={s.menuBackdrop}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close chat menu" onPress={closeMenu} style={s.menuDismiss} />
      <View accessibilityViewIsModal
        style={[s.menuPanel, { backgroundColor: colors.surface1, borderColor: colors.border },
          !flyoutMode && compact && { width: 300, maxWidth: "100%" },
          flyoutMode ? { position: "absolute", left: menuPosition.left, top: menuPosition.top } : { alignSelf: "center" }]}>
        {flyoutMode || !sheet ? mainMenu : sheetNode}
        {(!flyoutMode || !sheet) && errorNode}
        {!flyoutMode && <MenuRow colors={colors} muted label="Cancel" onPress={closeMenu} />}
      </View>
      {flyoutMode && sheet && <View
        style={[s.menuPanel, { backgroundColor: colors.surface1, borderColor: colors.border },
          { position: "absolute", top: sheetTop,
            left: flyoutFitsRight ? menuPosition.left + flyoutOffset : Math.max(viewportMargin, menuPosition.left - flyoutOffset) }]}>
        {sheetNode}
        {errorNode}
      </View>}
    </View>
  </Modal>;
}

/** True inside a project bracket, whose header already names the project, so cards leave it out. */
const InProjectGroup = React.createContext(false);

function ThreadCard({ reference, workspace, shelf, pending, change, revive, notify, view, title, provider, activity,
  failed, done, attention, snoozedUntil, subagents, chats, pendingKeys, childrenOf }: {
  childrenOf: ChildrenOf;
  reference: AgentRef; workspace: WorkspaceRef; shelf: Shelf; pending: boolean; change: Change; revive: Revive;
  subagents: readonly AgentRef[]; chats: readonly AgentRef[]; pendingKeys: ReadonlyMap<string, boolean>;
  notify: (message: string) => void; view: Props;
  title: string; provider: string; activity: string; failed: boolean; done: boolean; attention: boolean;
  snoozedUntil: string | null;
}) {
  const item = useWorkspace(workspace);
  const hosts = useHosts();
  const grouped = React.useContext(InProjectGroup);
  const { t, icon, compact } = useTypeScale();
  const [hover, setHover] = React.useState(false);
  React.useEffect(() => {
    const listener = (key: string | null) => setHover(key === reference.key);
    hoveredThread.listeners.add(listener);
    listener(hoveredThread.key);
    return () => { hoveredThread.listeners.delete(listener); };
  }, [reference.key]);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [menuAnchor, setMenuAnchor] = React.useState({ x: 0, y: 0 });
  const cardRef = React.useRef<any>(null);
  const [pinBusy, setPinBusy] = React.useState(false);
  const [pinHover, setPinHover] = React.useState(false);
  const [snoozeBusy, setSnoozeBusy] = React.useState(false);
  const [subagentsOpen, setSubagentsOpen] = React.useState(false);
  const [actionHover, setActionHover] = React.useState(false);
  const paseo = usePaseo();
  const hasItem = item != null;
  // The card view only exists once its workspace has loaded, so rebind when it appears.
  React.useEffect(() => onCardPointer(cardRef.current, {
    contextMenu: position => { setMenuAnchor(position); setMenuOpen(true); },
    enter: () => setHoveredThread(reference.key),
    leave: () => { if (hoveredThread.key === reference.key) setHoveredThread(null); },
  }), [hasItem, reference.key]);
  // Snoozed rows count down; memoized rows would otherwise only refresh on agent updates.
  useNow(shelf === "snoozed" ? 30000 : null);
  if (!item) return null;
  const { colors } = view.theme;
  // A workspace with several open chats gets one card that names them; each chat is a row below it.
  const shared = chats.length > 1;
  const selected = shared
    ? view.active.agent == null && view.active.workspace?.key === workspace.key
    : view.active.agent?.key === reference.key;
  const heading = shared ? chats.length + " tabs in " + (item.title || item.name || item.branch || "workspace") : title;
  const working = shelf === "working";
  const settled = shelf === "settled";
  const snoozed = shelf === "snoozed";
  const compactRow = settled || snoozed;
  const card = !compactRow && (working || done);
  // In a project group the title takes the project line's place, so the card is one line shorter.
  const titleFirst = grouped && !compactRow;
  const brand = providerBrand(provider);
  const age = formatAge(activity);
  const status = settled ? "Settled" : snoozed ? "Snoozed" : failed ? "Failed" : working ? "Working" : done ? "Done" : attention ? "Needs attention" : age;
  const snoozeLabel = snoozedUntil == null ? "" : formatRemaining(snoozedUntil);
  const project = item.projectDisplayName;
  const badge = projectBadgeColors(project);
  const hostLabel = hosts.find(entry => entry.serverId === reference.hostId)?.label;
  const host = hostLabel ?? item.name;
  const action = snoozed ? "Wake" : settled ? "Restore" : "Settle";
  const actionIcon = snoozed ? "AlarmClock" : settled ? "Undo2" : "Check";
  const runAction = async () => {
    if (!snoozed) {
      change(reference, !settled, title);
      return;
    }
    setSnoozeBusy(true);
    try { await paseo.agents.ref(reference).setMetadata({ [snoozedUntilKey]: null }); }
    catch (cause) {
      notify("Could not wake " + title + ". " + errorText(cause));
    }
    finally { setSnoozeBusy(false); }
  };
  // Touch layouts settle, restore or wake a chat with a swipe to the left.
  const swipe = (compact || Platform.OS !== "web") && !shared;
  const actionsShown = hover || Platform.OS !== "web";
  // Sits between the time and the settle tick. A pinned card keeps the button, in place, when the pointer leaves.
  const pinShown = actionsShown || item.pinnedAt != null;
  const pin = pinShown && <Pressable accessibilityRole="button"
    accessibilityLabel={(item.pinnedAt ? "Unpin " : "Pin ") + (shared ? heading : title)} disabled={pinBusy}
    onHoverIn={() => setPinHover(true)} onHoverOut={() => setPinHover(false)}
    onPress={async () => {
      setPinBusy(true);
      try { await paseo.workspaces.ref(workspace).setPinned(!item.pinnedAt); }
      catch (cause) {
        notify("Could not " + (item.pinnedAt ? "unpin " : "pin ") + title + ". " + errorText(cause));
      }
      finally { setPinBusy(false); }
    }}
    style={[s.action, !shared && s.actionPin, { opacity: pinBusy ? 0.45 : 1 }]}>
    <View style={[s.initials, t.initials, pinHover && { backgroundColor: colors.border }]}>
      <Icon icon={item.pinnedAt || pinHover ? pinFilled : "Pin"} size={icon(13)}
        color={pinHover ? colors.foreground : colors.foregroundMuted} />
    </View>
  </Pressable>;
  // Subagents fold out from a chevron before the title, as they do on the rows of a shared card.
  const foldable = !shared && !compactRow && subagents.length > 0;
  const chevron = <FoldChevron count={subagents.length} open={subagentsOpen}
    toggle={() => setSubagentsOpen(open => !open)} colors={colors} />;
  return <>
  {compactRow && <DraftReviver reference={reference} revive={revive} />}
  <SwipeRow enabled={swipe} locked={pending || snoozeBusy} label={action} icon={actionIcon}
    tint={settled || snoozed ? colors.accent : colors.statusSuccess}
    tintForeground={settled || snoozed ? colors.accentForeground : "#fff"}
    idle={colors.surface2} idleForeground={colors.foregroundMuted} onCommit={() => { void runAction(); }}>
  <View ref={cardRef} style={[s.card, grouped && s.groupedCard, {
    backgroundColor: selected || hover ? colors.surface2 : grouped ? "transparent" : colors.surface0,
  }]}>
    <Pressable accessibilityRole="button"
      accessibilityLabel={(shared ? [heading, project] : [title, project, provider, status]).join(", ")}
      accessibilityState={{ selected }}
      onPress={() => shared ? view.navigation.openWorkspace(workspace) : view.navigation.openAgent(reference)}
      onLongPress={() => { if (Platform.OS !== "web" || compact) setMenuOpen(true); }}
      style={{ paddingHorizontal: compact ? 12 : 10, paddingLeft: grouped ? 7 : compact ? 12 : 10,
        paddingVertical: compactRow ? (compact ? 8 : 5) : compact ? 10 : 8 }}>
      <View style={s.line}>
        {!grouped && <View style={[s.initials, t.initials, { backgroundColor: badge.background }]}>
          <Text style={[t.initialsText, { color: badge.foreground }]}>
            {project.slice(0, 2).toUpperCase()}
          </Text>
        </View>}
        {titleFirst && foldable && chevron}
        {titleFirst ? <Text numberOfLines={1} style={[t.title, s.grow,
          { color: colors.foreground, fontWeight: selected || (done && !shared) ? "600" : "400" }]}>{heading}</Text>
        : compactRow ? <View style={s.grow}>
          <Text numberOfLines={1} style={[t.rowTitle, { fontWeight: selected ? "600" : "400", color: colors.foreground }]}>{title}</Text>
          <Text numberOfLines={1} style={[t.small, { color: colors.foregroundMuted }]}>{project}</Text>
        </View> : <Text numberOfLines={1} style={[t.small, s.grow, { color: colors.foregroundMuted }]}>{project}</Text>}
        {/* A shared card carries its chats' time: the running timer, or the newest activity. */}
        {shared && <View style={{ marginRight: pinShown ? 28 : 0 }}>
          {working ? <WorkingTime since={item.status === "running" ? item.statusEnteredAt : null} />
            : <SharedAge chats={chats} colors={colors} />}
        </View>}
        {!shared && <View style={{ marginRight: pinShown ? 56 : 0 }}>
          {compactRow ? <Text style={[t.small, { color: colors.foregroundMuted }]}>{settled ? age : snoozeLabel}</Text> :
            <StatusIndicator failed={failed} working={working} done={done} attention={attention} age={age}
              workingSince={item.status === "running" ? item.statusEnteredAt : null} colors={colors} />}
        </View>}
      </View>
      {!compactRow && <>
        {!titleFirst && <View style={s.line}>
          {foldable && chevron}
          <Text numberOfLines={1} style={[t.title, s.grow,
            { color: colors.foreground, fontWeight: selected || (done && !shared) ? "600" : "400" }]}>{heading}</Text>
        </View>}
        {shared ? <View style={[s.line, { minHeight: 16 }]}>
          {/* Each chat row names its branch, so the shared card only names the host. */}
          <View style={[s.initials, t.initials]}>
            <Icon name="Server" size={icon(13)} color={colors.foregroundMuted} />
          </View>
          <Text numberOfLines={1} style={[t.small, s.grow, { color: colors.foregroundMuted }]}>{host}</Text>
        </View> : <View style={[s.line, { minHeight: 16 }]}>
          {/* The host always leads the line; inbox rows follow it with the branch or workspace. */}
          <View style={[s.initials, t.initials]}>
            <Icon name="Server" size={icon(13)} color={colors.foregroundMuted} />
          </View>
          <Text numberOfLines={1} style={[t.small, card || !hostLabel ? s.grow : s.shrink, { color: colors.foregroundMuted }]}>
            {card || !hostLabel ? host : hostLabel}
          </Text>
          {!card && hostLabel && <Text numberOfLines={1} style={[t.small, s.grow, { color: colors.foregroundMuted }]}>
            {item.branch ? "\u2442  " + item.branch : item.name}
          </Text>}
          <View accessibilityRole="image" accessibilityLabel={provider}>
            <Icon icon={brand ?? "Bot"} size={icon(15)} color={colors.foregroundMuted} />
          </View>
        </View>}
      </>}
    </Pressable>
    {menuOpen && <ThreadMenu reference={reference} workspace={workspace} item={item} title={title}
      settled={settled} snoozed={snoozed} pending={pending} change={change} anchor={menuAnchor}
      compact={view.layout.compact} colors={colors} onClose={() => setMenuOpen(false)} covers={shared ? "workspace" : "both"} />}
    {pin}
    {actionsShown && !shared && <Pressable accessibilityRole="button" accessibilityLabel={action + " " + title}
        disabled={pending || snoozeBusy} onPress={() => { void runAction(); }}
        onHoverIn={() => setActionHover(true)} onHoverOut={() => setActionHover(false)}
        style={[s.action, { opacity: pending || snoozeBusy ? 0.45 : 1 }]}>
        <Icon name={actionIcon} size={14}
          color={!actionHover ? colors.foregroundMuted : snoozed || settled ? colors.foreground : colors.statusSuccess} />
      </Pressable>}
  </View>
  </SwipeRow>
    {shared && <View style={s.chats}>
      {chats.map(chat => <WorkspaceChatRow key={chat.key} reference={chat} item={item} view={view}
        subagents={childrenOf.get(childrenKey(workspace.key, chat.id)) ?? noChildren}
        indent={chats.some(other => childrenOf.has(childrenKey(workspace.key, other.id)))}
        pending={pendingKeys.has(chat.key)} change={change} />)}
    </View>}
    {foldable && <Collapse open={subagentsOpen} style={s.subagents}>
      {subagents.map(child => <SubagentRow key={child.key} reference={child} view={view} />)}
    </Collapse>}
  </>;
}

function ProjectChoice({ project, selected, colors, pick }: {
  project: ProjectRef; selected: boolean; colors: Colors; pick: (name: string) => void;
}) {
  const item = useProject(project);
  const { t, icon } = useTypeScale();
  if (!item) return null;
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }}
    onPress={() => pick(item.displayName)} style={[s.projectRow, t.menuItem, selected && { backgroundColor: colors.surface2 }]}>
    <Icon name={selected ? "FolderCheck" : "Folder"} size={icon(15)} color={colors.foregroundMuted} />
    <Text numberOfLines={1} style={[t.projectLabel, { color: colors.foreground }]}>{item.displayName}</Text>
  </Pressable>;
}

function ShelfButton({ label, count, open, toggle, view }: {
  label: string; count: number; open: boolean; toggle: () => void; view: Props;
}) {
  const { colors } = view.theme;
  const { t, icon } = useTypeScale();
  return <Pressable accessibilityRole="button" accessibilityLabel={label + ", " + count}
    accessibilityState={{ expanded: open }} onPress={toggle}
    style={[s.toggle, { minHeight: view.layout.compact ? 44 : 36, borderColor: colors.border, backgroundColor: colors.surface0 }]}>
    <Text style={[t.label, s.grow, { color: colors.foregroundMuted }]}>{label}</Text>
    <Text style={[t.label, { color: colors.foregroundMuted }]}>{count}</Text>
    <Icon name={open ? "ChevronDown" : "ChevronRight"} size={icon(12)} color={colors.foregroundMuted} />
  </Pressable>;
}

function ThreadGroup({ project, bracket, colors, children }: {
  project?: ProjectRef; bracket: boolean; colors: Colors; children: React.ReactNode;
}) {
  if (!bracket) return <>{children}</>;
  return project ? <ProjectGroupBracket project={project} colors={colors}>{children}</ProjectGroupBracket>
    : <BracketGroup color={colors.border}>{children}</BracketGroup>;
}

function ProjectGroupBracket({ project, colors, children }: {
  project: ProjectRef; colors: Colors; children: React.ReactNode;
}) {
  const item = useProject(project);
  const { t } = useTypeScale();
  if (!item) return <BracketGroup color={colors.border}>{children}</BracketGroup>;
  const badge = projectBadgeColors(item.displayName);
  return <BracketGroup color={badge.rail} wash={badge.wash}>
    <View style={s.groupHeader}>
      <View style={[s.initials, t.initials, { backgroundColor: badge.background }]}>
        <Text style={[t.initialsText, { color: badge.foreground }]}>
          {item.displayName.slice(0, 2).toUpperCase()}
        </Text>
      </View>
      <Text numberOfLines={1} style={[t.small, s.grow, { color: colors.foregroundMuted }]}>{item.displayName}</Text>
    </View>
    <InProjectGroup.Provider value={true}>{children}</InProjectGroup.Provider>
  </BracketGroup>;
}

/** One bordered view draws the whole "[" so its corners stay joined. */
function BracketGroup({ color, wash, children }: { color: string; wash?: string; children: React.ReactNode }) {
  return <View style={[s.group, wash != null && { backgroundColor: wash }]}>
    <View pointerEvents="none" style={[s.bracket, { borderColor: color }]} />
    {children}
  </View>;
}

function Inbox(view: Props) {
  const scale = typeScaleFor(view.layout.compact);
  return <TypeScaleContext.Provider value={scale}><InboxBody {...view} /></TypeScaleContext.Provider>;
}

function InboxBody(view: Props) {
  const { colors } = view.theme;
  const { t, icon } = useTypeScale();
  const [navigationAvailable, setNavigationAvailable] = React.useState(false);
  React.useEffect(() => dockNavigation(setNavigationAvailable), [view.layout.compact]);
  const paseo = usePaseo();
  const [scope, setScope] = React.useState<{ key: string; name: string } | null>(null);
  const [search, setSearch] = React.useState("");
  const [searchFocused, setSearchFocused] = React.useState(false);
  const [picker, setPicker] = React.useState(false);
  const [projectSearch, setProjectSearch] = React.useState("");
  const [workingOpen, setWorkingOpen] = React.useState(true);
  const [settledOpen, setSettledOpen] = React.useState(true);
  const [snoozedOpen, setSnoozedOpen] = React.useState(false);
  // Shelf drawers take at most this share of the panel; a number, since they sit inside animated folds.
  const [panelHeight, setPanelHeight] = React.useState(0);
  const drawer = { flexGrow: 0, maxHeight: panelHeight > 0 ? panelHeight * 0.4 : 320 };
  // Compact layouts list settled chats as entries of their own, so each folds by itself. They stay listed
  // while folding shut, and fold open only when the shelf was just opened, not when scrolled into view.
  const settledListed = useLingering(settledOpen);
  const settledOpenedAt = React.useRef(0);
  const toggleSettled = () => setSettledOpen(open => {
    if (!open) settledOpenedAt.current = Date.now();
    return !open;
  });
  // Re-evaluates shelf grouping so expired snoozes move back to the inbox.
  useNow(30000);
  const [error, setError] = React.useState("");
  const [pending, setPending] = React.useState<ReadonlyMap<string, boolean>>(new Map());
  const locks = React.useRef(new Set<string>());
  // The single path that un-settles or wakes a chat on its own. Shares the settle lock so it cannot race
  // a settle in flight, and reports failures instead of retrying on every update.
  const revive: Revive = React.useCallback(async (reference) => {
    if (locks.current.has(reference.key)) return;
    locks.current.add(reference.key);
    try {
      await paseo.agents.ref(reference).setMetadata({ [settledKey]: null, [settledAtKey]: null, [snoozedUntilKey]: null });
    } catch (cause) {
      setError("Could not return a chat to the inbox. " + errorText(cause));
    } finally {
      locks.current.delete(reference.key);
    }
  }, [paseo]);
  // A settled or snoozed chat comes back when a new turn starts, meaning it was seen idle and is now running.
  // A chat settled while still running stays settled until its turn ends and another one begins.
  const parked = useAgents({
    where: agent => !agent.background &&
      (agent.metadata?.[settledKey] === true || typeof agent.metadata?.[snoozedUntilKey] === "string"),
    groupBy: agent => agent.status === "running" || agent.status === "initializing" ? "running" : "idle",
  });
  const idleParked = React.useRef<ReadonlySet<string> | null>(null);
  React.useEffect(() => {
    const previous = idleParked.current;
    idleParked.current = new Set(parked.find(group => group.key === "idle")?.items.map(ref => ref.key) ?? []);
    if (!previous) return;
    for (const reference of parked.find(group => group.key === "running")?.items ?? []) {
      if (previous.has(reference.key)) void revive(reference);
    }
  }, [parked, revive]);
  const query = search.trim().toLowerCase();
  const projectQuery = projectSearch.trim().toLowerCase();
  const projects = useProjects({ orderBy: "displayName" });
  const matchingProjects = useProjects({
    orderBy: "displayName", where: project => project.displayName.toLowerCase().includes(projectQuery),
  });
  const selectedProject = projects.find(project => project.key === scope?.key);
  const pinnedWorkspaces = useWorkspaces({ where: item => item.pinnedAt !== null });
  const pinnedKeys = React.useMemo(() => new Set(pinnedWorkspaces.map(item => item.key)), [pinnedWorkspaces]);
  const workspaceGroups = useWorkspaces({ groupBy: item => item.project.key });
  const projectByWorkspace = React.useMemo(() => {
    const lookup = new Map<string, string>();
    for (const group of workspaceGroups) {
      for (const workspace of group.items) lookup.set(workspace.key, group.key);
    }
    return lookup;
  }, [workspaceGroups]);
  const isSettled = (key: string, stored: unknown) => pending.get(key) ?? (stored === true);
  const isSnoozed = (stored: unknown) => {
    const until = typeof stored === "string" ? Date.parse(stored) : Number.NaN;
    return Number.isFinite(until) && until > Date.now();
  };
  const listed = (agent: PluginAgentSnapshot) => !agent.background
    && (!query || chatTitle(agent).toLowerCase().includes(query))
    && (isSettled(agent.ref.key, agent.metadata?.[settledKey]) ||
      (projectByWorkspace.has(agent.workspace.key) &&
        (!selectedProject || projectByWorkspace.get(agent.workspace.key) === selectedProject.key)));
  const listedByWorkspace = useAgents({ where: listed, groupBy: agent => agent.workspace.key });
  const listedWorkspace = React.useMemo(() => {
    const lookup = new Map<string, string>();
    for (const group of listedByWorkspace) {
      for (const ref of group.items) lookup.set(ref.id, group.key);
    }
    return lookup;
  }, [listedByWorkspace]);
  // One pass over all agents per update, instead of one per card. Group lists keep their identity while
  // membership is unchanged, so the map below, and the memoized rows, only change when a child comes or goes.
  const childGroups = useAgents({
    where: agent => parentIdOf(agent) !== null,
    groupBy: agent => childrenKey(agent.workspace.key, parentIdOf(agent) ?? ""),
  });
  const childrenOf: ChildrenOf = React.useMemo(
    () => new Map(childGroups.map(group => [group.key, group.items])), [childGroups]);
  // A subagent shown under its parent's chevron is not listed again in the shelves, even once closed: its
  // parent must be listed and in the same workspace, the same rule the chevron uses.
  const underParent = (agent: PluginAgentSnapshot) => {
    const parent = parentIdOf(agent);
    return parent !== null && listedWorkspace.get(parent) === agent.workspace.key;
  };
  // Open chats of one workspace share a card, as tabs of that workspace. The oldest chat holds the card's
  // place in the list; settled and snoozed chats keep rows of their own.
  const openChat = (agent: PluginAgentSnapshot) => listed(agent) && !underParent(agent)
    && !isSnoozed(agent.metadata?.[snoozedUntilKey]) && !isSettled(agent.ref.key, agent.metadata?.[settledKey]);
  const workspaceChats = useAgents({
    where: openChat,
    orderBy: (left, right) => right.createdAt.localeCompare(left.createdAt),
    groupBy: agent => agent.workspace.key,
  });
  const chatsOf: ChatsOf = React.useMemo(() => new Map(workspaceChats
    .filter(group => group.items.length > 1).map(group => [group.key, group.items])), [workspaceChats]);
  const followers = React.useMemo(() => new Set([...chatsOf.values()]
    .flatMap(chats => chats.slice(0, -1).map(chat => chat.key))), [chatsOf]);
  // A shared card moves to Working while any of its chats runs.
  const workingGroups = useAgents({
    where: agent => openChat(agent) && agentPhase(agent).working, groupBy: agent => agent.workspace.key,
  });
  const workingWorkspaces = React.useMemo(() => new Set(workingGroups.map(group => group.key)), [workingGroups]);
  const shelves = useAgents({
    where: agent => listed(agent) && !underParent(agent) && !followers.has(agent.ref.key),
    orderBy: (left, right) => {
      const leftSettled = isSettled(left.ref.key, left.metadata?.[settledKey]);
      const rightSettled = isSettled(right.ref.key, right.metadata?.[settledKey]);
      if (leftSettled !== rightSettled) return Number(leftSettled) - Number(rightSettled);
      // Settled chats: latest activity first, ignoring pins and projects.
      if (leftSettled) return right.lastActivityAt.localeCompare(left.lastActivityAt);
      const pinOrder = Number(pinnedKeys.has(right.workspace.key)) - Number(pinnedKeys.has(left.workspace.key));
      return pinOrder || right.createdAt.localeCompare(left.createdAt);
    },
    groupBy: agent => {
      if (isSnoozed(agent.metadata?.[snoozedUntilKey])) return "snoozed";
      if (isSettled(agent.ref.key, agent.metadata?.[settledKey])) {
        return "settled";
      }
      if (agentPhase(agent).working || workingWorkspaces.has(agent.workspace.key)) return "working";
      return "inbox:" + (projectByWorkspace.get(agent.workspace.key) ?? "");
    },
  });

  function closePicker() {
    setPicker(false);
    setProjectSearch("");
  }

  const change: Change = React.useCallback(async (agent, settled, title) => {
    if (locks.current.has(agent.key)) return;
    locks.current.add(agent.key);
    setPending(previous => new Map(previous).set(agent.key, settled));
    setError("");
    try {
      await paseo.agents.ref(agent).setMetadata({
        [settledKey]: settled || null, [settledAtKey]: null,
      });
    } catch (cause) {
      setError("Could not " + (settled ? "settle " : "restore ") + title + ". " +
        errorText(cause));
    } finally {
      locks.current.delete(agent.key);
      setPending(previous => {
        const next = new Map(previous);
        next.delete(agent.key);
        return next;
      });
    }
  }, [paseo]);

  const workingCount = shelves.find(group => group.key === "working")?.items.length ?? 0;
  const settledChats = shelves.find(group => group.key === "settled")?.items ?? [];
  const settledCount = settledChats.length;
  const snoozedCount = shelves.find(group => group.key === "snoozed")?.items.length ?? 0;
  const renderChat = (reference: AgentRef, shelf: Shelf) =>
    <ThreadRow key={reference.key} reference={reference} shelf={shelf} pending={pending.has(reference.key)}
      change={change} revive={revive} notify={setError} view={view} childrenOf={childrenOf}
      chatsOf={chatsOf} pendingKeys={pending} />;
  const rows = (shelf: "inbox" | "working" | "snoozed") => shelves.find(group => group.key === shelf)?.items.map(reference =>
    renderChat(reference, shelf));
  const inboxGroups = shelves
    .filter(group => group.key.startsWith("inbox:"))
    .map(group => [group.key.slice("inbox:".length), group.items] as const);

  // Compact layouts scroll everything in one list. Settled rows are list entries of their own, so only the
  // ones near the viewport mount; the other shelves are single blocks.
  type CompactEntry = { key: string; node: React.ReactNode } | { key: string; settled: AgentRef };
  const compactSections: CompactEntry[] = [];
  const compactSticky: number[] = [];
  const pushNode = (node: React.ReactElement) => compactSections.push({ key: String(node.key), node });
  const settledEmpty = <Text style={[t.message, { color: colors.foregroundMuted }]}>
    {query ? "No matching settled chats" : "No settled chats yet"}
  </Text>;
  if (view.layout.compact) {
    pushNode(<View key="inbox">
      {inboxGroups.map(([projectKey, members]) =>
        <ThreadGroup key={projectKey} project={projects.find(entry => entry.key === projectKey)}
          colors={colors} bracket={members.length > 1}>
          {members.map(reference => renderChat(reference, "inbox"))}
        </ThreadGroup>)}
      {query && shelves.length === 0 ? <Text style={[t.message, { color: colors.foregroundMuted }]}>No matching chats</Text> : null}
    </View>);
    if (workingCount > 0) {
      compactSticky.push(compactSections.length);
      pushNode(<ShelfButton key="working" label="Working" count={workingCount} open={workingOpen}
        toggle={() => setWorkingOpen(open => !open)} view={view} />);
      pushNode(<Collapse key="working-body" open={workingOpen}>{rows("working")}</Collapse>);
    }
    compactSticky.push(compactSections.length);
    pushNode(<ShelfButton key="settled" label="Settled" count={settledCount} open={settledOpen}
      toggle={toggleSettled} view={view} />);
    if (settledListed) {
      for (const reference of settledChats) compactSections.push({ key: reference.key, settled: reference });
      if (settledCount === 0) pushNode(<Collapse key="settled-empty" open={settledOpen}>{settledEmpty}</Collapse>);
    }
    if (snoozedCount > 0) {
      compactSticky.push(compactSections.length);
      pushNode(<ShelfButton key="snoozed" label="Snoozed" count={snoozedCount} open={snoozedOpen}
        toggle={() => setSnoozedOpen(open => !open)} view={view} />);
      pushNode(<Collapse key="snoozed-body" open={snoozedOpen}>{rows("snoozed")}</Collapse>);
    }
  }

  return <View testID="thread-inbox-layout" style={[s.panel, { backgroundColor: colors.surface0 }]}
    onLayout={event => setPanelHeight(event.nativeEvent.layout.height)}>
    {/* Paseo draws the sidebar toggle, Search and New workspace above this view. History buttons are ours. */}
    <View style={[s.toolbar, view.layout.compact && { minHeight: 48, gap: 2 }]}>
      {Platform.OS === "web" && !view.layout.compact && <>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" style={[s.iconButton, t.iconButton]}
          onPress={() => navigateHistory("back")}><Icon name="ArrowLeft" size={icon(15)} color={colors.foregroundMuted} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Go forward" style={[s.iconButton, t.iconButton]}
          onPress={() => navigateHistory("forward")}><Icon name="ArrowRight" size={icon(15)} color={colors.foregroundMuted} /></Pressable>
      </>}
      <View style={[s.search, { backgroundColor: colors.surface2 }, searchFocused && { borderColor: colors.accent }]}>
        <Icon name="Search" size={icon(14)} color={colors.foregroundMuted} />
        <TextInput accessibilityLabel="Search chats" placeholder="Search" value={search} onChangeText={setSearch}
          onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)}
          placeholderTextColor={colors.foregroundMuted} autoCorrect={false} autoCapitalize="none"
          style={[s.searchInput, t.searchInput, { color: colors.foreground }]} />
        {search !== "" && <Pressable accessibilityRole="button" accessibilityLabel="Clear search"
          onPress={() => setSearch("")} style={[s.iconButton, t.iconButton]}><Icon name="X" size={icon(14)} color={colors.foregroundMuted} /></Pressable>}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={selectedProject && scope ? "Projects, " + scope.name : "Projects"}
        accessibilityState={{ expanded: picker }} onPress={() => picker ? closePicker() : setPicker(true)} style={[s.iconButton, t.iconButton]}>
        <Icon name="Folder" size={icon(16)} color={selectedProject ? colors.accent : colors.foregroundMuted} />
      </Pressable>
      {Platform.OS === "web" && navigationAvailable && <Pressable accessibilityRole="button"
        accessibilityLabel="Sidebar navigation" testID="thread-inbox-navigation" onPress={closePicker} style={[s.iconButton, t.iconButton]}>
        <Icon name="Menu" size={icon(16)} color="#fff" />
      </Pressable>}
    </View>
    {picker && <View style={[s.projectPicker, { backgroundColor: colors.surface0, borderColor: colors.border }]}>
      <View style={[s.projectSearch, { borderColor: colors.accent }]}>
        <Icon name="Search" size={icon(14)} color={colors.foregroundMuted} />
        <TextInput autoFocus accessibilityLabel="Search projects" placeholder="Search projects..."
          value={projectSearch} onChangeText={setProjectSearch} placeholderTextColor={colors.foregroundMuted}
          autoCorrect={false} autoCapitalize="none" style={[s.searchInput, t.searchInput, { color: colors.foreground }]} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled">
        {Platform.OS === "web" && <Pressable accessibilityRole="button" style={[s.projectRow, t.menuItem]}
          onPress={() => {
            if (openAddProject()) closePicker();
            else setError("Add project is unavailable");
          }}>
          <Icon name="FolderPlus" size={icon(15)} color={colors.foregroundMuted} />
          <Text style={[t.projectLabel, { color: colors.foreground }]}>Add project</Text>
        </Pressable>}
        <Pressable accessibilityRole="button" accessibilityState={{ selected: !selectedProject }}
          onPress={() => { setScope(null); closePicker(); }}
          style={[s.projectRow, t.menuItem, !selectedProject && { backgroundColor: colors.surface2 }]}>
          <Icon name={selectedProject ? "Folder" : "FolderCheck"} size={icon(15)} color={colors.foregroundMuted} />
          <Text style={[t.projectLabel, { color: colors.foreground }]}>All projects</Text>
        </Pressable>
        {matchingProjects.map(project => <ProjectChoice key={project.key} project={project} colors={colors}
          selected={selectedProject?.key === project.key} pick={name => { setScope({ key: project.key, name }); closePicker(); }} />)}
        {matchingProjects.length === 0 && <Text style={[t.message, { color: colors.foregroundMuted }]}>
          {projectQuery ? "No matching projects" : "No projects yet"}
        </Text>}
      </ScrollView>
    </View>}
    {view.layout.compact ? <FlatList style={s.grow} data={compactSections} stickyHeaderIndices={compactSticky}
        contentContainerStyle={s.list} keyboardShouldPersistTaps="handled" extraData={renderChat}
        keyExtractor={entry => entry.key}
        renderItem={({ item: entry }) => "settled" in entry
          ? <Collapse open={settledOpen} appear={Date.now() - settledOpenedAt.current < 300}>
            {renderChat(entry.settled, "settled")}
          </Collapse>
          : <>{entry.node}</>} />
    : <>
      <ScrollView style={s.grow} contentContainerStyle={s.list} keyboardShouldPersistTaps="handled">
        {inboxGroups.map(([projectKey, members]) =>
          <ThreadGroup key={projectKey} project={projects.find(entry => entry.key === projectKey)}
            colors={colors} bracket={members.length > 1}>
            {members.map(reference => renderChat(reference, "inbox"))}
          </ThreadGroup>)}
        {query && shelves.length === 0 ? <Text style={[t.message, { color: colors.foregroundMuted }]}>No matching chats</Text> : null}
      </ScrollView>
      {workingCount > 0 && <>
        <ShelfButton label="Working" count={workingCount} open={workingOpen} toggle={() => setWorkingOpen(open => !open)} view={view} />
        <Collapse open={workingOpen}>
          <ScrollView style={drawer} contentContainerStyle={s.list}>{rows("working")}</ScrollView>
        </Collapse>
      </>}
      <ShelfButton label="Settled" count={settledCount} open={settledOpen} toggle={toggleSettled} view={view} />
      <Collapse open={settledOpen}>
      <FlatList style={drawer} contentContainerStyle={s.list} keyboardShouldPersistTaps="handled"
        data={settledChats} keyExtractor={reference => reference.key} extraData={renderChat}
        renderItem={({ item: reference }) => renderChat(reference, "settled")} ListEmptyComponent={settledEmpty} />
      </Collapse>
      {snoozedCount > 0 && <>
        <ShelfButton label="Snoozed" count={snoozedCount} open={snoozedOpen} toggle={() => setSnoozedOpen(open => !open)} view={view} />
        <Collapse open={snoozedOpen}>
          <ScrollView style={drawer} contentContainerStyle={s.list}>{rows("snoozed")}</ScrollView>
        </Collapse>
      </>}
    </>}
    {!!error && <Text accessibilityRole="alert" style={[t.message, { color: colors.statusDanger }]}>{error}</Text>}
  </View>;
}

/** Corner radius of a project group; its bracket and padding follow it. */
const groupRadius = 8;

const s = StyleSheet.create({
  panel: { flex: 1, minHeight: 0 },
  menuBackdrop: { flex: 1, justifyContent: "center", padding: 8 },
  menuDismiss: { ...StyleSheet.absoluteFillObject },
  menuPanel: { width: 216, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 6 },
  menuItem: { minHeight: 32, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, marginHorizontal: 6, borderRadius: 6 },
  menuInput: { minHeight: 38, marginHorizontal: 6, paddingHorizontal: 8, borderWidth: 1, borderRadius: 6 },
  menuDivider: { height: StyleSheet.hairlineWidth, marginVertical: 5, marginHorizontal: 10 },
  menuPrimary: { minHeight: 34, marginHorizontal: 6, borderRadius: 6, alignItems: "center", justifyContent: "center" },
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1, minWidth: 0, maxWidth: "45%" },
  toolbar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, minHeight: 38 },
  search: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 7, paddingLeft: 6,
    borderRadius: 7, borderWidth: 1, borderColor: "transparent" },
  searchInput: { flex: 1, minWidth: 0, minHeight: 32, paddingVertical: 5 },
  iconButton: { width: 29, height: 34, alignItems: "center", justifyContent: "center" },
  projectPicker: { marginHorizontal: 4, maxHeight: "55%", borderRadius: 6, borderWidth: StyleSheet.hairlineWidth },
  projectSearch: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, gap: 4, borderBottomWidth: 1 },
  projectRow: { minHeight: 32, flexDirection: "row", gap: 8, alignItems: "center", paddingHorizontal: 8, borderRadius: 4 },
  list: { paddingHorizontal: 6, paddingVertical: 4 },
  card: { marginHorizontal: 4, marginVertical: 1, borderRadius: 6 },
  line: { flexDirection: "row", alignItems: "center", minHeight: 20, gap: 6 },
  // The leading box shared by project badges, fold chevrons and host icons, so the text after them lines up.
  initials: { minWidth: 18, borderRadius: 4, height: 16, justifyContent: "center", alignItems: "center" },
  status: { flexDirection: "row", alignItems: "center", gap: 4 },
  action: { position: "absolute", right: 2, top: 2, width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  actionPin: { right: 32 },
  chats: { paddingLeft: 14, paddingRight: 2, paddingBottom: 2 },
  chatRow: { paddingRight: 6, marginVertical: 1, borderRadius: 6 },
  chatPress: { minHeight: 26, paddingLeft: 10, paddingVertical: 3 },
  chatRowIndent: { paddingLeft: 2 },
  chatSubagents: { paddingLeft: 18 },
  chatIcon: { width: 20, height: 20, alignItems: "center", justifyContent: "center" },
  subagents: { paddingLeft: 22, paddingRight: 4, paddingVertical: 2 },
  subagentRow: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 26, paddingHorizontal: 10,
    paddingVertical: 4, marginVertical: 1, borderRadius: 6 },
  toggle: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14 },
  // Grouped text starts 17px in (ungrouped cards: 14): group margin 2 + padding 8 + card padding 7.
  group: { paddingLeft: groupRadius, marginHorizontal: 2, marginVertical: 2, borderRadius: groupRadius },
  groupHeader: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 24, paddingLeft: 7, paddingRight: 10, paddingTop: 4 },
  // Concentric with the group corner: the card sits 1px (its vertical margin) inside it.
  groupedCard: { marginHorizontal: 0, borderRadius: groupRadius - 1 },
  // Traces the group's own left edge, so its curves are the tint's curves; the arms end where cards start.
  bracket: {
    position: "absolute", left: 0, top: 0, bottom: 0, width: groupRadius,
    borderLeftWidth: 1.5, borderTopWidth: 1.5, borderBottomWidth: 1.5, borderRightWidth: 0,
    borderTopLeftRadius: groupRadius, borderBottomLeftRadius: groupRadius,
  },
});

export default function contribute(client: PluginClientContext) {
  return client.addSidebarView({ id: "inbox", title: "T3-Sidebar", Component: Inbox });
}
