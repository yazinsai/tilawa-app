import { SDK_VERSION } from "@tilawa/core";
import Constants from "expo-constants";
import { Linking, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { MODEL_LABEL } from "../src/recite/engine";
import { useI18n } from "../src/ui/i18n";
import { Icon } from "../src/ui/icons";
import { Card, Divider, Screen, Section } from "../src/ui/Screen";
import { SkyAt } from "../src/ui/Sky";
import { fonts, radius, type as typeScale, useColors } from "../src/ui/theme";

const PANEL = 176;

export default function About() {
  const { c } = useColors();
  const { t, rtl } = useI18n();
  const ts = typeScale(rtl);
  const { width } = useWindowDimensions();
  const credits = [t.creditLayout, t.creditFont, t.creditMeta, t.creditQari, t.creditEngine, t.creditPlex];
  const links = [
    [t.privacyPolicy, "https://tilawa.dev/privacy"],
    [t.support, "https://tilawa.dev/support"],
    ["tilawa.dev", "https://tilawa.dev"],
  ];
  return (
    <Screen title={t.about}>
      <View style={styles.hero}>
        <View style={styles.panel}>
          <SkyAt at={1} width={width - 40} height={PANEL} />
          <Text style={styles.mark} accessibilityLabel={t.appName}>
            تلاوة
          </Text>
        </View>
        <Text style={[ts.body, { color: c.ink }]}>{t.aboutBody}</Text>
      </View>
      <Section title={t.credits}>
        <Card style={styles.credits}>
          {credits.map((line) => (
            <Text key={line} style={[ts.small, { color: c.ink }]}>
              {line}
            </Text>
          ))}
        </Card>
      </Section>
      <Section>
        <Card>
          {links.map(([label, url], i) => (
            <View key={url}>
              {i ? <Divider /> : null}
              <Pressable onPress={() => Linking.openURL(url)} accessibilityRole="link" style={({ pressed }) => [styles.link, { opacity: pressed ? 0.6 : 1 }]}>
                <Text style={[ts.body, styles.grow, { color: c.accent }]}>{label}</Text>
                <View style={{ transform: [{ scaleX: rtl ? -1 : 1 }] }}>
                  <Icon name="chevron" color={c.muted} size={18} />
                </View>
              </Pressable>
            </View>
          ))}
        </Card>
        <Text style={[ts.small, styles.foot, { color: c.muted }]}>
          {t.version(Constants.expoConfig?.version ?? "?", SDK_VERSION)} · {MODEL_LABEL} · MIT License
        </Text>
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { gap: 16 },
  panel: { height: PANEL, borderRadius: radius.panel, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  mark: { fontFamily: fonts.quran, fontSize: 64, lineHeight: 122, color: "#111830" },
  credits: { padding: 16, gap: 10 },
  link: { flexDirection: "row", alignItems: "center", minHeight: 52, paddingHorizontal: 16 },
  grow: { flex: 1 },
  foot: { paddingHorizontal: 4 },
});
