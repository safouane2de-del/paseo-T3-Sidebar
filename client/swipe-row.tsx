import * as React from "react";
import {
  Animated, Easing, StyleSheet, Text, View,
  type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView as NativeScrollView,
} from "react-native";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";

/**
 * A row that commits an action when swiped left past half its width, the way mail apps archive.
 *
 * It is a two-page horizontal pager: the row, then the action. Paseo's horizontal ScrollView keeps the
 * touches that start on it, so the swipe never fights the mobile drawer's close pan, and paging gives
 * the platform's own fling and snap physics on iOS, Android and mobile browsers. Once the action page
 * settles, the row folds its height away and then runs the action.
 */
export function SwipeRow({ enabled, locked = false, label, icon, tint, tintForeground, idle, idleForeground, onCommit, children }: {
  enabled: boolean; label: string; icon: string;
  /** Keeps the row from being swiped while its action is already in flight. */
  locked?: boolean;
  /** Action colors once the swipe passes the commit point, and before it. */
  tint: string; tintForeground: string; idle: string; idleForeground: string;
  onCommit: () => void; children: React.ReactNode;
}) {
  const [width, setWidth] = React.useState(0);
  const [height, setHeight] = React.useState(0);
  const [folding, setFolding] = React.useState(false);
  const offset = React.useRef(new Animated.Value(0)).current;
  const armed = React.useRef(new Animated.Value(0)).current;
  const fold = React.useRef(new Animated.Value(1)).current;
  const scroller = React.useRef<NativeScrollView>(null);
  const armedNow = React.useRef(false);
  const committed = React.useRef(false);
  const settleTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const resetTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = React.useRef(true);
  const commitRef = React.useRef(onCommit);
  commitRef.current = onCommit;

  React.useEffect(() => () => {
    mounted.current = false;
    if (settleTimer.current) clearTimeout(settleTimer.current);
    if (resetTimer.current) clearTimeout(resetTimer.current);
  }, []);

  const setArmed = (next: boolean) => {
    if (armedNow.current === next) return;
    armedNow.current = next;
    Animated.spring(armed, { toValue: next ? 1 : 0, useNativeDriver: false, speed: 28, bounciness: 9 }).start();
  };

  const reset = () => {
    committed.current = false;
    scroller.current?.scrollTo({ x: 0, animated: false });
    offset.setValue(0);
    armed.setValue(0);
    armedNow.current = false;
    fold.setValue(1);
    setFolding(false);
  };

  const commit = () => {
    if (committed.current) return;
    committed.current = true;
    setArmed(true);
    setFolding(true);
    Animated.timing(fold, {
      toValue: 0, duration: 240, easing: Easing.inOut(Easing.cubic), useNativeDriver: false,
    }).start(() => {
      commitRef.current();
      // The row normally leaves this shelf at once. If it is still here a moment later the action failed
      // or was refused, so bring it back rather than leave an empty gap.
      resetTimer.current = setTimeout(() => { if (mounted.current) reset(); }, 700);
    });
  };

  const settle = (x: number) => {
    if (width > 0 && x >= width - 2) commit();
  };

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = event.nativeEvent.contentOffset.x;
    offset.setValue(x);
    if (!committed.current) setArmed(x > width / 2);
    // Browsers report no momentum end for scroll-snap, so a pause on the action page counts as settled.
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => settle(x), 140);
  };

  const onLayout = (event: LayoutChangeEvent) => {
    if (folding) return;
    const layout = event.nativeEvent.layout;
    if (Math.abs(layout.width - width) > 0.5) setWidth(layout.width);
    if (Math.abs(layout.height - height) > 0.5) setHeight(layout.height);
  };

  if (!enabled) return <>{children}</>;

  const reveal = offset.interpolate({ inputRange: [0, 24, 72], outputRange: [0, 0.4, 1], extrapolate: "clamp" });
  const iconScale = Animated.add(
    offset.interpolate({ inputRange: [0, 72], outputRange: [0.5, 0.9], extrapolate: "clamp" }),
    armed.interpolate({ inputRange: [0, 1], outputRange: [0, 0.25] }),
  );

  return <Animated.View onLayout={onLayout}
    style={folding && height > 0 ? {
      height: fold.interpolate({ inputRange: [0, 1], outputRange: [0, height] }),
      opacity: fold.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 0.6, 1] }),
      overflow: "hidden",
    } : undefined}>
    {width === 0 ? children : <ScrollView ref={scroller} horizontal pagingEnabled
      showsHorizontalScrollIndicator={false} bounces={false} overScrollMode="never" directionalLockEnabled
      decelerationRate="fast" scrollEventThrottle={16} scrollEnabled={!committed.current && !locked}
      onScroll={onScroll} onMomentumScrollEnd={event => settle(event.nativeEvent.contentOffset.x)}>
      <View style={{ width }}>{children}</View>
      <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={[st.action, { width: width - 8, backgroundColor: idle, opacity: reveal }]}>
        <Animated.View style={[StyleSheet.absoluteFill, st.radius, { backgroundColor: tint, opacity: armed }]} />
        <Animated.View style={[st.actionContent, { transform: [{ scale: iconScale }] }]}>
          <Animated.View style={{ position: "absolute", opacity: armed.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }}>
            <Icon name={icon} size={20} color={idleForeground} />
          </Animated.View>
          <Animated.View style={{ opacity: armed }}>
            <Icon name={icon} size={20} color={tintForeground} />
          </Animated.View>
        </Animated.View>
        <Animated.View style={{ opacity: armed }}>
          <Text numberOfLines={1} style={[st.actionLabel, { color: tintForeground }]}>{label}</Text>
        </Animated.View>
      </Animated.View>
    </ScrollView>}
  </Animated.View>;
}

const st = StyleSheet.create({
  radius: { borderRadius: 8 },
  action: {
    marginVertical: 1, marginLeft: 4, marginRight: 4, borderRadius: 8, overflow: "hidden",
    flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 18,
  },
  actionContent: { width: 24, height: 24, alignItems: "center", justifyContent: "center" },
  actionLabel: { fontSize: 15, fontWeight: "600" },
});
