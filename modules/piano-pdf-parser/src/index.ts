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

declare class PianoPdfParserNative extends NativeModule<{
  onProgress: (event: ProgressEvent) => void;
  onShare: () => void;
}> {
  processPdf(
    pdfUri: string,
    options?: ProcessPdfOptions
  ): Promise<ProcessPdfResult>;
  getPdfPagePreviews(pdfUri: string): Promise<PagePreview[]>;
  getPdfPagePreview(pdfUri: string, pageIndex: number): Promise<PagePreview>;
  processImages(imageUris: string[]): Promise<ProcessPdfResult>;
  // Android only; missing on iOS and older builds.
  takeSharedFiles?(): Promise<SharedFile[]>;
  // Android only: reports a background add (see AddScoresService) back to the app that sent it.
  finishBackgroundAdd?(token: string, added: string[], failed: string[]): Promise<void>;
  // Missing from native builds that predate it; see resampleForDisplay below.
  resampleForDisplay?(uri: string, width: number, height: number): Promise<string>;
}

const native = requireNativeModule<PianoPdfParserNative>("PianoPdfParser");

export function addProgressListener(listener: (event: ProgressEvent) => void) {
  return native.addListener("onProgress", listener);
}

/** Calls `listener` when another app shares files to Rescore while it's open. */
export function addShareListener(listener: () => void) {
  return native.addListener("onShare", listener);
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
export async function finishBackgroundAdd(token: string, added: string[], failed: string[]): Promise<void> {
  if (typeof native.finishBackgroundAdd === "function") {
    await native.finishBackgroundAdd(token, added, failed);
  }
}

export async function getPdfPagePreviews(pdfUri: string): Promise<PagePreview[]> {
  return native.getPdfPagePreviews(pdfUri);
}

export async function getPdfPagePreview(
  pdfUri: string,
  pageIndex: number
): Promise<PagePreview> {
  return native.getPdfPagePreview(pdfUri, pageIndex);
}

export async function processPdf(
  pdfUri: string,
  options?: ProcessPdfOptions
): Promise<ProcessPdfResult> {
  const result = await native.processPdf(pdfUri, options);
  return {
    strips: result.strips,
    garbage: result.garbage ?? [],
    jobId: result.jobId,
    directoryUri: result.directoryUri,
  };
}

export async function processImages(imageUris: string[]): Promise<ProcessPdfResult> {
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
  height: number
): Promise<string> {
  if (typeof native.resampleForDisplay !== "function") {
    return uri;
  }
  return native.resampleForDisplay(uri, width, height);
}
