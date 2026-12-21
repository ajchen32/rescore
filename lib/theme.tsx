import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { File, Paths } from "expo-file-system";
import { colorScheme } from "nativewind";

import { loadRememberedDarkMode, rememberDarkMode } from "./splitPreferences";

export type ThemeColors = {
  background: string;
  surfaceElevated: string;
  text: string;
  textMuted: string;
  border: string;
  control: string;
  controlActive: string;
  controlActiveText: string;
  needsReview: string;
  needsReviewBg: string;
  destructive: string;
  destructiveBg: string;
};

// Warm paper greys, with the icon's gold for primary actions and selection.
const LIGHT_COLORS: ThemeColors = {
  background: "#F2F1EE",
  surfaceElevated: "#FBFAF7",
  text: "#24211C",
  textMuted: "#6B655B",
  border: "#DDD8CF",
  control: "#E9E5DE",
  // The icon's gold, deepened enough for white text on it.
  controlActive: "#9A6F2E",
  controlActiveText: "#FFFFFF",
  needsReview: "#B8863B",
  needsReviewBg: "#F3E6CE",
  destructive: "#B0453B",
  destructiveBg: "#F5E1DE",
};

// Black like the Moose launcher, with warm near-black panels and cream text that
// match the icon; the accent is the icon's gold.
const DARK_COLORS: ThemeColors = {
  background: "#000000",
  surfaceElevated: "#12110F",
  text: "#E8E2D8",
  textMuted: "#9A9286",
  border: "#2A2723",
  control: "#1C1A17",
  // The icon's gold.
  controlActive: "#C9974A",
  controlActiveText: "#1A1408",
  needsReview: "#E0C46C",
  needsReviewBg: "#2A2616",
  destructive: "#E5806F",
  destructiveBg: "#2E1C18",
};

// Dark mode brightness: how bright the notes and text are, so it suits the room.
// Score titles are set in the system serif, like an engraved title page.
export const SCORE_TITLE_FONT = "serif";

export const DARK_BRIGHTNESS_STEPS = [0.9, 0.8, 0.7, 0.6, 0.5];
const DEFAULT_DARK_BRIGHTNESS = 0.8;
const BRIGHTNESS_FILE = "dark-brightness.json";

function scaled(hex: string, factor: number): string {
  const n = hex.replace("#", "");
  const part = (i: number) =>
    Math.round(Math.min(255, parseInt(n.slice(i, i + 2), 16) * factor))
      .toString(16)
      .padStart(2, "0");
  return `#${part(0)}${part(2)}${part(4)}`.toUpperCase();
}

function getColors(darkMode: boolean, brightness: number): ThemeColors {
  if (!darkMode) {
    return LIGHT_COLORS;
  }
  return {
    ...DARK_COLORS,
    // At 90% these are the colours above; lower settings dim them.
    text: scaled(DARK_COLORS.text, brightness / 0.9),
    textMuted: scaled(DARK_COLORS.textMuted, brightness / 0.9),
    // The accent dims with it, so buttons don't outshine the page.
    controlActive: scaled(DARK_COLORS.controlActive, brightness / 0.9),
  };
}

// How dark mode shows the music: light notes on black, or dark notes on dim paper.
export type DarkStyle = "black" | "paper";

type DarkSettings = { brightness: number; style: DarkStyle };

async function loadDarkSettings(): Promise<DarkSettings> {
  const fallback: DarkSettings = {
    brightness: DEFAULT_DARK_BRIGHTNESS,
    style: "black",
  };
  try {
    const file = new File(Paths.document, BRIGHTNESS_FILE);
    if (!file.exists) {
      return fallback;
    }
    const saved = JSON.parse(await file.text()) ?? {};
    return {
      brightness: DARK_BRIGHTNESS_STEPS.includes(saved.brightness)
        ? saved.brightness
        : DEFAULT_DARK_BRIGHTNESS,
      style: saved.style === "paper" ? "paper" : "black",
    };
  } catch {
    return fallback;
  }
}

