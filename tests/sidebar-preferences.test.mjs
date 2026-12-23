import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { sidebarPreferences } from "../client/sidebar-preferences.ts";

const compiled = ts.transpileModule(
  readFileSync(new URL("../index.client.tsx", import.meta.url), "utf8"),
  { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } },
).outputText;

function renderSidebar(platform, settings) {
  const jsx = (type, props, key) => ({ type, props, key });
  const modules = {
    react: {
      useEffect() {},
      useState: initial => [typeof initial === "function" ? initial() : initial, () => {}],
      useRef: current => ({ current }),
      useMemo: create => create(),
    },
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" },
    "react-native": new Proxy({
      Platform: { OS: platform }, StyleSheet: { create: value => value },
    }, { get: (target, key) => target[key] ?? key }),
    "@getpaseo/plugin/client": {
      useSettings: definition => {
        assert.equal(definition, sidebarPreferences);
        return settings;
      },
      usePaseo: () => ({}),
      useProjects: () => [],
      useWorkspaces: () => [],
      useAgents: () => [],
    },
    "@getpaseo/plugin/client/ui": {},
    "./client/web": {},
    "./client/paseo-logo": {},
    "./client/provider-icons": {},
    "./client/snooze": {},
    "./client/sidebar-preferences": { sidebarPreferences },
  };
  const context = { exports: {}, require: name => modules[name] };
  runInNewContext(compiled, context);
  let Inbox;
  context.exports.default({ addSidebarView: ({ Component }) => { Inbox = Component; } });
  const tree = Inbox({
    theme: { colors: {} }, layout: { compact: platform !== "web" },
    active: {}, navigation: {},
  });
  function find(node) {
    if (Array.isArray(node)) return node.map(find).find(Boolean);
    if (!node?.props) return;
    if (node.type?.name === "ShelfButton" && node.props.label === "Settled") return node.props;
    return find(node.props.children);
  }
  return find(tree);
}

test("device settings default to collapsed and preserve either saved boolean", () => {
  assert.equal(sidebarPreferences.scope, "device");
  assert.deepEqual(sidebarPreferences.schema.parse({}), { settledOpen: false });
  for (const open of [true, false]) {
    assert.deepEqual(sidebarPreferences.schema.parse(JSON.parse(JSON.stringify({ settledOpen: open }))), { settledOpen: open });
  }
  assert.equal(sidebarPreferences.schema.safeParse({ settledOpen: "true" }).success, false);
});

for (const platform of ["web", "ios", "android"]) {
  test(platform + ": first open collapsed, manually expand, reopen expanded, manually collapse, reopen collapsed", async () => {
    let stored = sidebarPreferences.schema.parse({});
    let revision = 0;
    const reads = () => ({
      status: "ready", values: sidebarPreferences.schema.parse(stored), revision: String(revision),
      saving: false,
      async save(values, expected) {
        assert.equal(expected, String(revision));
        stored = sidebarPreferences.schema.parse(values);
        revision++;
        return true;
      },
    });
    let shelf = renderSidebar(platform, reads());
    assert.equal(shelf.open, false);
    shelf.toggle();
    await Promise.resolve();
    shelf = renderSidebar(platform, reads());
    assert.equal(shelf.open, true);
    shelf.toggle();
    await Promise.resolve();
    shelf = renderSidebar(platform, reads());
    assert.equal(shelf.open, false);
    assert.equal(revision, 2);
  });
  test(platform + ": collapsed and disabled while saved choice loads", () => {
    const shelf = renderSidebar(platform, { status: "loading", saving: false });
    assert.equal(shelf.open, false);
    assert.equal(shelf.disabled, true);
  });
}
