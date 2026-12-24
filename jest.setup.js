// Reanimated has no native runtime under jest, and its own mock doesn't load on this version: a stand-in for the
// parts the app uses. Layout animations are no-ops; shared values hold plain values.
jest.mock("react-native-reanimated", () => {
  const { FlatList, Text, View } = require("react-native");
  const animation = { duration: () => animation, delay: () => animation };
  const curve = (t) => t;
  return {
    __esModule: true,
    default: { View, Text, FlatList, createAnimatedComponent: (c) => c },
    ZoomIn: animation,
    LayoutAnimationConfig: ({ children }) => children,
    Easing: { bezier: () => curve, in: () => curve, out: () => curve, inOut: () => curve, sin: curve, cubic: curve },
    withSpring: (value) => value,
    withDelay: (_ms, value) => value,
    withRepeat: (value) => value,
    cancelAnimation: () => {},
    interpolate: (v, [a, b], [x, y]) => x + ((v - a) / (b - a)) * (y - x),
    interpolateColor: (v, _in, out) => out[v >= 1 ? 1 : 0],
    useAnimatedScrollHandler: () => () => {},
    useAnimatedReaction: () => {},
    FadeIn: animation,
    FadeOut: animation,
    SlideInDown: animation,
    useSharedValue: (value) => {
      const shared = { value, get: () => shared.value, set: (v) => void (shared.value = v) };
      return shared;
    },
    useAnimatedStyle: (fn) => fn(),
    // An animation ends at once, and says so: a closing sheet unmounts as it would after its exit.
    withTiming: (value, _config, done) => (done?.(true), value),
  };
});

// Insets of a phone with no notch, without a SafeAreaProvider.
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);

// Worklets have no native runtime under jest either: what the UI thread would hand back runs at once.
jest.mock("react-native-worklets", () => ({ scheduleOnRN: (fn, ...args) => fn(...args) }));

// Gestures need the native module: under jest a detector is just its child and every gesture is inert.
jest.mock("react-native-gesture-handler", () => {
  const { View } = require("react-native");
  const gesture = () => ({});
  return {
    GestureDetector: ({ children }) => children,
    GestureHandlerRootView: View,
    usePanGesture: gesture,
    usePinchGesture: gesture,
    useTapGesture: gesture,
    useSimultaneousGestures: gesture,
    useExclusiveGestures: gesture,
  };
});

// React Native's own mock never reports that a modal has gone, as iOS does: a sheet waits for that before the next opens.
jest.mock("react-native/Libraries/Modal/Modal", () => {
  const { useEffect, useRef } = require("react");
  const Modal = ({ visible = true, onDismiss, children }) => {
    const wasVisible = useRef(false);
    useEffect(() => {
      if (wasVisible.current && !visible) onDismiss?.();
      wasVisible.current = visible;
    }, [visible, onDismiss]);
    return visible ? children : null;
  };
  return { __esModule: true, default: Modal };
});