function rememberDarkSettings(settings: DarkSettings): void {
  try {
    const file = new File(Paths.document, BRIGHTNESS_FILE);
    if (!file.exists) {
      file.create();
    }
    file.write(JSON.stringify(settings));
  } catch {
    // Not remembered; it still applies until the app closes.
  }
}

// Dim paper: a warm grey page, dimmer at lower brightness; the notes stay black.
function dimPaper(brightness: number): string {
  return scaled("#FFF6E6", brightness * 0.6);
}

export function colorWithAlpha(hex: string, alpha: number): string {
  const normalized = hex.replace("#", "");
  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

type ThemeContextValue = {
  // The saved light/dark choice has been read; until then darkMode may be a guess.
  ready: boolean;
  darkMode: boolean;
  toggleDarkMode: () => void;
  // Dark mode only: how bright notes and text are (0-1).
  darkBrightness: number;
  // Steps to the next brightness, dimmer first, wrapping back to the brightest.
  cycleDarkBrightness: () => void;
  setDarkBrightness: (brightness: number) => void;
  // Dark mode only: light notes on black, or dark notes on dim paper.
  darkStyle: DarkStyle;
  toggleDarkStyle: () => void;
  setDarkStyle: (style: DarkStyle) => void;
  // The page behind the music in dark mode: black, or the dim paper.
  darkPage: string;
  colors: ThemeColors;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Dark unless the reader has switched to light.
  const [darkMode, setDarkMode] = useState(true);
  const [preferenceLoaded, setPreferenceLoaded] = useState(false);
  const [darkBrightness, setDarkBrightness] = useState(DEFAULT_DARK_BRIGHTNESS);
  const [darkStyle, setDarkStyle] = useState<DarkStyle>("black");
  const [darkSettingsLoaded, setDarkSettingsLoaded] = useState(false);

  useEffect(() => {
    void loadDarkSettings().then((saved) => {
      setDarkBrightness(saved.brightness);
      setDarkStyle(saved.style);
      setDarkSettingsLoaded(true);
    });
  }, []);

  useEffect(() => {
    // Not before the saved settings are in, or the defaults would overwrite them.
    if (darkSettingsLoaded) {
      rememberDarkSettings({ brightness: darkBrightness, style: darkStyle });
    }
  }, [darkBrightness, darkStyle, darkSettingsLoaded]);

  useEffect(() => {
    void loadRememberedDarkMode().then((saved) => {
      if (typeof saved === "boolean") {
        setDarkMode(saved);
      }
      setPreferenceLoaded(true);
    });
  }, []);

  useEffect(() => {
    colorScheme.set(darkMode ? "dark" : "light");
  }, [darkMode]);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((current) => {
      const next = !current;
      void rememberDarkMode(next);
      return next;
    });
  }, []);

  const cycleDarkBrightness = useCallback(() => {
    setDarkBrightness((current) => {
      const index = DARK_BRIGHTNESS_STEPS.indexOf(current);
      const next =
        DARK_BRIGHTNESS_STEPS[(index + 1) % DARK_BRIGHTNESS_STEPS.length];
      return next;
    });
  }, []);

  const toggleDarkStyle = useCallback(() => {
    setDarkStyle((current) => (current === "black" ? "paper" : "black"));
  }, []);

  const value = useMemo(
    () => ({
      ready: preferenceLoaded,
      darkMode,
      toggleDarkMode,
      darkBrightness,
      cycleDarkBrightness,
      setDarkBrightness,
      darkStyle,
      toggleDarkStyle,
      setDarkStyle,
      darkPage: darkStyle === "paper" ? dimPaper(darkBrightness) : "#000000",
      colors: getColors(darkMode, darkBrightness),
    }),
    [
      preferenceLoaded,
      darkMode,
      toggleDarkMode,
      darkBrightness,
      cycleDarkBrightness,
      darkStyle,
      toggleDarkStyle,
    ],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return context;
}
