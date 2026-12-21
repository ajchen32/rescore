import { useEffect } from "react";
import { BackHandler, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Minus, Plus, X } from "lucide-react-native";

import { IconButton } from "./IconButton";
import { DARK_BRIGHTNESS_STEPS, useTheme, type DarkStyle } from "../lib/theme";

type Props = {
  onClose: () => void;
};

/**
 * Light or dark, and in dark mode how the music looks and how bright it is.
 * There's no dimmed backdrop, so the page shows each change as you make it.
 */
export function DisplaySheet({ onClose }: Props) {
  const insets = useSafeAreaInsets();
  const {
    colors,
    darkMode,
    toggleDarkMode,
    darkBrightness,
    setDarkBrightness,
    darkStyle,
    setDarkStyle,
  } = useTheme();

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  // Steps run brightest first.
  const step = DARK_BRIGHTNESS_STEPS.indexOf(darkBrightness);
  const canDim = step < DARK_BRIGHTNESS_STEPS.length - 1;
  const canBrighten = step > 0;

  const choice = <T,>(
    options: { value: T; label: string }[],
    current: T,
    onPick: (value: T) => void,
  ) => (
    <View
      className="flex-row rounded-xl p-1"
      style={{ backgroundColor: colors.control }}
    >
      {options.map(({ value, label }) => {
        const on = value === current;
        return (
          <Pressable
            key={label}
            onPress={() => onPick(value)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            className="flex-1 items-center rounded-lg py-2"
            style={{ backgroundColor: on ? colors.controlActive : undefined }}
          >
            <Text
              className="text-sm font-semibold"
              style={{ color: on ? colors.controlActiveText : colors.text }}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <View
      className="absolute inset-0 z-50 justify-end"
      style={{ paddingBottom: insets.bottom }}
    >
      <Pressable
        className="absolute inset-0"
        onPress={onClose}
        accessibilityLabel="Close"
        accessibilityRole="button"
      />
      <View
        className="mx-2 mb-2 gap-3 rounded-2xl border px-4 pb-4 pt-1"
        style={{
          backgroundColor: colors.surfaceElevated,
          borderColor: colors.border,
        }}
      >
        <View className="-mr-3 flex-row items-center">
          <Text
            className="flex-1 text-sm font-semibold"
            style={{ color: colors.textMuted }}
          >
            Display
          </Text>
          <IconButton
            icon={X}
            label="Close"
            variant="sm"
            ghost
            iconColor={colors.text}
            onPress={onClose}
          />
        </View>

        {choice(
          [
            { value: false, label: "Light" },
            { value: true, label: "Dark" },
          ],
          darkMode,
          (dark) => dark !== darkMode && toggleDarkMode(),
        )}

        {darkMode && (
          <>
            {choice<DarkStyle>(
              [
                { value: "black", label: "Light notes on black" },
                { value: "paper", label: "Dim paper" },
              ],
              darkStyle,
              setDarkStyle,
            )}
            <View className="flex-row items-center gap-3">
              <Text className="flex-1 text-base" style={{ color: colors.text }}>
                {darkStyle === "paper" ? "Page brightness" : "Note brightness"}
              </Text>
              <IconButton
                icon={Minus}
                label="Dimmer"
                variant="sm"
                iconColor={colors.text}
                disabled={!canDim}
                onPress={() =>
                  setDarkBrightness(DARK_BRIGHTNESS_STEPS[step + 1])
                }
              />
              <Text
                className="w-12 text-center text-base font-semibold"
                style={{ color: colors.text }}
              >
                {Math.round(darkBrightness * 100)}%
              </Text>
              <IconButton
                icon={Plus}
                label="Brighter"
                variant="sm"
                iconColor={colors.text}
                disabled={!canBrighten}
                onPress={() =>
                  setDarkBrightness(DARK_BRIGHTNESS_STEPS[step - 1])
                }
              />
            </View>
          </>
        )}
      </View>
    </View>
  );
}
