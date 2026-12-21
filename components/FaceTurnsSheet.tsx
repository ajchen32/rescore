import { useEffect, useState } from "react";
import {
  BackHandler,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ArrowLeftRight,
  ArrowUpLeft,
  Check,
  Eye,
  EyeOff,
  Minus,
  MoveHorizontal,
  Plus,
  Wind,
  X,
  type LucideIcon,
} from "lucide-react-native";

import { IconButton } from "./IconButton";
import type {
  ExpressionTuning,
  EyeTuning,
  FaceTurnAction,
} from "piano-pdf-parser-core";
import type { useFaceTurns } from "../hooks/useFaceTurns";
import {
  EXPRESSION_AMOUNTS,
  WINK_DEPTHS,
  WINK_HOLDS_MS,
  type FaceTurnSetting,
} from "../lib/faceTurns";
import { useTheme } from "../lib/theme";

const MODES: { mode: FaceTurnSetting; label: string; icon: LucideIcon }[] = [
  { mode: "off", label: "Off", icon: EyeOff },
  { mode: "wink", label: "Wink one eye", icon: Eye },
  { mode: "mouth", label: "Pull your mouth to one side", icon: MoveHorizontal },
  { mode: "puff", label: "Puff your cheeks (forward only)", icon: Wind },
  {
    mode: "gaze",
    label: "Look back up to the top left (experimental)",
    icon: ArrowUpLeft,
  },
];

// The eye meters run from shut to a little past the eye's usual openness.
const EYE_METER_TOP = 1.2;

// What the status line asks for in each mode with meters.
const TRY_IT: Partial<Record<FaceTurnSetting, string>> = {
  wink: "Wink to try it",
  mouth: "Pull your mouth to one side to try it",
  puff: "Puff your cheeks to try it",
};

// How long a tried-out wink stays shown.
const GESTURE_SHOWN_MS = 1200;

type FaceTurnsSheetProps = {
  faceTurns: ReturnType<typeof useFaceTurns>;
  onClose: () => void;
};

/**
 * Picks the hands-free mode and tunes the wink. While it's open, winks don't
 * turn the page; they show here instead, so settings can be tried out.
 */
