import { Image, type ImageProps } from "expo-image";
import { requireNativeViewManager } from "expo-modules-core";
import type { ReactNode } from "react";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";

import { useTheme } from "../lib/theme";

type MusicInvertViewProps = {
  inverted?: boolean;
  // How bright the notes are when inverted, 0-1.
  inkLevel?: number;
  // Dim paper style: the page colour ("#RRGGBB"); the music isn't inverted but darkened
  // to sit on it. Empty for the black style.
  paper?: string;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};

const NativeMusicInvertView = requireNativeViewManager<MusicInvertViewProps>(
  "PianoPdfParser",
  "MusicInvertView",
);

export type MusicImageProps = Omit<ImageProps, "style"> & {
  inverted?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function MusicImage({
  inverted = false,
  style,
  ...imageProps
}: MusicImageProps) {
  const { darkBrightness, darkStyle, darkPage } = useTheme();
  return (
    <NativeMusicInvertView
      inverted={inverted}
      inkLevel={darkBrightness}
      paper={darkStyle === "paper" ? darkPage : ""}
      style={[inverted && { backgroundColor: darkPage }, style]}
    >
      <Image {...imageProps} style={StyleSheet.absoluteFill} />
    </NativeMusicInvertView>
  );
}
