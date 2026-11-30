import * as React from "react";
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import {
  useAgent, useAgents, useHosts, usePaseo, useProject, useProjects, useWorkspace, useWorkspaces,
  type AgentRef, type PluginClientContext, type PluginI18n, type PluginSidebarViewProps, type ProjectRef,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, copyText } from "@getpaseo/plugin/client/ui";
import { dockNavigation, openAddProject, openNewChat, closeSidebar, navigateHistory } from "./client/web";
import { messages, TranslationsProvider, useTranslate } from "./client/i18n";
import { paseoLogo } from "./client/paseo-logo";
import { providerIcons } from "./client/provider-icons";

const settledKey = "thread-inbox.settled";
type Props = PluginSidebarViewProps;
type Colors = Props["theme"]["colors"];
type Shelf = "inbox" | "working" | "settled";
type Change = (reference: AgentRef, settled: boolean, title: string) => void;

function WorkingTime({ since }: { since: string | null }) {
  const t = useTranslate();
  const [mounted] = React.useState(Date.now);
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const start = Date.parse(since ?? "");
  const seconds = Math.max(0, Math.floor((now - (Number.isFinite(start) ? start : mounted)) / 1000));
  const duration = seconds < 60
    ? t("elapsedSeconds", { seconds })
    : t("elapsedMinutes", { minutes: Math.floor(seconds / 60), seconds: seconds % 60 });
  return <View style={s.status}>
    <ActivityIndicator size={13} color="#469fff" />
    <Text style={[s.statusLabel, { color: "#469fff", fontVariant: ["tabular-nums"] }]}>
      {t("workingElapsed", { duration })}
    </Text>
  </View>;
}

function ThreadRow({ reference, shelf, pending, change, view }: {
  reference: AgentRef; shelf: Shelf; pending: boolean; change: Change; view: Props;
}) {
  const agent = useAgent(reference);
  const t = useTranslate();
  if (!agent) return null;
  const failed = agent.status === "error" || agent.attentionReason === "error";
  const done = agent.status === "idle" && agent.attentionReason === "finished";
  return <ThreadCard reference={reference} workspace={agent.workspace} shelf={shelf} pending={pending}
    change={change} view={view} title={agent.title || t("untitledThread")} provider={agent.provider}
    activity={agent.lastActivityAt} failed={failed} done={done} attention={agent.requiresAttention && !done} />;
}

