import { Platform, Text } from "react-native";
import { fonts } from "../ui/theme";
import { tajweedColor, tajweedText } from "./tajweed";
import type { Piece, Scheme } from "./tajweed";

/** The style a coloured word's own <Text> needs: on Android, the font that draws the colours. */
export const tajweedStyle = (scheme: Scheme) => (Platform.OS === "android" ? { fontFamily: fonts.tajweed[scheme] } : undefined);

/** What goes inside that <Text>. iOS shapes a word across its colours, so there it is a nested text for each. */
export const coloured = (pieces: Piece[], scheme: Scheme) =>
  Platform.OS === "android"
    ? tajweedText(pieces)
    : pieces.map(({ text, rule }, i) =>
        rule ? (
          <Text key={i} style={{ color: tajweedColor(scheme, rule) }}>
            {text}
          </Text>
        ) : (
          text
        ),
      );
