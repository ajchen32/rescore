import { NativeModule, requireNativeModule } from "expo";

export type Strip = {
  uri: string;
  width: number;
  height: number;
  pageIndex: number;
  x0?: number;
  y0?: number;
};

export type PagePreview = {
  pageIndex: number;
  uri: string;
  width: number;
  height: number;
};

export type ProcessPdfOptions = {
  dpi?: number;
  pageIndices?: number[];
};

export type ProcessPdfResult = {
  strips: Strip[];
  garbage?: Strip[];
  jobId?: string;
  directoryUri?: string;
};

export type ProgressEvent = {
  pageIndex: number;
  pageCount: number;
  stripCountSoFar: number;
};

export type SlicerErrorCode =
  | "INVALID_PDF"
  | "PASSWORD_PROTECTED"
  | "IO_ERROR"
  | "EMPTY_RESULT"
  | "UNSUPPORTED_URI";

export type SharedFile = {
  uri: string;
  name: string;
  mimeType: string | null;
  // Sent with "add to library" shares (from Moose): the score's title.
  title?: string | null;
  // Save straight to the library, one score per PDF, without the page picker.
  addToLibrary?: boolean;
  // With addToLibrary: the library folder to file them in, e.g. "Chopin/Preludes" (made if missing).
  folder?: string | null;
};

/**
 * How hands-free page turns are made: a wink, looking back up after the last system,
 * pulling the mouth to one side, or puffing the cheeks (forward only).
 */
export type FaceTurnMode = "wink" | "gaze" | "mouth" | "puff";

/** "next" comes from the user's right (eye or mouth side), "previous" from the left; the app may swap them. */
export type FaceTurnAction = "next" | "previous";

/**
 * Live values for the settings meters. Wink: each eye's openness against its usual (1 as
 * usual, 0 shut). Mouth: how strongly it's pulled to each side (0-1). Puff: 0-1.
 */
export type FaceLevels = { right?: number; left?: number; puff?: number };

/** How far each eye must close for a wink (0-1) and for how long. */
export type EyeTuning = { depth: number; holdMs: number };

/** How strong a face movement must be (the face model's 0-1 score) and for how long. */
export type ExpressionTuning = { amount: number; holdMs: number };

declare class PianoPdfParserNative extends NativeModule<{
  onProgress: (event: ProgressEvent) => void;
  onShare: () => void;
  onLibraryChanged: () => void;
  onFaceGesture: (event: { action: FaceTurnAction }) => void;
  onFaceStatus: (event: { face: boolean }) => void;
  onFaceLevels: (event: FaceLevels) => void;
}> {
  processPdf(
    pdfUri: string,
    options?: ProcessPdfOptions,
  ): Promise<ProcessPdfResult>;
  getPdfPagePreviews(pdfUri: string): Promise<PagePreview[]>;
  getPdfPagePreview(pdfUri: string, pageIndex: number): Promise<PagePreview>;
  processImages(imageUris: string[]): Promise<ProcessPdfResult>;
  // Android only; missing on iOS and older builds.
  takeSharedFiles?(): Promise<SharedFile[]>;
  // Android only: reports a background add (see AddScoresService) back to the app that sent it.
  finishBackgroundAdd?(
    token: string,
    added: string[],
    failed: string[],
  ): Promise<void>;
  // Android only: hands-free page turns from the front camera.
  startFaceGestures?(mode: FaceTurnMode): Promise<boolean>;
  stopFaceGestures?(): Promise<void>;
  tuneFaceGestures?(
    rightDepth: number,
    rightHoldMs: number,
    leftDepth: number,
    leftHoldMs: number,
  ): Promise<void>;
  watchFaceLevels?(on: boolean): Promise<void>;
  tuneFaceExpressions?(
    mouthAmount: number,
    mouthHoldMs: number,
    puffAmount: number,
    puffHoldMs: number,
  ): Promise<void>;
  // Missing from native builds that predate it; see resampleForDisplay below.
  resampleForDisplay?(
    uri: string,
    width: number,
    height: number,
  ): Promise<string>;
}

const native = requireNativeModule<PianoPdfParserNative>("PianoPdfParser");

export function addProgressListener(listener: (event: ProgressEvent) => void) {
  return native.addListener("onProgress", listener);
}

/** Calls `listener` when another app shares files to Rescore while it's open. */
export function addShareListener(listener: () => void) {
  return native.addListener("onShare", listener);
}

