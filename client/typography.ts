import * as React from "react";
import { StyleSheet } from "react-native";

/** Text and touch-target sizes for desktop layouts. */
const regular = StyleSheet.create({
  title: { fontSize: 14, lineHeight: 20, marginVertical: 2 },
  rowTitle: { fontSize: 13, lineHeight: 18 },
  small: { fontSize: 11, lineHeight: 16 },
  statusLabel: { fontSize: 12, fontWeight: "600" },
  label: { fontSize: 12, fontWeight: "500" },
  message: { padding: 8, fontSize: 12 },
  menuText: { fontSize: 13 },
  projectLabel: { flex: 1, fontSize: 13, fontWeight: "500" },
  subagentTitle: { fontSize: 12, lineHeight: 18 },
  searchInput: { fontSize: 13 },
  chipText: { fontSize: 10, fontWeight: "600" },
  initialsText: { fontSize: 9, fontWeight: "700" },
  initials: { minWidth: 18, height: 16 },
  iconButton: { width: 29, height: 34 },
  menuItem: { minHeight: 32 },
});

/** Larger text and touch targets for phones, where the desktop sizes read too small. */
const compact = StyleSheet.create({
  title: { fontSize: 16, lineHeight: 22, marginVertical: 2 },
  rowTitle: { fontSize: 15, lineHeight: 20 },
  small: { fontSize: 13, lineHeight: 18 },
  statusLabel: { fontSize: 13, fontWeight: "600" },
  label: { fontSize: 14, fontWeight: "500" },
  message: { padding: 10, fontSize: 14 },
  menuText: { fontSize: 16 },
  projectLabel: { flex: 1, fontSize: 16, fontWeight: "500" },
  subagentTitle: { fontSize: 14, lineHeight: 20 },
  // 16px keeps iOS Safari from zooming the page when the search field takes focus.
  searchInput: { fontSize: 16 },
  chipText: { fontSize: 12, fontWeight: "600" },
  initialsText: { fontSize: 11, fontWeight: "700" },
  initials: { minWidth: 22, height: 20 },
  iconButton: { width: 40, height: 44 },
  menuItem: { minHeight: 44 },
});

export type TypeScale = { t: typeof regular; compact: boolean; icon: (size: number) => number };

const regularScale: TypeScale = { t: regular, compact: false, icon: size => size };
const compactScale: TypeScale = { t: compact, compact: true, icon: size => Math.round(size * 1.2) };

export const typeScaleFor = (isCompact: boolean) => isCompact ? compactScale : regularScale;

export const TypeScaleContext = React.createContext<TypeScale>(regularScale);

export const useTypeScale = () => React.useContext(TypeScaleContext);
