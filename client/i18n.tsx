import * as React from "react";
import { defineTranslations, type PluginI18n } from "@getpaseo/plugin/client";

/**
 * English is the source of truth. `defineTranslations` validates at load time
 * that every other locale defines exactly the same keys with exactly the same
 * `{{placeholders}}`, and the `Record<keyof typeof en, string>` annotation below
 * makes TypeScript report a missing key while editing.
 *
 * Locale keys must be canonical BCP-47 tags (`zh`, `zh-CN`, ...); the SDK checks
 * this with `Intl.getCanonicalLocales`.
 */
const en = {
  title: "T3-Sidebar",

  // Working timer
  workingElapsed: "Working {{duration}}",
  elapsedSeconds: "{{seconds}}s",
  elapsedMinutes: "{{minutes}}m {{seconds}}s",

  // Thread rows
  untitledThread: "Untitled thread",
  now: "now",
  minutesAgo: "{{minutes}}m",
  hoursAgo: "{{hours}}h",
  daysAgo: "{{days}}d",
  statusSettled: "Settled",
  statusFailed: "Failed",
  statusWorking: "Working",
  statusDone: "Done",
  statusAttention: "Needs attention",
  restore: "Restore",
  settle: "Settle",
  chatSummary: "{{title}}, {{project}}, {{provider}}, {{status}}",
  actionForChat: "{{action}} {{title}}",

  // Chat context menu
  closeChatMenu: "Close chat menu",
  restoreThread: "Restore thread",
  settleThread: "Settle thread",
  copyPath: "Copy path",
  renameWorkspace: "Rename workspace",
  pinWorkspace: "Pin workspace",
  unpinWorkspace: "Unpin workspace",
  labels: "Labels",
  archiveWorkspace: "Archive workspace",
  workspaceName: "Workspace name",
  saveWorkspaceName: "Save workspace name",
  save: "Save",
  currentWorkspaceLabels: "Current workspace labels",
  removeLabel: "Remove {{label}}",
  newLabel: "New label",
  addLabel: "Add label",
  archiveConfirm: "Archive this workspace and its chats?",
  cancel: "Cancel",

  // Settlement
  settleFailed: "Could not settle {{title}}. {{message}}",
  restoreFailed: "Could not restore {{title}}. {{message}}",

  // Shelves
  settledChats: "{{name}}, {{chats}} settled chats",
  noMatchingSettledChats: "No matching settled chats",
  noSettledChats: "No settled chats yet",
  shelfSummary: "{{label}}, {{total}}",
  shelfWorking: "Working",
  shelfSettled: "Settled",

  // Header and toolbar
  closeSidebar: "Close sidebar",
  goHome: "Go to Paseo home",
  enableNewWorkspaceHome: "Enable New workspace in Settings > Sidebar to open the home screen.",
  goBack: "Go back",
  goForward: "Go forward",
  searchChats: "Search chats",
  search: "Search",
  clearSearch: "Clear search",
  projectsWithScope: "Projects, {{project}}",
  projects: "Projects",
  sidebarNavigation: "Sidebar navigation",
  newChat: "New chat",
  enableNewWorkspaceChat: "Enable New workspace in Settings > Sidebar to start a new chat here.",

  // Project picker and empty states
  searchProjects: "Search projects",
  searchProjectsPlaceholder: "Search projects...",
  addProjectUnavailable: "Add project is unavailable",
  addProject: "Add project",
  allProjects: "All projects",
  noMatchingProjects: "No matching projects",
  noProjects: "No projects yet",
  noMatchingChats: "No matching chats",
} as const;

