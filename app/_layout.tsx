import { reloadAppAsync } from "expo";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { tidy } from "../src/qari/files";
import { startReports } from "../src/reports";
import { langOf, syncDirection } from "../src/ui/i18n";
import { motion } from "../src/ui/motion";
import { getSettings, useSettings } from "../src/ui/settings";
import { fonts, useColors } from "../src/ui/theme";
import { Welcome } from "../src/welcome/Welcome";

// The first launch, or a device language that changed while the app was closed, can leave the native direction
// out of step with the UI language: fix it before anything renders.
const flipping = syncDirection(langOf(getSettings().lang));
if (flipping) void reloadAppAsync("Layout direction changed");

export default function RootLayout() {
  const { c, scheme } = useColors();
  const { onboarded } = useSettings();
  useEffect(startReports, []);
  // Qari recordings are kept for a week at most.
  useEffect(() => tidy(), []);
  // The title face comes with the bundle; the first frame waits the few milliseconds it takes to register.
  const [fontsReady] = useFonts({ [fonts.display]: require("../assets/fonts/BricolageGrotesque-SemiBold.ttf") });
  if (flipping || !fontsReady) return <View style={{ flex: 1, backgroundColor: c.paper }} />;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.paper }}>
      <SafeAreaProvider>
        <StatusBar style={scheme === "dark" ? "light" : "dark"} />
        {/* The welcome covers the reader: until it has been seen, only the welcome is there for a screen reader. */}
        <View style={{ flex: 1 }} accessibilityElementsHidden={!onboarded} importantForAccessibility={onboarded ? "auto" : "no-hide-descendants"}>
          <Stack screenOptions={{ headerShown: false, animation: motion.reduced ? "fade" : "ios_from_right", contentStyle: { backgroundColor: c.paper } }}>
            <Stack.Screen name="index" />
            <Stack.Screen name="surahs" />
            <Stack.Screen name="progress" />
            <Stack.Screen name="settings" />
            <Stack.Screen name="pronunciation" />
            <Stack.Screen name="feedback" />
            <Stack.Screen name="about" />
          </Stack>
        </View>
        {onboarded ? null : <Welcome />}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
