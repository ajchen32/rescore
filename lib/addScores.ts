import { processPdf, type SharedFile } from "piano-pdf-parser-core";

import { toReaderStrips } from "./corrections";
import { ensureFolderPath, loadLibrary, saveScore, uniqueScoreTitle } from "./library";
import { copyPdfToAppCache } from "./pdf";

export type AddScoresResult = { added: string[]; failed: string[] };

// One batch at a time: each reads and rewrites library.json, so two at once (the app and a background add)
// could lose a score.
let queue: Promise<unknown> = Promise.resolve();

/**
 * Saves each PDF whole as its own score, without the page picker (what Moose sends). All go into the
 * batch's folder path, made where missing; the top of the library when there's none or it can't be made.
 */
export function addScoresToLibrary(
  pdfs: SharedFile[],
  onStart?: (index: number, title: string) => void
): Promise<AddScoresResult> {
  const run = queue.then(() => addAll(pdfs, onStart));
  queue = run.catch(() => undefined);
  return run;
}

async function addAll(
  pdfs: SharedFile[],
  onStart?: (index: number, title: string) => void
): Promise<AddScoresResult> {
  const added: string[] = [];
  const failed: string[] = [];
  const folderId = await ensureFolderPath(pdfs.find((pdf) => pdf.folder)?.folder).catch(() => null);
  for (const [index, pdf] of pdfs.entries()) {
    const baseTitle = pdf.title?.trim() || pdf.name.replace(/\.pdf$/i, "").trim() || "Untitled score";
    onStart?.(index, baseTitle);
    try {
      const cachedUri = await copyPdfToAppCache(pdf.uri, pdf.name);
      const { strips, garbage } = await processPdf(cachedUri);
      if (strips.length === 0) {
        throw new Error("No music found.");
      }
      const { scores } = await loadLibrary();
      const title = uniqueScoreTitle(baseTitle, scores);
      await saveScore({
        title,
        strips: toReaderStrips(strips),
        garbage: toReaderStrips(garbage ?? []),
        folderId,
      });
      added.push(title);
    } catch {
      failed.push(baseTitle);
    }
  }
  return { added, failed };
}