const zh: Record<keyof typeof en, string> = {
  title: "T3 侧边栏",

  workingElapsed: "运行中 {{duration}}",
  elapsedSeconds: "{{seconds}}秒",
  elapsedMinutes: "{{minutes}}分 {{seconds}}秒",

  untitledThread: "未命名会话",
  now: "刚刚",
  minutesAgo: "{{minutes}}分",
  hoursAgo: "{{hours}}小时",
  daysAgo: "{{days}}天",
  statusSettled: "已处理",
  statusFailed: "失败",
  statusWorking: "运行中",
  statusDone: "已完成",
  statusAttention: "需处理",
  restore: "恢复",
  settle: "标记已处理",
  chatSummary: "{{title}}，{{project}}，{{provider}}，{{status}}",
  actionForChat: "{{action}} {{title}}",

  closeChatMenu: "关闭会话菜单",
  restoreThread: "恢复会话",
  settleThread: "标记会话为已处理",
  copyPath: "复制路径",
  renameWorkspace: "重命名工作区",
  pinWorkspace: "固定工作区",
  unpinWorkspace: "取消固定工作区",
  labels: "标签",
  archiveWorkspace: "归档工作区",
  workspaceName: "工作区名称",
  saveWorkspaceName: "保存工作区名称",
  save: "保存",
  currentWorkspaceLabels: "当前工作区标签",
  removeLabel: "移除 {{label}}",
  newLabel: "新标签",
  addLabel: "添加标签",
  archiveConfirm: "归档此工作区及其会话？",
  cancel: "取消",

  settleFailed: "无法标记为已处理：{{title}}。{{message}}",
  restoreFailed: "无法恢复：{{title}}。{{message}}",

  settledChats: "{{name}}，{{chats}} 个已处理会话",
  noMatchingSettledChats: "没有匹配的已处理会话",
  noSettledChats: "暂无已处理会话",
  shelfSummary: "{{label}}，{{total}}",
  shelfWorking: "运行中",
  shelfSettled: "已处理",

  closeSidebar: "关闭侧边栏",
  goHome: "前往 Paseo 主页",
  enableNewWorkspaceHome: "请在 设置 > 侧边栏 中启用“新建工作区”，以打开主页。",
  goBack: "后退",
  goForward: "前进",
  searchChats: "搜索会话",
  search: "搜索",
  clearSearch: "清除搜索",
  projectsWithScope: "项目：{{project}}",
  projects: "项目",
  sidebarNavigation: "侧边栏导航",
  newChat: "新建会话",
  enableNewWorkspaceChat: "请在 设置 > 侧边栏 中启用“新建工作区”，以便在这里新建会话。",

  searchProjects: "搜索项目",
  searchProjectsPlaceholder: "搜索项目...",
  addProjectUnavailable: "无法添加项目",
  addProject: "添加项目",
  allProjects: "所有项目",
  noMatchingProjects: "没有匹配的项目",
  noProjects: "暂无项目",
  noMatchingChats: "没有匹配的会话",
};

export const messages = defineTranslations({ resources: { en, zh } });

export type MessageKey = keyof typeof en;
export type MessageOptions = Record<string, string | number>;
export type Translate = (key: MessageKey, options?: MessageOptions) => string;

/**
 * The view props a sidebar view receives (`PluginSidebarViewProps`) carry no
 * locale, and `useTranslation` from the SDK needs the host's
 * `PluginTranslationProvider` to be mounted around the view. Rather than depend
 * on that, the runtime handed to `contribute` is carried down through this
 * context: it is the same `PluginI18n` the host resolves contribution titles
 * with, so nothing can be missing at render time.
 */
const I18nContext = React.createContext<PluginI18n | null>(null);

export function TranslationsProvider({ runtime, children }: {
  runtime: PluginI18n;
  children: React.ReactNode;
}) {
  return <I18nContext.Provider value={runtime}>{children}</I18nContext.Provider>;
}

export function useTranslate(): Translate {
  const runtime = React.useContext(I18nContext);
  return React.useCallback<Translate>((key, options) => {
    if (!runtime) throw new Error("T3-Sidebar needs the plugin client i18n runtime");
    return translate(runtime, key, options);
  }, [runtime]);
}

/** `PluginI18n.t` is generic over the resource; this narrows it to our keys. */
function translate(runtime: PluginI18n, key: MessageKey, options?: MessageOptions): string {
  const t = runtime.t as unknown as (
    translations: typeof messages,
    key: MessageKey,
    options?: MessageOptions,
  ) => string;
  return t(messages, key, options);
}
