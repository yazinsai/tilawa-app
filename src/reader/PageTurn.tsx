/**
 * The page turn. The paged list still does the scrolling (virtualisation, paging, following the reciter); this only
 * changes how a turn looks. While the list is between pages, the turning leaf rides the list toward the spine on the
 * right while the page beneath holds still in place behind it — clipped to the exact uncovered region by its own
 * axis-aligned cell bounds, so hidden words behind the leaf are never drawn.
 *
 * Everything is axis-aligned and free of offscreen layers or shader allocations: no rotated clip windows, no CSS
 * gradient clipPaths on moving views, and every effect stays strictly within the page bounds (never over the top bar
 * or into the bottom bar).
 */
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { useSetting } from "../ui/settings";
import { palettes } from "../ui/theme";
import type { Palette } from "../ui/theme";

/** Width of the cast shadow falling onto the page beneath, pt. */
const SHADOW_WIDTH = 72;
/** Width of the curved paper-edge shading along the turning leaf's leading edge, pt. */
const EDGE_WIDTH = 28;

/**
 * Overlapping shadow bands anchored to the turning leaf's leading edge, producing a smooth exponential falloff onto the
 * page beneath using plain solid-colour rects (no per-frame clipPath or LinearGradient shader work on Android).
 */
const SHADOW_LIGHT: readonly [width: number, alpha: number][] = [
  [72, 0.02],
  [52, 0.03],
  [36, 0.04],
  [24, 0.05],
  [15, 0.07],
  [8, 0.09],
  [3, 0.12],
];

const SHADOW_DARK: readonly [width: number, alpha: number][] = [
  [72, 0.08],
  [52, 0.10],
  [36, 0.13],
  [24, 0.16],
  [15, 0.20],
  [8, 0.26],
  [3, 0.32],
];

/** Overlapping curved-paper lip bands anchored to the leading edge of the turning leaf. */
const EDGE_LIGHT: readonly [width: number, alpha: number][] = [
  [28, 0.1],
  [19, 0.12],
  [12, 0.14],
  [6, 0.16],
  [2, 0.18],
];

const EDGE_DARK: readonly [width: number, alpha: number][] = [
  [28, 0.1],
  [19, 0.12],
  [12, 0.14],
  [6, 0.18],
  [2, 0.22],
];

/**
 * Position and shading intensity `d` (0..1) of the way through a turn of a `w`-wide page.
 * - `x`: physical screen X of the turning leaf's leading edge (0 at start, w when cleared).
 * - `edge`: opacity of the lifted paper edge and cast shadow (fades in smoothly at start, fades out at the spine).
 */
export function turnSheet(d: number, w: number) {
  "worklet";
  const clamped = Math.max(0, Math.min(1, d));
  const x = clamped * w;
  const edge = Math.max(0, Math.min(1, clamped / 0.06, (1 - clamped) / 0.14));
  return { x, edge };
}

/** Which turn page `index` (0-based) is part of at list position `p`, if any: +d it's the leaf, -d it's beneath. */
export function role(p: number, index: number, count: number) {
  "worklet";
  const rel = p - index;
  const leaf = Math.floor(p);
  if (rel <= -1 || rel >= 1 || rel === 0 || leaf < 0 || leaf >= count - 1) return 0;
  return rel;
}

/** Shadow colour, as an rgb triple: a warm brown on paper, black at night. */
const shade = (dark: boolean) => (dark ? "0,0,0" : "52,40,18");

function AnimatedLeaf({
  index,
  p,
  count,
  width,
  height,
  children,
}: {
  index: number;
  p: SharedValue<number>;
  count: number;
  width: number;
  height: number;
  children: React.ReactNode;
}) {
  const style = useAnimatedStyle(() => {
    const rel = role(p.get(), index, count);
    // The turning leaf (rel > 0) rides the FlatList's native scroll toward the spine; the page beneath (rel < 0)
    // translates right by -rel * width inside its own static cell bounds, pinning it at x = 0 while hardware-scissor
    // clipping everything behind the turning leaf so only 1 screen of text is ever drawn.
    return { transform: [{ translateX: rel < 0 ? -rel * width : 0 }] };
  });
  // Android takes about twice as long to draw a page of coloured letters, on every frame of the turn: with tajweed
  // colours on, the page is drawn once into a texture and the turn moves that. Zooming happens inside it, so text stays sharp.
  const coloured = useSetting("tajweed");
  return (
    <View style={{ width, height, overflow: "hidden" }}>
      <Animated.View renderToHardwareTextureAndroid={coloured} style={[{ width, height }, style]}>
        {children}
      </Animated.View>
    </View>
  );
}

