import * as React from "react";
import { ActivityIndicator, AppState, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import {
  useAgent, useAgents, useHosts, usePaseo, useProject, useProjects, useWorkspace, useWorkspaces,
  type AgentRef, type PluginClientContext, type PluginSidebarViewProps, type ProjectRef, type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, copyText } from "@getpaseo/plugin/client/ui";
import { dockNavigation, openAddProject, openNewChat, closeSidebar, navigateHistory } from "./client/web";
import { paseoLogo } from "./client/paseo-logo";
import { providerIcons } from "./client/provider-icons";
import { localDateTime, parseFutureLocalDateTime, snoozeDeadline, snoozeKey, snoozeState, tomorrowAtNine } from "./client/snooze";

const settledKey = "thread-inbox.settled";
type Props = PluginSidebarViewProps;
type Colors = Props["theme"]["colors"];
type Shelf = "inbox" | "working" | "settled" | "snoozed";
type Change = (reference: AgentRef, settled: boolean, title: string) => void;
type SetSnooze = (reference: AgentRef, until: number | null, title: string) => Promise<boolean>;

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

function ThreadRow({ reference, shelf, pending, change, setSnooze, view }: {
  reference: AgentRef; shelf: Shelf; pending: boolean; change: Change; setSnooze: SetSnooze; view: Props;
}) {
  const agent = useAgent(reference);
  if (!agent) return null;
  const failed = agent.status === "error" || agent.attentionReason === "error";
  const done = agent.status === "idle" && agent.attentionReason === "finished";
  return <ThreadCard reference={reference} workspace={agent.workspace} shelf={shelf} pending={pending}
    change={change} setSnooze={setSnooze} view={view} until={snoozeDeadline(agent.metadata?.[snoozeKey])} title={agent.title || "Untitled thread"} provider={agent.provider}
    activity={agent.lastActivityAt} failed={failed} done={done} attention={agent.requiresAttention && !done} />;
}

function ThreadCard({ reference, workspace, shelf, pending, change, setSnooze, view, until, title, provider, activity,
  failed, done, attention }: {
  reference: AgentRef; workspace: WorkspaceRef; shelf: Shelf; pending: boolean; change: Change; setSnooze: SetSnooze; view: Props; until: number | null;
  title: string; provider: string; activity: string; failed: boolean; done: boolean; attention: boolean;
}) {
  const item = useWorkspace(workspace);
  const hosts = useHosts();
  const [hover, setHover] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [menuPosition, setMenuPosition] = React.useState({ left: 8, top: 8 });
  const cardRef = React.useRef<any>(null);
  const [menuError, setMenuError] = React.useState("");
  const [menuPage, setMenuPage] = React.useState<"main" | "rename" | "labels" | "archive" | "snooze">("main");
  const [editValue, setEditValue] = React.useState("");
  const [menuBusy, setMenuBusy] = React.useState(false);
  const paseo = usePaseo();
  React.useEffect(() => {
    const node = cardRef.current;
    if (Platform.OS !== "web" || !node?.addEventListener) return;
    const openMenu = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setMenuPosition({
        left: Math.max(8, Math.min(event.clientX, window.innerWidth - 224)),
        top: Math.max(8, Math.min(event.clientY, window.innerHeight - 340)),
      });
      setMenuError("");
      setMenuPage("main");
      setMenuOpen(true);
    };
    node.addEventListener("contextmenu", openMenu);
    return () => node.removeEventListener("contextmenu", openMenu);
  }, [item]);
  if (!item) return null;
  const { colors } = view.theme;
  const selected = view.active.agent?.key === reference.key;
  const working = shelf === "working";
  const settled = shelf === "settled";
  const snoozed = shelf === "snoozed";
  const due = !settled && until !== null && !snoozed;
  const compact = view.layout.compact || Platform.OS !== "web";
  const card = !settled && !snoozed && (working || done);
  const brand = providerIcons[provider === "claude-code" ? "claude" : provider];
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(activity)) / 60000));
  const age = !Number.isFinite(minutes) ? "" : minutes < 1 ? "now" : minutes < 60 ? minutes + "m" :
    minutes < 1440 ? Math.floor(minutes / 60) + "h" : Math.floor(minutes / 1440) + "d";
  const status = settled ? "Settled" : snoozed ? "Snoozed" : due ? "Reminder due" : failed ? "Failed" : working ? "Working" : done ? "Done" : attention ? "Needs attention" : age;
  const project = item.projectDisplayName;
  const host = hosts.find(entry => entry.serverId === reference.hostId)?.label ?? item.name;
  const action = settled ? "Restore" : snoozed ? "Wake now" : due ? "Dismiss reminder" : "Settle";
  const openMenu = () => { setMenuError(""); setMenuPage("main"); setMenuOpen(true); };
  const saveSnooze = async (value: number | null) => {
    if (menuBusy || pending) return;
    setMenuBusy(true);
    setMenuError("");
    try {
      if (await setSnooze(reference, value, title)) setMenuOpen(false);
      else setMenuError("Could not update the reminder. Try again.");
    } finally { setMenuBusy(false); }
  };
  return <View ref={cardRef} style={[s.card, { backgroundColor: card || selected || hover ? colors.surface2 : colors.surface0 }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={[title, project, provider, status].join(", ")}
      accessibilityState={{ selected }} onPress={() => view.navigation.openAgent(reference)}
      accessibilityActions={compact ? [{ name: "showActions", label: "Show thread actions" }] : undefined}
      onAccessibilityAction={event => { if (event.nativeEvent.actionName === "showActions") openMenu(); }}
      onLongPress={compact ? openMenu : undefined}
      onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
      style={{ paddingHorizontal: 10, paddingVertical: settled && !compact ? 5 : 8, minHeight: compact ? 48 : undefined }}>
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
        <View style={{ marginRight: compact ? 45 : 25 }}>
          {settled ? <Text style={[s.small, { color: colors.foregroundMuted }]}>{age}</Text> :
            snoozed || due ? <Text style={[s.statusLabel, { color: colors.accent }]}>
              {snoozed && until !== null ? localDateTime(new Date(until)) : "Reminder due"}
            </Text> : failed ? <Icon name="CircleX" size={14} color={colors.statusDanger} /> :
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
        <Text numberOfLines={1} style={[s.title, { color: colors.foreground, fontWeight: selected || done ? "600" : "400" }]}>{title}</Text>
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
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={s.menuBackdrop}>
        {compact && <View style={s.menuShade} pointerEvents="none" />}
        <Pressable accessibilityRole="button" accessibilityLabel="Close chat menu" onPress={() => setMenuOpen(false)} style={s.menuDismiss} />
        <View accessibilityViewIsModal style={[s.menu, compact && s.compactMenu, !compact && menuPage === "snooze" && s.desktopSnoozeMenu, !compact ? { position: "absolute", left: menuPosition.left, top: menuPosition.top } : null, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
          <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
          {menuPage === "main" && <>
            <Pressable accessibilityRole="button" style={s.menuItem} disabled={pending}
              onPress={() => { setMenuOpen(false); change(reference, !settled, title); }}>
              <Text style={{ color: colors.foreground }}>{settled ? "Restore thread" : "Settle thread"}</Text>
            </Pressable>
            {!settled && <>
              <Pressable accessibilityRole="button" style={[s.menuItem, compact && s.touch]} disabled={pending || menuBusy}
                onPress={() => {
                  setEditValue(localDateTime(new Date(Math.max(until ?? 0, Date.now() + 60 * 60 * 1000))));
                  setMenuError(""); setMenuPage("snooze");
                }}>
                <Text style={{ color: colors.foreground }}>{until === null ? "Snooze thread" : "Reschedule reminder"}</Text>
              </Pressable>
              {until !== null && <Pressable accessibilityRole="button" style={[s.menuItem, compact && s.touch]}
                disabled={pending || menuBusy} onPress={() => void saveSnooze(null)}>
                <Text style={{ color: colors.foreground }}>{snoozed ? "Wake now" : "Dismiss reminder"}</Text>
              </Pressable>}
            </>}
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
          {menuPage === "snooze" && <>
            <Text style={[s.menuHeading, { color: colors.foregroundMuted }]}>Remind me</Text>
            {["In 1 hour", "In 3 hours", "Tomorrow at 9:00"].map((label, index) =>
              <Pressable key={label} accessibilityRole="button" style={[s.menuItem, compact && s.touch]}
                disabled={menuBusy || pending} onPress={() => {
                  const now = Date.now();
                  void saveSnooze(index === 2 ? tomorrowAtNine(now) : now + (index === 0 ? 1 : 3) * 3600000);
                }}>
                <Text style={{ color: colors.foreground }}>{label}</Text>
              </Pressable>)}
            <Text style={[s.message, { color: colors.foregroundMuted }]}>Custom date and time (local)</Text>
            <TextInput accessibilityLabel="Reminder date and time" placeholder="YYYY-MM-DD HH:mm"
              placeholderTextColor={colors.foregroundMuted} value={editValue} onChangeText={setEditValue}
              autoCorrect={false} autoCapitalize="none" style={[s.menuInput, { color: colors.foreground, borderColor: colors.border }]} />
            <Pressable accessibilityRole="button" style={[s.menuItem, compact && s.touch]} disabled={menuBusy || pending}
              onPress={() => {
                const value = parseFutureLocalDateTime(editValue, Date.now());
                if (value === null) { setMenuError("Enter a future time as YYYY-MM-DD HH:mm."); return; }
                void saveSnooze(value);
              }}><Text style={{ color: colors.foreground }}>Save reminder</Text></Pressable>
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
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
    <Pressable accessibilityRole="button" accessibilityLabel={action + " " + title}
      onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
      disabled={pending} onPress={() => {
        if (snoozed || due) void setSnooze(reference, null, title);
        else change(reference, !settled, title);
      }}
      style={[s.action, compact && s.touchAction, { opacity: pending ? 0.45 : 1 }]}>
      <Icon name={settled || snoozed ? "Undo2" : "Check"} size={14} color={colors.foregroundMuted} />
    </Pressable>
  </View>;
}

function ProjectChoice({ project, selected, colors, pick }: {
  project: ProjectRef; selected: boolean; colors: Colors; pick: (name: string) => void;
}) {
  const item = useProject(project);
  if (!item) return null;
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }}
    onPress={() => pick(item.displayName)} style={[s.projectRow, Platform.OS !== "web" && s.touch, selected && { backgroundColor: colors.surface2 }]}>
    <Icon name={selected ? "FolderCheck" : "Folder"} size={15} color={colors.foregroundMuted} />
    <Text numberOfLines={1} style={[s.projectLabel, { color: colors.foreground }]}>{item.displayName}</Text>
  </Pressable>;
}

function SettledProject({ project, chats, renderChat, colors, searching }: {
  project: ProjectRef;
  chats: readonly AgentRef[];
  renderChat: (reference: AgentRef) => React.ReactNode;
  colors: Colors;
  searching: boolean;
}) {
  const item = useProject(project);
  const [expanded, setExpanded] = React.useState<boolean | null>(null);
  const open = expanded ?? chats.length > 0;
  if (!item) return null;
  return <View>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
      accessibilityLabel={item.displayName + ", " + chats.length + " settled chats"}
      onPress={() => setExpanded(!open)} style={[s.projectRow, Platform.OS !== "web" && s.touch]}>
      <Icon name="Folder" size={14} color={colors.foregroundMuted} />
      <Text numberOfLines={1} style={[s.projectLabel, { color: colors.foreground }]}>{item.displayName}</Text>
      <Text style={[s.small, { color: colors.foregroundMuted }]}>{chats.length}</Text>
      <Icon name={open ? "ChevronDown" : "ChevronRight"} size={12} color={colors.foregroundMuted} />
    </Pressable>
    {open && <View style={s.settledProjectChats}>
      {chats.length > 0 ? chats.map(renderChat) :
        <Text style={[s.message, { color: colors.foregroundMuted }]}>
          {searching ? "No matching settled chats" : "No settled chats yet"}
        </Text>}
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
  const compact = view.layout.compact || Platform.OS !== "web";
  React.useEffect(() => { if (!compact) return dockNavigation(); }, [compact]);
  const paseo = usePaseo();
  const [scope, setScope] = React.useState<{ key: string; name: string } | null>(null);
  const [search, setSearch] = React.useState("");
  const [searchFocused, setSearchFocused] = React.useState(false);
  const [picker, setPicker] = React.useState(false);
  const [projectSearch, setProjectSearch] = React.useState("");
  const [workingOpen, setWorkingOpen] = React.useState(true);
  const [settledOpen, setSettledOpen] = React.useState(true);
  const [snoozedOpen, setSnoozedOpen] = React.useState(false);
  const [now, setNow] = React.useState(Date.now);
  const [snoozePending, setSnoozePending] = React.useState<ReadonlySet<string>>(new Set());
  const [error, setError] = React.useState("");
  const [pending, setPending] = React.useState<ReadonlyMap<string, boolean>>(new Map());
  const locks = React.useRef(new Set<string>());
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
  const shelves = useAgents({
    where: agent => !agent.background
      && (!query || (agent.title || "Untitled thread").toLowerCase().includes(query))
      && (isSettled(agent.ref.key, agent.metadata?.[settledKey]) ||
        (projectByWorkspace.has(agent.workspace.key) &&
          (!selectedProject || projectByWorkspace.get(agent.workspace.key) === selectedProject.key))),
    orderBy: (left, right) => {
      const pinOrder = Number(pinnedKeys.has(right.workspace.key)) - Number(pinnedKeys.has(left.workspace.key));
      return pinOrder || right.createdAt.localeCompare(left.createdAt);
    },
    groupBy: agent => {
      if (isSettled(agent.ref.key, agent.metadata?.[settledKey])) {
        return "settled:" + (projectByWorkspace.get(agent.workspace.key) ?? "");
      }
      const reminder = snoozeState(agent.metadata?.[snoozeKey], now);
      if (reminder === "snoozed") return "snoozed";
      if (reminder === "due") return "due";
      if (agent.attentionReason !== "error" && (agent.status === "running" || agent.status === "initializing")) return "working";
      return "inbox";
    },
  });

  const scheduled = useAgents({
    where: agent => !agent.background && agent.metadata?.[settledKey] !== true &&
      snoozeState(agent.metadata?.[snoozeKey], now) === "snoozed",
    groupBy: agent => String(agent.metadata?.[snoozeKey]),
  });
  const nextWake = scheduled.reduce((next, group) => Math.min(next, Number(group.key)), Infinity);
  React.useEffect(() => {
    if (!Number.isFinite(nextWake)) return;
    const delay = Math.min(2147483647, Math.max(0, nextWake - Date.now()));
    const timeout = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timeout);
  }, [nextWake, now]);
  React.useEffect(() => {
    const listener = AppState.addEventListener("change", state => {
      if (state === "active") setNow(Date.now());
    });
    return () => listener.remove();
  }, []);

  function closePicker() {
    setPicker(false);
    setProjectSearch("");
  }

  const change: Change = async (agent, settled, title) => {
    if (locks.current.has(agent.key)) return;
    locks.current.add(agent.key);
    setPending(previous => new Map(previous).set(agent.key, settled));
    setError("");
    try {
      await paseo.agents.ref(agent).setMetadata(settled ? { [settledKey]: true, [snoozeKey]: null } : { [settledKey]: null });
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

  const setSnooze: SetSnooze = async (agent, until, title) => {
    if (locks.current.has(agent.key)) return false;
    locks.current.add(agent.key);
    setSnoozePending(old => new Set(old).add(agent.key));
    setError("");
    try {
      await paseo.agents.ref(agent).setMetadata({ [snoozeKey]: until });
      setNow(Date.now());
      if (until !== null) setSnoozedOpen(true);
      return true;
    } catch (cause) {
      setError("Could not update reminder for " + title + ". " +
        (cause instanceof Error ? cause.message : String(cause)));
      return false;
    } finally {
      locks.current.delete(agent.key);
      setSnoozePending(old => { const next = new Set(old); next.delete(agent.key); return next; });
    }
  };

  const workingCount = shelves.filter(group => group.key === "working" || group.key === "due").reduce((sum, group) => sum + group.items.length, 0);
  const dueCount = shelves.find(group => group.key === "due")?.items.length ?? 0;
  const snoozedCount = shelves.find(group => group.key === "snoozed")?.items.length ?? 0;
  const settledGroups = shelves.filter(group => group.key.startsWith("settled:"));
  const settledCount = settledGroups.reduce((total, group) => total + group.items.length, 0);
  const chatsByProject = new Map(settledGroups.map(group => [group.key.slice("settled:".length), group.items]));
  const projectKeys = new Set(projects.map(project => project.key));
  const otherSettledChats = settledGroups.flatMap(group =>
    projectKeys.has(group.key.slice("settled:".length)) ? [] : group.items);
  const renderChat = (reference: AgentRef, shelf: Shelf) =>
    <ThreadRow key={reference.key} reference={reference} shelf={shelf} pending={pending.has(reference.key) || snoozePending.has(reference.key)} change={change} setSnooze={setSnooze} view={view} />;
  const rows = (shelf: "inbox" | "working" | "snoozed" | "due") => shelves.find(group => group.key === shelf)?.items.map(reference =>
    renderChat(reference, shelf === "due" ? "working" : shelf));

  return <View testID="thread-inbox-layout" style={[s.panel, { backgroundColor: colors.surface0 }]}>
    {!compact && <View style={s.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close sidebar" style={s.iconButton}
        onPress={() => { if (Platform.OS !== "web" || !closeSidebar()) view.dismiss(); }}>
        <Icon name="PanelLeftClose" size={16} color={colors.foregroundMuted} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Go to Paseo home" style={s.brand}
        onPress={() => {
          if (openNewChat()) return;
          if (selectedProject) view.navigation.openProject(selectedProject);
          else setError("Enable New workspace in Settings > Sidebar to open the home screen.");
        }}>
        <Icon icon={paseoLogo} size={21} color={colors.foreground} />
        <Text style={{fontSize:15, fontWeight:"600", color:colors.foreground}}>Paseo</Text>
      </Pressable>
      {!compact && <>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" style={s.iconButton}
          onPress={() => navigateHistory("back")}><Icon name="ArrowLeft" size={15} color={colors.foregroundMuted} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Go forward" style={s.iconButton}
          onPress={() => navigateHistory("forward")}><Icon name="ArrowRight" size={15} color={colors.foregroundMuted} /></Pressable>
      </>}
    </View>}
    <View style={s.toolbar}>
      <View style={[s.search, { backgroundColor: colors.surface2 }, searchFocused && { borderColor: colors.accent }]}>
        <Icon name="Search" size={14} color={colors.foregroundMuted} />
        <TextInput accessibilityLabel="Search chats" placeholder="Search" value={search} onChangeText={setSearch}
          onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)}
          placeholderTextColor={colors.foregroundMuted} autoCorrect={false} autoCapitalize="none"
          style={[s.searchInput, { color: colors.foreground }]} />
        {search !== "" && <Pressable accessibilityRole="button" accessibilityLabel="Clear search"
          onPress={() => setSearch("")} style={[s.iconButton, compact && s.touchIcon]}><Icon name="X" size={14} color={colors.foregroundMuted} /></Pressable>}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={selectedProject && scope ? "Projects, " + scope.name : "Projects"}
        accessibilityState={{ expanded: picker }} onPress={() => picker ? closePicker() : setPicker(true)} style={[s.iconButton, compact && s.touchIcon]}>
        <Icon name="Folder" size={16} color={selectedProject ? colors.accent : colors.foregroundMuted} />
      </Pressable>
      {!compact && <>
        <Pressable accessibilityRole="button" accessibilityLabel="Sidebar navigation" testID="thread-inbox-navigation"
          onPress={closePicker} style={s.iconButton}><Icon name="Menu" size={16} color="#fff" /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="New chat" style={s.iconButton}
          onPress={() => {
            closePicker();
            if (openNewChat()) return;
            if (selectedProject) view.navigation.openProject(selectedProject);
            else setError("Enable New workspace in Settings > Sidebar to start a new chat here.");
          }}><Icon name="SquarePen" size={16} color={colors.foreground} /></Pressable>
      </>}
    </View>
    {picker && <View style={[s.projectPicker, { backgroundColor: colors.surface0, borderColor: colors.border }]}>
      <View style={[s.projectSearch, { borderColor: colors.accent }]}>
        <Icon name="Search" size={14} color={colors.foregroundMuted} />
        <TextInput autoFocus accessibilityLabel="Search projects" placeholder="Search projects..."
          value={projectSearch} onChangeText={setProjectSearch} placeholderTextColor={colors.foregroundMuted}
          autoCorrect={false} autoCapitalize="none" style={[s.searchInput, { color: colors.foreground }]} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled">
        {!compact && <Pressable accessibilityRole="button" style={s.projectRow}
          onPress={() => {
            if (openAddProject()) closePicker();
            else setError("Add project is unavailable");
          }}>
          <Icon name="FolderPlus" size={15} color={colors.foregroundMuted} />
          <Text style={[s.projectLabel, { color: colors.foreground }]}>Add project</Text>
        </Pressable>}
        <Pressable accessibilityRole="button" accessibilityState={{ selected: !selectedProject }}
          onPress={() => { setScope(null); closePicker(); }}
          style={[s.projectRow, compact && s.touch, !selectedProject && { backgroundColor: colors.surface2 }]}>
          <Icon name={selectedProject ? "Folder" : "FolderCheck"} size={15} color={colors.foregroundMuted} />
          <Text style={[s.projectLabel, { color: colors.foreground }]}>All projects</Text>
        </Pressable>
        {matchingProjects.map(project => <ProjectChoice key={project.key} project={project} colors={colors}
          selected={selectedProject?.key === project.key} pick={name => { setScope({ key: project.key, name }); closePicker(); }} />)}
        {matchingProjects.length === 0 && <Text style={[s.message, { color: colors.foregroundMuted }]}>
          {projectQuery ? "No matching projects" : "No projects yet"}
        </Text>}
      </ScrollView>
    </View>}
    <ScrollView style={s.grow} contentContainerStyle={s.list} keyboardShouldPersistTaps="handled">
      {rows("inbox")}
      {query && shelves.length === 0 ? <Text style={[s.message, { color: colors.foregroundMuted }]}>No matching chats</Text> : null}
    </ScrollView>
    {!!error && <Text accessibilityRole="alert" style={[s.message, { color: colors.statusDanger }]}>{error}</Text>}
    {workingCount > 0 && <>
      <ShelfButton label={dueCount ? "Working · " + dueCount + " due" : "Working"} count={workingCount} open={workingOpen} toggle={() => setWorkingOpen(open => !open)} view={view} />
      {workingOpen && <ScrollView style={s.drawer} contentContainerStyle={s.list}>{rows("due")}{rows("working")}</ScrollView>}
    </>}
    {snoozedCount > 0 && <>
      <ShelfButton label="Snoozed" count={snoozedCount} open={snoozedOpen} toggle={() => setSnoozedOpen(open => !open)} view={view} />
      {snoozedOpen && <ScrollView style={s.drawer} contentContainerStyle={s.list}>{rows("snoozed")}</ScrollView>}
    </>}
    <ShelfButton label="Settled" count={settledCount} open={settledOpen} toggle={() => setSettledOpen(open => !open)} view={view} />
    {settledOpen && <ScrollView style={s.drawer} contentContainerStyle={s.list} keyboardShouldPersistTaps="handled">
      {projects.map(project => <SettledProject key={project.key} project={project}
        chats={chatsByProject.get(project.key) ?? []} colors={colors} searching={query !== ""}
        renderChat={reference => renderChat(reference, "settled")} />)}
      {otherSettledChats.map(reference => renderChat(reference, "settled"))}
      {projects.length === 0 && settledCount === 0 &&
        <Text style={[s.message, { color: colors.foregroundMuted }]}>No projects yet</Text>}
    </ScrollView>}
  </View>;
}

const s = StyleSheet.create({
  panel: { flex: 1, minHeight: 0 },
  menuBackdrop: { flex: 1, justifyContent: "center", padding: 8 },
  menuDismiss: { ...StyleSheet.absoluteFillObject },
  menuShade: { ...StyleSheet.absoluteFillObject, backgroundColor: "#0005" },
  compactMenu: { width: "90%", maxWidth: 360, maxHeight: "80%" },
  touch: { minHeight: 44 },
  touchIcon: { width: 44, height: 44 },
  touchAction: { width: 44, height: 44 },
  menu: { width: 216, alignSelf: "center", borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingVertical: 6 },
  desktopSnoozeMenu: { maxHeight: "85%" },
  menuHeading: { paddingHorizontal: 16, paddingVertical: 8, fontSize: 12 },
  menuItem: { minHeight: 32, justifyContent: "center", paddingHorizontal: 16 },
  menuInput: { minHeight: 38, marginHorizontal: 16, paddingHorizontal: 8, borderWidth: 1, borderRadius: 6 },
  grow: { flex: 1, minWidth: 0 },
  header: { flexDirection:"row", alignItems:"center", paddingHorizontal:8, minHeight:40 },
  brand: { flex:1, flexDirection:"row", alignItems:"center", gap:7, paddingLeft:4 },
  toolbar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, minHeight: 38 },
  search: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 7, paddingLeft: 6,
    borderRadius: 7, borderWidth: 1, borderColor: "transparent" },
  searchInput: { flex: 1, minWidth: 0, minHeight: 32, fontSize: 13, paddingVertical: 5 },
  iconButton: { width: 29, height: 34, alignItems: "center", justifyContent: "center" },
  projectPicker: { marginHorizontal: 4, maxHeight: "55%", borderRadius: 6, borderWidth: StyleSheet.hairlineWidth },
  projectSearch: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, gap: 4, borderBottomWidth: 1 },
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
  drawer: { flexGrow: 0, maxHeight: "40%" },
  message: { padding: 8, fontSize: 12 },
});

export default function contribute(client: PluginClientContext) {
  return client.addSidebarView({ id: "inbox", title: "T3-Sidebar", Component: Inbox });
}
