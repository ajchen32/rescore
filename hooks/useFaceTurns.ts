import { useCallback, useEffect, useRef, useState } from "react";

import {
  addFaceLevelsListener,
  addFaceStatusListener,
  addFaceTurnListener,
  faceTurnsAvailable,
  startFaceTurns,
  stopFaceTurns,
  tuneFaceExpressions,
  tuneFaceTurns,
  watchFaceLevels,
  type FaceLevels,
  type FaceTurnAction,
} from "piano-pdf-parser-core";
import {
  DEFAULT_FACE_TURNS,
  loadFaceTurnSettings,
  rememberFaceTurnSettings,
  type FaceTurnSettings,
} from "../lib/faceTurns";

type FaceTurnOptions = {
  // Turns are ignored while this is false (editing, or a dialog is open).
  enabled: boolean;
  onNext: () => void;
  onPrevious: () => void;
};

/**
 * Hands-free page turns from the front camera while the reader is open. The
 * camera runs only while a mode is chosen and the reader is showing.
 */
export function useFaceTurns({ enabled, onNext, onPrevious }: FaceTurnOptions) {
  const available = faceTurnsAvailable();
  const [settings, setSettings] =
    useState<FaceTurnSettings>(DEFAULT_FACE_TURNS);
  // Whether the camera can see a face; null until it has looked.
  const [faceSeen, setFaceSeen] = useState<boolean | null>(null);
  // The latest gesture, even one that didn't turn the page (for trying settings out).
  const [lastGesture, setLastGesture] = useState<{
    action: FaceTurnAction;
    at: number;
  } | null>(null);
  // Each eye's openness, reported only while watchLevels is on (the settings sheet is open).
  const [levels, setLevels] = useState<FaceLevels | null>(null);
  const [watchingLevels, setWatchingLevels] = useState(false);
  const { mode, right, left, mouth, puff, swapEyes } = settings;
  const swapRef = useRef(swapEyes);
  swapRef.current = swapEyes;

  const handlers = useRef({ enabled, onNext, onPrevious });
  handlers.current = { enabled, onNext, onPrevious };

  useEffect(() => {
    if (available) {
      void loadFaceTurnSettings().then(setSettings);
    }
  }, [available]);

  useEffect(() => {
    if (available) {
      void tuneFaceTurns(right, left);
    }
  }, [available, right, left]);

  useEffect(() => {
    if (available) {
      void tuneFaceExpressions(mouth, puff);
    }
  }, [available, mouth, puff]);

  useEffect(() => {
    if (!available || mode === "off" || mode === "gaze" || !watchingLevels) {
      setLevels(null);
      return undefined;
    }
    const subscription = addFaceLevelsListener(setLevels);
    void watchFaceLevels(true);
    return () => {
      subscription.remove();
      void watchFaceLevels(false);
    };
  }, [available, mode, watchingLevels]);

  const update = useCallback((change: Partial<FaceTurnSettings>) => {
    setSettings((current) => {
      const next = { ...current, ...change };
      rememberFaceTurnSettings(next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!available || mode === "off") {
      setFaceSeen(null);
      return undefined;
    }
    const turns = addFaceTurnListener((eyeAction) => {
      // A wink's direction comes from which eye closed; swapping flips it.
      const swap = (mode === "wink" || mode === "mouth") && swapRef.current;
      const action: FaceTurnAction = swap
        ? eyeAction === "next"
          ? "previous"
          : "next"
        : eyeAction;
      setLastGesture({ action, at: Date.now() });
      const {
        enabled: on,
        onNext: next,
        onPrevious: previous,
      } = handlers.current;
      if (on) {
        (action === "next" ? next : previous)();
      }
    });
    const status = addFaceStatusListener(setFaceSeen);
    let cancelled = false;
    void startFaceTurns(mode).then((started) => {
      if (!cancelled && !started) {
        update({ mode: "off" });
      }
    });
    return () => {
      cancelled = true;
      turns.remove();
      status.remove();
      void stopFaceTurns();
    };
  }, [available, mode, update]);

  return {
    available,
    settings,
    update,
    faceSeen,
    lastGesture,
    levels,
    setWatchingLevels,
  };
}
