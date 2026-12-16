import { AppRegistry, DeviceEventEmitter } from "react-native";
import { finishBackgroundAdd, type SharedFile } from "piano-pdf-parser-core";

import { addScoresToLibrary } from "./addScores";

/** Sent when scores were added in the background, so an open library shows them. */
export const LIBRARY_CHANGED = "rescore.libraryChanged";

type BackgroundAdd = { token: string; files: SharedFile[] };

// Run by AddScoresService (Android) when Moose adds scores without opening Rescore.
AppRegistry.registerHeadlessTask("RescoreAddScores", () => async ({ token, files }: BackgroundAdd) => {
  let added: string[] = [];
  let failed = files.map((file) => file.title ?? file.name);
  try {
    ({ added, failed } = await addScoresToLibrary(files));
    if (added.length > 0) {
      DeviceEventEmitter.emit(LIBRARY_CHANGED);
    }
  } finally {
    await finishBackgroundAdd(token, added, failed).catch(() => undefined);
  }
});
