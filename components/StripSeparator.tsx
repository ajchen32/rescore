import { View } from "react-native";

import { STRIP_SEPARATOR_HEIGHT } from "../lib/corrections";
import { colorWithAlpha, useTheme } from "../lib/theme";

// A quiet hairline between systems, so the page reads as one piece of paper.
export function StripSeparator() {
  const { colors, darkMode, darkStyle } = useTheme();
  const line =
    darkMode && darkStyle === "paper"
      ? "rgba(0, 0, 0, 0.28)"
      : colorWithAlpha(colors.textMuted, darkMode ? 0.45 : 0.35);

  return (
    <View
      className="w-full justify-center px-6"
      style={{ height: STRIP_SEPARATOR_HEIGHT }}
    >
      <View
        className="w-full rounded-full"
        style={{ height: 1.5, backgroundColor: line }}
      />
    </View>
  );
}
