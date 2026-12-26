/** The Mushaf face with coloured letters, built by tools/build-tajweed-font.py: one per theme, loaded when first needed. */
export const TAJWEED_FONTS: Record<"light" | "dark", number> | null = {
  light: require("../../assets/fonts/TilawaTajweed-Light.ttf"),
  dark: require("../../assets/fonts/TilawaTajweed-Dark.ttf"),
};
