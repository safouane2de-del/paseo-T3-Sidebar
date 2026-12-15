import * as React from "react";
import { Animated, Easing, Platform, View, type StyleProp, type ViewStyle } from "react-native";

/** How long a section takes to open or close. */
const collapseDuration = 200;

/**
 * Folds its children open and closed by animating its height between zero and the children's own height,
 * fading them with it. Closed children unmount once the fold finishes. Between folds the height is left to
 * layout, so content that grows or shrinks while open is not clipped.
 */
export function Collapse({ open, style, children }: {
  open: boolean; style?: StyleProp<ViewStyle>; children: React.ReactNode;
}) {
  const [rendered, setRendered] = React.useState(open);
  const [animating, setAnimating] = React.useState(false);
  const [height, setHeight] = React.useState<number | null>(null);
  const progress = React.useRef(new Animated.Value(open ? 1 : 0)).current;
  const mounted = React.useRef(false);
  React.useEffect(() => {
    if (!mounted.current) { mounted.current = true; return; }
    if (open) setRendered(true);
    setAnimating(true);
    const animation = Animated.timing(progress, {
      toValue: open ? 1 : 0, duration: collapseDuration, easing: Easing.out(Easing.cubic), useNativeDriver: false,
    });
    animation.start(({ finished }) => {
      if (!finished) return;
      setAnimating(false);
      if (!open) setRendered(false);
    });
    return () => animation.stop();
  }, [open, progress]);
  if (!rendered) return null;
  return <Animated.View style={[style, { opacity: progress }, animating && {
    overflow: "hidden",
    // Until the children are measured, hold the fold shut rather than flash them at full height.
    height: height == null ? 0 : progress.interpolate({ inputRange: [0, 1], outputRange: [0, height] }),
  }]}>
    <View onLayout={event => setHeight(event.nativeEvent.layout.height)}>{children}</View>
  </Animated.View>;
}

/**
 * Shows and hides the rows of a virtualized list together. Folding each row's height would lay the whole list
 * out again for every mounted row on every frame, so the rows share one fade and lift instead, which skips
 * layout and runs off the JS thread on iOS and Android. Put `style` on an `Animated.View` around each row and
 * list the rows while `listed` is true; it stays true until they have faded out.
 */
export function useListFade(open: boolean) {
  const [lingering, setLingering] = React.useState(open);
  const progress = React.useRef(new Animated.Value(open ? 1 : 0)).current;
  const mounted = React.useRef(false);
  React.useEffect(() => {
    if (!mounted.current) { mounted.current = true; return; }
    if (open) setLingering(true);
    const animation = Animated.timing(progress, {
      toValue: open ? 1 : 0, duration: open ? collapseDuration : 140, easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
    });
    animation.start(({ finished }) => { if (finished && !open) setLingering(false); });
    return () => animation.stop();
  }, [open, progress]);
  const style = React.useMemo(() => ({
    opacity: progress,
    transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }],
  }), [progress]);
  return { listed: open || lingering, style };
}