/**
 * One page of the list. Under Reduce Motion it renders plainly; otherwise the page beneath holds still behind the
 * turning leaf with zero overlapping draw cost.
 */
export function Leaf({
  index,
  p,
  count,
  width,
  height,
  still,
  children,
}: {
  index: number;
  p: SharedValue<number>;
  count: number;
  width: number;
  height: number;
  still: boolean;
  children: React.ReactNode;
}) {
  if (still) return <View style={{ width, height }}>{children}</View>;
  return (
    <AnimatedLeaf index={index} p={p} count={count} width={width} height={height}>
      {children}
    </AnimatedLeaf>
  );
}

/**
 * The paper edge and cast shadow of a turn: drawn over the list, clipped strictly to the page bounds (`top`..`bottom`)
 * so nothing paints into the status bar or bottom bar.
 */
export function Curl({
  p,
  count,
  width,
  top,
  bottom,
  c,
}: {
  p: SharedValue<number>;
  count: number;
  width: number;
  top: number;
  bottom: number;
  c: Palette;
}) {
  const dark = c === palettes.dark;
  const shadowRgb = shade(dark);
  const edgeRgb = dark ? "34,36,46" : "223,212,190";
  const shadows = dark ? SHADOW_DARK : SHADOW_LIGHT;
  const edges = dark ? EDGE_DARK : EDGE_LIGHT;
  const seam = useAnimatedStyle(() => {
    const at = p.get();
    const leaf = Math.floor(at);
    const d = at - leaf;
    if (leaf < 0 || leaf >= count - 1 || d < 0.001 || d > 0.999) {
      return { opacity: 0, transform: [{ translateX: -width }] };
    }
    const t = turnSheet(d, width);
    return { opacity: t.edge, transform: [{ translateX: t.x }] };
  });
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.stage, { top, bottom }]}
    >
      <Animated.View style={[styles.band, { left: -SHADOW_WIDTH, width: SHADOW_WIDTH + EDGE_WIDTH }, seam]}>
        {shadows.map(([w, a]) => (
          <View key={`s${w}`} style={[styles.band, { right: EDGE_WIDTH, width: w, backgroundColor: `rgba(${shadowRgb},${a})` }]} />
        ))}
        {edges.map(([w, a]) => (
          <View key={`e${w}`} style={[styles.band, { left: SHADOW_WIDTH, width: w, backgroundColor: `rgba(${edgeRgb},${a})` }]} />
        ))}
        <View
          style={[
            styles.band,
            {
              left: SHADOW_WIDTH,
              width: 1,
              backgroundColor: dark ? "rgba(237,230,214,0.12)" : "rgba(255,253,248,0.8)",
            },
          ]}
        />
      </Animated.View>
    </View>
  );
}

/** The binding: a faint shade along the spine edge of every page. It doesn't move. */
export function Spine({ c, top = 0, bottom = 0 }: { c: Palette; top?: number; bottom?: number }) {
  const dark = c === palettes.dark;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.stage, { top, bottom }]}
    >
      <View
        style={[styles.spine, { backgroundImage: `linear-gradient(to right, rgba(${shade(dark)},0) 0%, rgba(${shade(dark)},${dark ? 0.55 : 0.07}) 100%)` }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // Geometry is physical: under native RTL, left and right would swap.
  stage: { position: "absolute", left: 0, right: 0, direction: "ltr", overflow: "hidden" },
  band: { position: "absolute", top: 0, bottom: 0 },
  spine: { position: "absolute", top: 0, bottom: 0, right: 0, width: 18 },
});