export function FaceTurnsSheet({ faceTurns, onClose }: FaceTurnsSheetProps) {
  const { colors } = useTheme();
  const { settings, update, lastGesture, faceSeen, levels, setWatchingLevels } =
    faceTurns;

  // The eye meters only run while this sheet is open.
  useEffect(() => {
    setWatchingLevels(true);
    return () => setWatchingLevels(false);
  }, [setWatchingLevels]);
  const [shownGesture, setShownGesture] = useState<FaceTurnAction | null>(null);
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  // Registered last, so Back closes the sheet instead of the reader.
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        onClose();
        return true;
      },
    );
    return () => subscription.remove();
  }, [onClose]);

  useEffect(() => {
    if (!lastGesture || Date.now() - lastGesture.at > GESTURE_SHOWN_MS) {
      return undefined;
    }
    setShownGesture(lastGesture.action);
    const timer = setTimeout(() => setShownGesture(null), GESTURE_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [lastGesture]);

  const step = (values: number[], current: number, delta: number) => {
    const index = values.indexOf(current);
    return values[Math.min(Math.max(index + delta, 0), values.length - 1)];
  };

  const stepper = (
    label: string,
    shown: string,
    values: number[],
    current: number,
    change: (value: number) => void,
    lessLabel: string,
    moreLabel: string,
  ) => (
    <View className="flex-row items-center px-4 py-1">
      <Text className="flex-1 text-base" style={{ color: colors.text }}>
        {label}
      </Text>
      <IconButton
        icon={Minus}
        label={lessLabel}
        variant="sm"
        ghost
        iconColor={colors.text}
        disabled={current === values[0]}
        onPress={() => change(step(values, current, -1))}
      />
      <Text
        className="min-w-14 text-center text-base font-semibold"
        style={{ color: colors.text }}
      >
        {shown}
      </Text>
      <IconButton
        icon={Plus}
        label={moreLabel}
        variant="sm"
        ghost
        iconColor={colors.text}
        disabled={current === values[values.length - 1]}
        onPress={() => change(step(values, current, 1))}
      />
    </View>
  );

  // A live level with a mark where it starts to count. Eyes count once they drop
  // below the mark (falling); mouth and cheeks once they rise past it.
  const meter = (
    level: number | undefined,
    mark: number,
    top: number,
    falling: boolean,
  ) => {
    const counts =
      level !== undefined && (falling ? level < mark : level >= mark);
    const fill =
      level === undefined ? 0 : Math.min(Math.max(level, 0), top) / top;
    return (
      <View
        className="mx-4 mb-1 mt-1 h-2 overflow-hidden rounded-full"
        style={{ backgroundColor: colors.border }}
      >
        <View
          style={{
            width: `${fill * 100}%`,
            height: "100%",
            backgroundColor: counts ? colors.controlActive : colors.textMuted,
          }}
        />
        <View
          style={{
            position: "absolute",
            left: `${(mark / top) * 100}%`,
            top: 0,
            bottom: 0,
            width: 2,
            backgroundColor: colors.text,
          }}
        />
      </View>
    );
  };

  const heading = (text: string) => (
    <Text
      className="px-4 text-base font-semibold"
      style={{ color: colors.text }}
    >
      {text}
    </Text>
  );

  const swapRow = (label: string) => (
    <Pressable
      onPress={() => update({ swapEyes: !settings.swapEyes })}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: settings.swapEyes }}
      className="flex-row items-center gap-3 px-4 py-3"
    >
      <ArrowLeftRight size={20} color={colors.text} strokeWidth={2} />
      <Text className="flex-1 text-base" style={{ color: colors.text }}>
        {label}
      </Text>
      {settings.swapEyes && (
        <Check size={20} color={colors.text} strokeWidth={2} />
      )}
    </Pressable>
  );

  const holdStepper = (
    holdMs: number,
    change: (holdMs: number) => void,
    what: string,
  ) =>
    stepper(
      "How long to hold it",
      `${(holdMs / 1000).toFixed(2)} s`,
      WINK_HOLDS_MS,
      holdMs,
      change,
      `Shorter ${what}`,
      `Longer ${what}`,
    );

  const amountStepper = (
    label: string,
    tuning: ExpressionTuning,
    change: (part: Partial<ExpressionTuning>) => void,
    what: string,
  ) =>
    stepper(
      label,
      `${Math.round(tuning.amount * 100)}%`,
      EXPRESSION_AMOUNTS,
      tuning.amount,
      (amount) => change({ amount }),
      `Lighter ${what}`,
      `Stronger ${what}`,
    );

  const mouthSection = () => {
    const tuning = settings.mouth;
    const change = (part: Partial<ExpressionTuning>) =>
      update({ mouth: { ...tuning, ...part } });
    const sides = settings.swapEyes
      ? (["left", "right"] as const)
      : (["right", "left"] as const);
    return (
      <View className="pb-1 pt-2">
        {sides.map((side, i) => (
          <View key={side} className={i > 0 ? "pt-2" : undefined}>
            {heading(`Mouth ${side} · ${i === 0 ? "forward" : "back"}`)}
            {meter(levels?.[side], tuning.amount, 1, false)}
          </View>
        ))}
        {amountStepper("How far to move it", tuning, change, "mouth movement")}
        {holdStepper(
          tuning.holdMs,
          (holdMs) => change({ holdMs }),
          "mouth movement",
        )}
      </View>
    );
  };

  const puffSection = () => {
    const tuning = settings.puff;
    const change = (part: Partial<ExpressionTuning>) =>
      update({ puff: { ...tuning, ...part } });
    return (
      <View className="pb-1 pt-2">
        {heading("Cheek puff · forward")}
        {meter(levels?.puff, tuning.amount, 1, false)}
        {amountStepper("How hard to puff", tuning, change, "puff")}
        {holdStepper(tuning.holdMs, (holdMs) => change({ holdMs }), "puff")}
      </View>
    );
  };

  const eyeSection = (eye: "right" | "left") => {
    const tuning = settings[eye];
    const forward = (eye === "right") !== settings.swapEyes;
    const name = eye === "right" ? "Right eye" : "Left eye";
    const change = (part: Partial<EyeTuning>) =>
      update({ [eye]: { ...tuning, ...part } });
    return (
      <View key={eye} className="pb-1 pt-2">
        <Text
          className="px-4 text-base font-semibold"
          style={{ color: colors.text }}
        >
          {name} · {forward ? "forward" : "back"}
        </Text>
        {meter(levels?.[eye], 1 - tuning.depth, EYE_METER_TOP, true)}
        {stepper(
          "How far to close it",
          `${Math.round(tuning.depth * 100)}%`,
          WINK_DEPTHS,
          tuning.depth,
          (depth) => change({ depth }),
          `Lighter ${name.toLowerCase()} wink`,
          `Firmer ${name.toLowerCase()} wink`,
        )}
        {stepper(
          "How long to hold it",
          `${(tuning.holdMs / 1000).toFixed(2)} s`,
          WINK_HOLDS_MS,
          tuning.holdMs,
          (holdMs) => change({ holdMs }),
          `Shorter ${name.toLowerCase()} wink`,
          `Longer ${name.toLowerCase()} wink`,
        )}
      </View>
    );
  };

  const tryIt = TRY_IT[settings.mode];
  const status = !tryIt
    ? null
    : shownGesture === "next"
      ? "Forward →"
      : shownGesture === "previous"
        ? "← Back"
        : faceSeen === false
          ? "Can't see your face"
          : tryIt;

  return (
    <View
      className="absolute inset-0 z-50 justify-end"
      style={{ paddingTop: insets.top + 48, paddingBottom: insets.bottom }}
    >
      <Pressable
        className="absolute inset-0"
        style={{ backgroundColor: "rgba(0, 0, 0, 0.45)" }}
        onPress={onClose}
        accessibilityLabel="Close"
        accessibilityRole="button"
      />
      <View
        className="mx-2 mb-2 overflow-hidden rounded-2xl border py-1"
        style={{
          backgroundColor: colors.surfaceElevated,
          borderColor: colors.border,
          // Leaves a strip of dimmed reader above it to tap, even in landscape.
          maxHeight: windowHeight - insets.top - insets.bottom - 56,
        }}
      >
        <View className="flex-row items-center pl-4 pr-1">
          <Text
            className="flex-1 text-sm font-semibold"
            style={{ color: colors.textMuted }}
          >
            Hands-free page turns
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
        <ScrollView>
          {MODES.map(({ mode, label, icon: Icon }) => (
            <Pressable
              key={mode}
              onPress={() => update({ mode })}
              accessibilityRole="radio"
              accessibilityState={{ checked: settings.mode === mode }}
              className="flex-row items-center gap-3 px-4 py-3"
            >
              <Icon size={20} color={colors.text} strokeWidth={2} />
              <Text className="flex-1 text-base" style={{ color: colors.text }}>
                {label}
              </Text>
              {settings.mode === mode && (
                <Check size={20} color={colors.text} strokeWidth={2} />
              )}
            </Pressable>
          ))}
          {tryIt && (
            <View
              className="border-t pb-2 pt-2"
              style={{ borderColor: colors.border }}
            >
              {settings.mode === "wink" && (
                <>
                  {(settings.swapEyes
                    ? (["left", "right"] as const)
                    : (["right", "left"] as const)
                  ).map(eyeSection)}
                  {swapRow("Swap eyes")}
                </>
              )}
              {settings.mode === "mouth" && (
                <>
                  {mouthSection()}
                  {swapRow("Swap directions")}
                </>
              )}
              {settings.mode === "puff" && puffSection()}
              <Text
                className="px-4 pt-2 text-center text-base font-semibold"
                style={{ color: shownGesture ? colors.text : colors.textMuted }}
              >
                {status}
              </Text>
            </View>
          )}
        </ScrollView>
      </View>
    </View>
  );
}