/** Calls `listener` when Moose changes the library (Android: LibraryProvider) while Rescore is open. */
export function addLibraryChangedListener(listener: () => void) {
  return native.addListener("onLibraryChanged", listener);
}

export function faceTurnsAvailable(): boolean {
  return typeof native.startFaceGestures === "function";
}

/** Starts watching the front camera; false when camera access is refused or unsupported. */
export async function startFaceTurns(mode: FaceTurnMode): Promise<boolean> {
  if (typeof native.startFaceGestures !== "function") {
    return false;
  }
  return native.startFaceGestures(mode);
}

export async function stopFaceTurns(): Promise<void> {
  if (typeof native.stopFaceGestures === "function") {
    await native.stopFaceGestures();
  }
}

/** How a wink is recognised, for each eye. */
export async function tuneFaceTurns(
  right: EyeTuning,
  left: EyeTuning,
): Promise<void> {
  if (typeof native.tuneFaceGestures === "function") {
    await native.tuneFaceGestures(
      right.depth,
      right.holdMs,
      left.depth,
      left.holdMs,
    );
  }
}

/** How strong (0-1) and how long a mouth-to-the-side and a cheek puff must be. */
export async function tuneFaceExpressions(
  mouth: ExpressionTuning,
  puff: ExpressionTuning,
): Promise<void> {
  if (typeof native.tuneFaceExpressions === "function") {
    await native.tuneFaceExpressions(
      mouth.amount,
      mouth.holdMs,
      puff.amount,
      puff.holdMs,
    );
  }
}

/** Starts or stops the openness reports for addFaceLevelsListener. */
export async function watchFaceLevels(on: boolean): Promise<void> {
  if (typeof native.watchFaceLevels === "function") {
    await native.watchFaceLevels(on);
  }
}

export function addFaceLevelsListener(listener: (levels: FaceLevels) => void) {
  return native.addListener("onFaceLevels", listener);
}

export function addFaceTurnListener(
  listener: (action: FaceTurnAction) => void,
) {
  return native.addListener("onFaceGesture", (event) => listener(event.action));
}

/** Calls `listener` when the camera finds or loses the reader's face. */
export function addFaceStatusListener(listener: (face: boolean) => void) {
  return native.addListener("onFaceStatus", (event) => listener(event.face));
}

/**
 * Files shared to Rescore from another app (a PDF, or photos), copied into the
 * cache. Each share is returned once; empty when there is none.
 */
export async function takeSharedFiles(): Promise<SharedFile[]> {
  if (typeof native.takeSharedFiles !== "function") {
    return [];
  }
  return native.takeSharedFiles();
}

/** Ends a background add started by AddScoresService, telling the sender what was added. */
export async function finishBackgroundAdd(
  token: string,
  added: string[],
  failed: string[],
): Promise<void> {
  if (typeof native.finishBackgroundAdd === "function") {
    await native.finishBackgroundAdd(token, added, failed);
  }
}

export async function getPdfPagePreviews(
  pdfUri: string,
): Promise<PagePreview[]> {
  return native.getPdfPagePreviews(pdfUri);
}

export async function getPdfPagePreview(
  pdfUri: string,
  pageIndex: number,
): Promise<PagePreview> {
  return native.getPdfPagePreview(pdfUri, pageIndex);
}

export async function processPdf(
  pdfUri: string,
  options?: ProcessPdfOptions,
): Promise<ProcessPdfResult> {
  const result = await native.processPdf(pdfUri, options);
  return {
    strips: result.strips,
    garbage: result.garbage ?? [],
    jobId: result.jobId,
    directoryUri: result.directoryUri,
  };
}

export async function processImages(
  imageUris: string[],
): Promise<ProcessPdfResult> {
  const result = await native.processImages(imageUris);
  return {
    strips: result.strips,
    garbage: result.garbage ?? [],
    jobId: result.jobId,
    directoryUri: result.directoryUri,
  };
}

/**
 * Returns a version of a strip image resized to exactly `width` x `height`
 * pixels with an area filter, so it can be drawn 1:1. Resolves to `uri` itself
 * when no resize is needed or the platform doesn't implement it.
 */
export async function resampleForDisplay(
  uri: string,
  width: number,
  height: number,
): Promise<string> {
  if (typeof native.resampleForDisplay !== "function") {
    return uri;
  }
  return native.resampleForDisplay(uri, width, height);
}
