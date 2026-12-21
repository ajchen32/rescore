import { File, Paths } from "expo-file-system";
import type {
  ExpressionTuning,
  EyeTuning,
  FaceTurnMode,
} from "piano-pdf-parser-core";

export type FaceTurnSetting = FaceTurnMode | "off";

export type FaceTurnSettings = {
  mode: FaceTurnSetting;
  // Each eye's wink: how far it must close (0-1) and how long it must stay closed.
  right: EyeTuning;
  left: EyeTuning;
  // Mouth to the side and cheek puff.
  mouth: ExpressionTuning;
  puff: ExpressionTuning;
  // Left (eye or mouth side) forward and right back, instead of the other way round.
  swapEyes: boolean;
};

export const WINK_DEPTHS = [0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.6];
export const WINK_HOLDS_MS = [
  0, 50, 80, 110, 140, 170, 200, 250, 300, 400, 500,
];

const DEFAULT_EYE: EyeTuning = { depth: 0.4, holdMs: 170 };

export const EXPRESSION_AMOUNTS = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
const DEFAULT_MOUTH: ExpressionTuning = { amount: 0.4, holdMs: 200 };
const DEFAULT_PUFF: ExpressionTuning = { amount: 0.4, holdMs: 250 };

export const DEFAULT_FACE_TURNS: FaceTurnSettings = {
  mode: "off",
  right: DEFAULT_EYE,
  left: DEFAULT_EYE,
  mouth: DEFAULT_MOUTH,
  puff: DEFAULT_PUFF,
  swapEyes: false,
};

const FILENAME = "face-turns.json";
const MODES: FaceTurnSetting[] = ["off", "wink", "gaze", "mouth", "puff"];

function settingFile(): File {
  return new File(Paths.document, FILENAME);
}

function eyeTuning(saved: Partial<EyeTuning> | undefined): EyeTuning {
  return {
    depth: WINK_DEPTHS.includes(saved?.depth as number)
      ? (saved?.depth as number)
      : DEFAULT_EYE.depth,
    holdMs: WINK_HOLDS_MS.includes(saved?.holdMs as number)
      ? (saved?.holdMs as number)
      : DEFAULT_EYE.holdMs,
  };
}

function expressionTuning(
  saved: Partial<ExpressionTuning> | undefined,
  fallback: ExpressionTuning,
): ExpressionTuning {
  const amount = saved?.amount as number;
  const holdMs = saved?.holdMs as number;
  return {
    amount: EXPRESSION_AMOUNTS.includes(amount) ? amount : fallback.amount,
    holdMs: WINK_HOLDS_MS.includes(holdMs) ? holdMs : fallback.holdMs,
  };
}

export async function loadFaceTurnSettings(): Promise<FaceTurnSettings> {
  try {
    const file = settingFile();
    if (!file.exists) {
      return DEFAULT_FACE_TURNS;
    }
    const saved = JSON.parse(await file.text()) ?? {};
    // Settings saved before each eye had its own used winkDepth/winkHoldMs for both.
    const shared = { depth: saved.winkDepth, holdMs: saved.winkHoldMs };
    return {
      mode: MODES.includes(saved.mode) ? saved.mode : "off",
      right: eyeTuning(saved.right ?? shared),
      left: eyeTuning(saved.left ?? shared),
      mouth: expressionTuning(saved.mouth, DEFAULT_MOUTH),
      puff: expressionTuning(saved.puff, DEFAULT_PUFF),
      swapEyes: saved.swapEyes === true,
    };
  } catch {
    return DEFAULT_FACE_TURNS;
  }
}

export function rememberFaceTurnSettings(settings: FaceTurnSettings): void {
  try {
    const file = settingFile();
    if (!file.exists) {
      file.create();
    }
    file.write(JSON.stringify(settings));
  } catch {
    // Not remembered; it still applies for this session.
  }
}
