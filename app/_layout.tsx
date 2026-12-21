import "../global.css";

import { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";

import { ThemeProvider, useTheme } from "../lib/theme";

void SplashScreen.preventAutoHideAsync();

function RootStack() {
  const { ready, darkMode, colors } = useTheme();

  // The launch screen stays until the saved dark mode is known, so the first
  // frame is already in the right colours; never longer than a moment, though.
  useEffect(() => {
    if (ready) {
      void SplashScreen.hideAsync();
      return undefined;
    }
    const timer = setTimeout(() => void SplashScreen.hideAsync(), 1500);
    return () => clearTimeout(timer);
  }, [ready]);

  return (
    <>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerStyle: {
            backgroundColor: colors.background,
          },
          headerTintColor: colors.text,
          headerShadowVisible: false,
          contentStyle: {
            backgroundColor: colors.background,
          },
        }}
      >
        <Stack.Screen
          name="index"
          options={{
            headerShown: false,
          }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <RootStack />
    </ThemeProvider>
  );
}
