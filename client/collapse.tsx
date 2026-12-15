import * as React from "react";
import { Animated, Easing, View, type StyleProp, type ViewStyle } from "react-native";

/** How long a section takes to open or close. */
export const collapseDuration = 200;

/**
 * Folds its children open and closed by animating its height between zero and the children's own height,
 * fading them with it. Closed children unmount once the fold finishes. Between folds the height is left to
 * layout, so content that grows or shrinks while open is not clipped.
 *
 * `appear` folds the children open on mount instead of showing them at once.
 */
export function Collapse({ open, appear = false, style, children }: {
  open: boolean; appear?: boolean; style?: StyleProp<ViewStyle>; children: React.ReactNode;
}) {
  const [rendered, setRendered] = React.useState(open);
  const [animating, setAnimating] = React.useState(open && appear);
  const [height, setHeight] = React.useState<number | null>(null);
  const progress = React.useRef(new Animated.Value(open && !appear ? 1 : 0)).current;
  const mounted = React.useRef(false);
  React.useEffect(() => {
    const first = !mounted.current;
    mounted.current = true;
    if (first && !(open && appear)) return;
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
  }, [open, appear, progress]);
  if (!rendered) return null;
  return <Animated.View style={[style, { opacity: progress }, animating && {
    overflow: "hidden",
    // Until the children are measured, hold the fold shut rather than flash them at full height.
    height: height == null ? 0 : progress.interpolate({ inputRange: [0, 1], outputRange: [0, height] }),
  }]}>
    <View onLayout={event => setHeight(event.nativeEvent.layout.height)}>{children}</View>
  </Animated.View>;
}

/** True while `open` is, and for one fold after it turns false, so closing content can animate out. */
export function useLingering(open: boolean) {
  const [lingering, setLingering] = React.useState(open);
  React.useEffect(() => {
    if (open) { setLingering(true); return; }
    const timer = setTimeout(() => setLingering(false), collapseDuration + 50);
    return () => clearTimeout(timer);
  }, [open]);
  return open || lingering;
}