function ThreadCard({ reference, workspace, shelf, pending, change, view, title, provider, activity,
  failed, done, attention }: {
  reference: AgentRef; workspace: WorkspaceRef; shelf: Shelf; pending: boolean; change: Change; view: Props;
  title: string; provider: string; activity: string; failed: boolean; done: boolean; attention: boolean;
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
  const t = useTranslate();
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
  const card = !settled && (working || done);
  const brand = providerIcons[provider === "claude-code" ? "claude" : provider];
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(activity)) / 60000));
  const age = !Number.isFinite(minutes) ? "" : minutes < 1 ? t("now") :
    minutes < 60 ? t("minutesAgo", { minutes }) :
      minutes < 1440 ? t("hoursAgo", { hours: Math.floor(minutes / 60) }) :
        t("daysAgo", { days: Math.floor(minutes / 1440) });
  const status = settled ? t("statusSettled") : failed ? t("statusFailed") : working ? t("statusWorking") :
    done ? t("statusDone") : attention ? t("statusAttention") : age;
  const project = item.projectDisplayName;
  const host = hosts.find(entry => entry.serverId === reference.hostId)?.label ?? item.name;
  const action = settled ? t("restore") : t("settle");
  return <View ref={cardRef} style={[s.card, { backgroundColor: card || selected || hover ? colors.surface2 : colors.surface0 }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={t("chatSummary", { title, project, provider, status })}
      accessibilityState={{ selected }} onPress={() => view.navigation.openAgent(reference)}
      onLongPress={() => { if (Platform.OS !== "web") { setMenuError(""); setMenuPage("main"); setMenuOpen(true); } }}
      onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
      style={{ paddingHorizontal: 10, paddingVertical: settled ? 5 : 8 }}>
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
            working ? <WorkingTime since={item.status === "running" ? item.statusEnteredAt : null} /> :
            done ? <View style={s.status}>
              <Icon name="CircleCheck" size={14} color={colors.statusSuccess} />
              <Text style={[s.statusLabel, { color: colors.statusSuccess }]}>{t("statusDone")}</Text>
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
      <View style={s.menuBackdrop}>
        <Pressable accessibilityRole="button" accessibilityLabel={t("closeChatMenu")} onPress={() => setMenuOpen(false)} style={s.menuDismiss} />
        <View accessibilityViewIsModal style={[s.menu, Platform.OS === "web" ? { position: "absolute", left: menuPosition.left, top: menuPosition.top } : null, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
          {menuPage === "main" && <>
            <Pressable accessibilityRole="button" style={s.menuItem} disabled={pending}
              onPress={() => { setMenuOpen(false); change(reference, !settled, title); }}>
              <Text style={{ color: colors.foreground }}>{settled ? t("restoreThread") : t("settleThread")}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={s.menuItem} disabled={menuBusy} onPress={async () => {
              setMenuBusy(true); setMenuError("");
              try { await copyText(item.directory); setMenuOpen(false); }
              catch (cause) { setMenuError(cause instanceof Error ? cause.message : String(cause)); }
              finally { setMenuBusy(false); }
            }}><Text style={{ color: colors.foreground }}>{t("copyPath")}</Text></Pressable>
            <Pressable accessibilityRole="button" style={s.menuItem} onPress={() => {
              setEditValue(item.title ?? item.name); setMenuError(""); setMenuPage("rename");
            }}><Text style={{ color: colors.foreground }}>{t("renameWorkspace")}</Text></Pressable>
            <Pressable accessibilityRole="button" style={s.menuItem} disabled={menuBusy} onPress={async () => {
              setMenuBusy(true); setMenuError("");
              try { await paseo.workspaces.ref(workspace).setPinned(!item.pinnedAt); setMenuOpen(false); }
              catch (cause) { setMenuError(cause instanceof Error ? cause.message : String(cause)); }
              finally { setMenuBusy(false); }
            }}><Text style={{ color: colors.foreground }}>{item.pinnedAt ? t("unpinWorkspace") : t("pinWorkspace")}</Text></Pressable>
            <Pressable accessibilityRole="button" style={s.menuItem} onPress={() => {
              setEditValue(""); setMenuError(""); setMenuPage("labels");
            }}><Text style={{ color: colors.foreground }}>{t("labels")}</Text></Pressable>
            <Pressable accessibilityRole="button" style={s.menuItem} onPress={() => {
              setMenuError(""); setMenuPage("archive");
            }}><Text style={{ color: colors.foreground }}>{t("archiveWorkspace")}</Text></Pressable>
          </>}
          {menuPage === "rename" && <>
            <Text style={[s.message, { color: colors.foregroundMuted }]}>{t("workspaceName")}</Text>
            <TextInput accessibilityLabel={t("workspaceName")} value={editValue} onChangeText={setEditValue}
              autoFocus style={[s.menuInput, { color: colors.foreground, borderColor: colors.border }]} />
            <Pressable accessibilityRole="button" accessibilityLabel={t("saveWorkspaceName")} style={s.menuItem}
              disabled={menuBusy || !editValue.trim()} onPress={async () => {
                setMenuBusy(true); setMenuError("");
                try { await paseo.workspaces.ref(workspace).setTitle(editValue.trim()); setMenuOpen(false); }
                catch (cause) { setMenuError(cause instanceof Error ? cause.message : String(cause)); }
                finally { setMenuBusy(false); }
              }}><Text style={{ color: colors.foreground }}>{t("save")}</Text></Pressable>
          </>}
          {menuPage === "labels" && <>
            <Text style={[s.message, { color: colors.foregroundMuted }]}>{t("currentWorkspaceLabels")}</Text>
            {item.labels.map(label => <Pressable key={label} accessibilityRole="button" style={s.menuItem}
              disabled={menuBusy} onPress={async () => {
                setMenuBusy(true); setMenuError("");
                try { await paseo.workspaces.ref(workspace).setLabel(label, { assigned: false }); }
                catch (cause) { setMenuError(cause instanceof Error ? cause.message : String(cause)); }
                finally { setMenuBusy(false); }
              }}><Text style={{ color: colors.foreground }}>{t("removeLabel", { label })}</Text></Pressable>)}
            <TextInput accessibilityLabel={t("newLabel")} placeholder={t("addLabel")} placeholderTextColor={colors.foregroundMuted}
              value={editValue} onChangeText={setEditValue} style={[s.menuInput, { color: colors.foreground, borderColor: colors.border }]} />
            <Pressable accessibilityRole="button" style={s.menuItem} disabled={menuBusy || !editValue.trim()} onPress={async () => {
              setMenuBusy(true); setMenuError("");
              try { await paseo.workspaces.ref(workspace).setLabel(editValue.trim(), { assigned: true }); setEditValue(""); }
              catch (cause) { setMenuError(cause instanceof Error ? cause.message : String(cause)); }
              finally { setMenuBusy(false); }
            }}><Text style={{ color: colors.foreground }}>{t("addLabel")}</Text></Pressable>
          </>}
          {menuPage === "archive" && <>
            <Text style={[s.message, { color: colors.foreground }]}>{t("archiveConfirm")}</Text>
            <Pressable accessibilityRole="button" style={s.menuItem} disabled={menuBusy} onPress={async () => {
              setMenuBusy(true); setMenuError("");
              try { await paseo.workspaces.ref(workspace).archive(); setMenuOpen(false); }
              catch (cause) { setMenuError(cause instanceof Error ? cause.message : String(cause)); }
              finally { setMenuBusy(false); }
            }}><Text style={{ color: colors.statusDanger }}>{t("archiveWorkspace")}</Text></Pressable>
          </>}
          {!!menuError && <Text accessibilityRole="alert" style={[s.message, { color: colors.statusDanger }]}>{menuError}</Text>}
          <Pressable accessibilityRole="button" style={s.menuItem} onPress={() => setMenuOpen(false)}>
            <Text style={{ color: colors.foregroundMuted }}>{t("cancel")}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
    <Pressable accessibilityRole="button" accessibilityLabel={t("actionForChat", { action, title })}
      onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
      disabled={pending} onPress={() => change(reference, !settled, title)}
      style={[s.action, { opacity: pending ? 0.45 : 1 }]}>
      <Icon name={settled ? "Undo2" : "Check"} size={14} color={colors.foregroundMuted} />
    </Pressable>
  </View>;
}

function ProjectChoice({ project, selected, colors, pick }: {
  project: ProjectRef; selected: boolean; colors: Colors; pick: (name: string) => void;
}) {
  const item = useProject(project);
  if (!item) return null;
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }}
    onPress={() => pick(item.displayName)} style={[s.projectRow, selected && { backgroundColor: colors.surface2 }]}>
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
  const t = useTranslate();
  const [expanded, setExpanded] = React.useState<boolean | null>(null);
  const open = expanded ?? chats.length > 0;
  if (!item) return null;
  return <View>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
      accessibilityLabel={t("settledChats", { name: item.displayName, chats: chats.length })}
      onPress={() => setExpanded(!open)} style={s.projectRow}>
      <Icon name="Folder" size={14} color={colors.foregroundMuted} />
      <Text numberOfLines={1} style={[s.projectLabel, { color: colors.foreground }]}>{item.displayName}</Text>
      <Text style={[s.small, { color: colors.foregroundMuted }]}>{chats.length}</Text>
      <Icon name={open ? "ChevronDown" : "ChevronRight"} size={12} color={colors.foregroundMuted} />
    </Pressable>
    {open && <View style={s.settledProjectChats}>
      {chats.length > 0 ? chats.map(renderChat) :
        <Text style={[s.message, { color: colors.foregroundMuted }]}>
          {searching ? t("noMatchingSettledChats") : t("noSettledChats")}
        </Text>}
    </View>}
  </View>;
}

function ShelfButton({ label, count, open, toggle, view }: {
  label: string; count: number; open: boolean; toggle: () => void; view: Props;
}) {
  const t = useTranslate();
  const { colors } = view.theme;
  return <Pressable accessibilityRole="button" accessibilityLabel={t("shelfSummary", { label, total: count })}
    accessibilityState={{ expanded: open }} onPress={toggle}
    style={[s.toggle, { minHeight: view.layout.compact ? 44 : 36, borderColor: colors.border }]}>
    <Text style={[s.label, s.grow, { color: colors.foregroundMuted }]}>{label}</Text>
    <Text style={[s.label, { color: colors.foregroundMuted }]}>{count}</Text>
    <Icon name={open ? "ChevronDown" : "ChevronRight"} size={12} color={colors.foregroundMuted} />
  </Pressable>;
}

function Inbox(view: Props) {
  const t = useTranslate();
  const { colors } = view.theme;
  React.useEffect(dockNavigation, []);
  const paseo = usePaseo();
  const [scope, setScope] = React.useState<{ key: string; name: string } | null>(null);
  const [search, setSearch] = React.useState("");
  const [searchFocused, setSearchFocused] = React.useState(false);
  const [picker, setPicker] = React.useState(false);
  const [projectSearch, setProjectSearch] = React.useState("");
  const [workingOpen, setWorkingOpen] = React.useState(true);
  const [settledOpen, setSettledOpen] = React.useState(true);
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
      && (!query || (agent.title || t("untitledThread")).toLowerCase().includes(query))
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
      if (agent.attentionReason !== "error" && (agent.status === "running" || agent.status === "initializing")) return "working";
      return "inbox";
    },
  });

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
      await paseo.agents.ref(agent).setMetadata({ [settledKey]: settled || null });
    } catch (cause) {
      setError(t(settled ? "settleFailed" : "restoreFailed", {
        title,
        message: cause instanceof Error ? cause.message : String(cause),
      }));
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
    <View style={s.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("closeSidebar")} style={s.iconButton}
        onPress={() => { if (Platform.OS !== "web" || !closeSidebar()) view.dismiss(); }}>
        <Icon name="PanelLeftClose" size={16} color={colors.foregroundMuted} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t("goHome")} style={s.brand}
        onPress={() => {
          if (openNewChat()) return;
          if (selectedProject) view.navigation.openProject(selectedProject);
          else setError(t("enableNewWorkspaceHome"));
        }}>
        <Icon icon={paseoLogo} size={21} color={colors.foreground} />
        <Text style={{fontSize:15, fontWeight:"600", color:colors.foreground}}>Paseo</Text>
      </Pressable>
      {Platform.OS === "web" && <>
        <Pressable accessibilityRole="button" accessibilityLabel={t("goBack")} style={s.iconButton}
          onPress={() => navigateHistory("back")}><Icon name="ArrowLeft" size={15} color={colors.foregroundMuted} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t("goForward")} style={s.iconButton}
          onPress={() => navigateHistory("forward")}><Icon name="ArrowRight" size={15} color={colors.foregroundMuted} /></Pressable>
      </>}
    </View>
    <View style={s.toolbar}>
      <View style={[s.search, { backgroundColor: colors.surface2 }, searchFocused && { borderColor: colors.accent }]}>
        <Icon name="Search" size={14} color={colors.foregroundMuted} />
        <TextInput accessibilityLabel={t("searchChats")} placeholder={t("search")} value={search} onChangeText={setSearch}
          onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)}
          placeholderTextColor={colors.foregroundMuted} autoCorrect={false} autoCapitalize="none"
          style={[s.searchInput, { color: colors.foreground }]} />
        {search !== "" && <Pressable accessibilityRole="button" accessibilityLabel={t("clearSearch")}
          onPress={() => setSearch("")} style={s.iconButton}><Icon name="X" size={14} color={colors.foregroundMuted} /></Pressable>}
      </View>
      <Pressable accessibilityRole="button"
        accessibilityLabel={selectedProject && scope ? t("projectsWithScope", { project: scope.name }) : t("projects")}
        accessibilityState={{ expanded: picker }} onPress={() => picker ? closePicker() : setPicker(true)} style={s.iconButton}>
        <Icon name="Folder" size={16} color={selectedProject ? colors.accent : colors.foregroundMuted} />
      </Pressable>
      {Platform.OS === "web" && <>
        <Pressable accessibilityRole="button" accessibilityLabel={t("sidebarNavigation")} testID="thread-inbox-navigation"
          onPress={closePicker} style={s.iconButton}><Icon name="Menu" size={16} color="#fff" /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t("newChat")} style={s.iconButton}
          onPress={() => {
            closePicker();
            if (openNewChat()) return;
            if (selectedProject) view.navigation.openProject(selectedProject);
            else setError(t("enableNewWorkspaceChat"));
          }}><Icon name="SquarePen" size={16} color={colors.foreground} /></Pressable>
      </>}
    </View>
    {picker && <View style={[s.projectPicker, { backgroundColor: colors.surface0, borderColor: colors.border }]}>
      <View style={[s.projectSearch, { borderColor: colors.accent }]}>
        <Icon name="Search" size={14} color={colors.foregroundMuted} />
        <TextInput autoFocus accessibilityLabel={t("searchProjects")} placeholder={t("searchProjectsPlaceholder")}
          value={projectSearch} onChangeText={setProjectSearch} placeholderTextColor={colors.foregroundMuted}
          autoCorrect={false} autoCapitalize="none" style={[s.searchInput, { color: colors.foreground }]} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled">
        {Platform.OS === "web" && <Pressable accessibilityRole="button" style={s.projectRow}
          onPress={() => {
            if (openAddProject()) closePicker();
            else setError(t("addProjectUnavailable"));
          }}>
          <Icon name="FolderPlus" size={15} color={colors.foregroundMuted} />
          <Text style={[s.projectLabel, { color: colors.foreground }]}>{t("addProject")}</Text>
        </Pressable>}
        <Pressable accessibilityRole="button" accessibilityState={{ selected: !selectedProject }}
          onPress={() => { setScope(null); closePicker(); }}
          style={[s.projectRow, !selectedProject && { backgroundColor: colors.surface2 }]}>
          <Icon name={selectedProject ? "Folder" : "FolderCheck"} size={15} color={colors.foregroundMuted} />
          <Text style={[s.projectLabel, { color: colors.foreground }]}>{t("allProjects")}</Text>
        </Pressable>
        {matchingProjects.map(project => <ProjectChoice key={project.key} project={project} colors={colors}
          selected={selectedProject?.key === project.key} pick={name => { setScope({ key: project.key, name }); closePicker(); }} />)}
        {matchingProjects.length === 0 && <Text style={[s.message, { color: colors.foregroundMuted }]}>
          {projectQuery ? t("noMatchingProjects") : t("noProjects")}
        </Text>}
      </ScrollView>
    </View>}
    <ScrollView style={s.grow} contentContainerStyle={s.list} keyboardShouldPersistTaps="handled">
      {rows("inbox")}
      {query && shelves.length === 0 ? <Text style={[s.message, { color: colors.foregroundMuted }]}>{t("noMatchingChats")}</Text> : null}
    </ScrollView>
    {!!error && <Text accessibilityRole="alert" style={[s.message, { color: colors.statusDanger }]}>{error}</Text>}
    {workingCount > 0 && <>
      <ShelfButton label={t("shelfWorking")} count={workingCount} open={workingOpen} toggle={() => setWorkingOpen(open => !open)} view={view} />
      {workingOpen && <ScrollView style={s.drawer} contentContainerStyle={s.list}>{rows("working")}</ScrollView>}
    </>}
    <ShelfButton label={t("shelfSettled")} count={settledCount} open={settledOpen} toggle={() => setSettledOpen(open => !open)} view={view} />
    {settledOpen && <ScrollView style={s.drawer} contentContainerStyle={s.list} keyboardShouldPersistTaps="handled">
      {projects.map(project => <SettledProject key={project.key} project={project}
        chats={chatsByProject.get(project.key) ?? []} colors={colors} searching={query !== ""}
        renderChat={reference => renderChat(reference, "settled")} />)}
      {otherSettledChats.map(reference => renderChat(reference, "settled"))}
      {projects.length === 0 && settledCount === 0 &&
        <Text style={[s.message, { color: colors.foregroundMuted }]}>{t("noProjects")}</Text>}
    </ScrollView>}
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

/** Carries the client i18n runtime down to the view and resolves the host language for the title. */
function withTranslations(runtime: PluginI18n, Inner: React.ComponentType<Props>) {
  return function TranslatedView(props: Props) {
    return <TranslationsProvider runtime={runtime}><Inner {...props} /></TranslationsProvider>;
  };
}

export default function contribute(client: PluginClientContext) {
  return client.addSidebarView({
    id: "inbox",
    title: messages.message("title"),
    Component: withTranslations(client.i18n, Inbox),
  });
}
