import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import {
  addProgressListener,
  getPdfPagePreviews,
  processImages,
  processPdf,
  type PagePreview,
  type ProgressEvent,
  type SharedFile,
} from "piano-pdf-parser-core";

import { pageBookmarks, type Bookmark } from "../lib/bookmarks";
import { relabelPages, toReaderStrips, type ReaderStrip } from "../lib/corrections";
import { errorFromUnknown } from "../lib/errors";
import { buildImagePreviews, copyImagesToAppCache } from "../lib/images";
import { addScoresToLibrary, type AddScoresResult } from "../lib/addScores";
import { copyPdfToAppCache, isPdfAsset, pickerCopyToCacheDirectory } from "../lib/pdf";

export type AppPhase =
  | "idle"
  | "copying"
  | "loadingPreviews"
  | "choosing"
  | "processing"
  | "done"
  | "error";
export type PageImportMode = "pdf" | "photos";

type PageImportOptions = {
  phase: AppPhase;
  setPhase: Dispatch<SetStateAction<AppPhase>>;
  setStrips: Dispatch<SetStateAction<ReaderStrip[]>>;
  setGarbage: Dispatch<SetStateAction<ReaderStrip[]>>;
  setSelectedName: Dispatch<SetStateAction<string | null>>;
  setBookmarks: Dispatch<SetStateAction<Bookmark[]>>;
  setErrorMessage: Dispatch<SetStateAction<string | null>>;
  // Clears the open score before a new import starts.
  onBeginImport: () => void;
  // After shared PDFs were saved straight to the library: their titles, and
  // the names of any that failed.
  onScoresAdded: (titles: string[], failed: string[]) => void;
};

/**
 * Importing a score: pick a PDF or photos, choose (and optionally reorder) the
 * pages, then slice them into systems.
 */
export function usePageImport({
  phase,
  setPhase,
  setStrips,
  setGarbage,
  setSelectedName,
  setBookmarks,
  setErrorMessage,
  onBeginImport,
  onScoresAdded,
}: PageImportOptions) {
  const [progress, setProgress] = useState<ProgressEvent | null>(null);
  const [pageImportMode, setPageImportMode] = useState<PageImportMode>("pdf");
  const [pendingPdfUri, setPendingPdfUri] = useState<string | null>(null);
  const [pendingImageUris, setPendingImageUris] = useState<string[]>([]);
  const [pagePreviews, setPagePreviews] = useState<PagePreview[]>([]);
  const [selectedPageIndices, setSelectedPageIndices] = useState<Set<number>>(new Set());
  const [reorderMode, setReorderMode] = useState(false);
  const [orderSequence, setOrderSequence] = useState<number[]>([]);
  const [bookmarkMode, setBookmarkMode] = useState(false);
  // Picker pages marked as where a piece starts.
  const [bookmarkedPages, setBookmarkedPages] = useState<Set<number>>(new Set());
  const progressSubscription = useRef<ReturnType<typeof addProgressListener> | null>(null);
  // While adding shared PDFs to the library: e.g. "Adding 2 of 5: Nocturne".
  const [addingLabel, setAddingLabel] = useState<string | null>(null);

  const clearProgressSubscription = useCallback(() => {
    progressSubscription.current?.remove();
    progressSubscription.current = null;
  }, []);

  useEffect(() => clearProgressSubscription, [clearProgressSubscription]);

  const reset = useCallback(() => {
    setProgress(null);
    setPageImportMode("pdf");
    setPendingPdfUri(null);
    setPendingImageUris([]);
    setPagePreviews([]);
    setSelectedPageIndices(new Set());
    setReorderMode(false);
    setOrderSequence([]);
    setBookmarkMode(false);
    setBookmarkedPages(new Set());
  }, []);

  const showSlicedScore = useCallback(
    (sliced: ReaderStrip[], slicedGarbage: ReaderStrip[], bookmarks: Bookmark[]) => {
      setStrips(sliced);
      setGarbage(slicedGarbage);
      setBookmarks(bookmarks);
      setPhase("done");
    },
    [setBookmarks, setGarbage, setPhase, setStrips]
  );

  const clearPageSelection = useCallback(() => {
    setPageImportMode("pdf");
    setPendingPdfUri(null);
    setPendingImageUris([]);
    setPagePreviews([]);
    setSelectedPageIndices(new Set());
    setReorderMode(false);
    setOrderSequence([]);
    setBookmarkMode(false);
    setBookmarkedPages(new Set());
    setPhase("idle");
  }, [setPhase]);

  const processSelectedPages = useCallback(
    async (cachedUri: string, pageIndices: number[], bookmarks: Bookmark[]) => {
      clearProgressSubscription();
      progressSubscription.current = addProgressListener((event) => {
        setProgress(event);
      });

      setPhase("processing");
      try {
        const { strips: nextStrips, garbage: nextGarbage } = await processPdf(cachedUri, {
          pageIndices,
        });
        setPageImportMode("pdf");
        setPendingPdfUri(null);
        setPendingImageUris([]);
        setPagePreviews([]);
        setSelectedPageIndices(new Set());
        // Strips come back labelled with PDF page numbers; use import positions so a
        // chosen page order survives (strips are sorted by page) and matches bookmarks.
        showSlicedScore(
          toReaderStrips(relabelPages(nextStrips, pageIndices)),
          toReaderStrips(relabelPages(nextGarbage ?? [], pageIndices)),
          bookmarks
        );
      } catch (error) {
        setPhase("error");
        setErrorMessage(errorFromUnknown(error));
      } finally {
        clearProgressSubscription();
        setProgress(null);
      }
    },
    [clearProgressSubscription, setErrorMessage, setPhase, showSlicedScore]
  );

  const processSelectedImages = useCallback(
    async (imageUris: string[], bookmarks: Bookmark[]) => {
      clearProgressSubscription();
      progressSubscription.current = addProgressListener((event) => {
        setProgress(event);
      });

      setPhase("processing");
      try {
        const { strips: nextStrips, garbage: nextGarbage } = await processImages(imageUris);
        setPageImportMode("pdf");
        setPendingPdfUri(null);
        setPendingImageUris([]);
        setPagePreviews([]);
        setSelectedPageIndices(new Set());
        // Photos are already labelled by import position.
        showSlicedScore(toReaderStrips(nextStrips), toReaderStrips(nextGarbage ?? []), bookmarks);
      } catch (error) {
        setPhase("error");
        setErrorMessage(errorFromUnknown(error));
      } finally {
        clearProgressSubscription();
        setProgress(null);
      }
    },
    [clearProgressSubscription, setErrorMessage, setPhase, showSlicedScore]
  );

  // Opens a PDF in the page picker.
  const importPdf = useCallback(async (asset: { uri: string; name: string }) => {
    onBeginImport();
    reset();

    setPageImportMode("pdf");
    setSelectedName(asset.name);
    setPhase("copying");

    try {
      const cachedUri = await copyPdfToAppCache(asset.uri, asset.name);
      setPendingPdfUri(cachedUri);
      setPendingImageUris([]);
      setPhase("loadingPreviews");

      const previews = await getPdfPagePreviews(cachedUri);
      setPagePreviews(previews);
      setSelectedPageIndices(new Set(previews.map((preview) => preview.pageIndex)));
      setPhase("choosing");
    } catch (error) {
      setPhase("error");
      setErrorMessage(errorFromUnknown(error));
      setPendingPdfUri(null);
      setPendingImageUris([]);
      setPagePreviews([]);
      setSelectedPageIndices(new Set());
    }
  }, [onBeginImport, reset, setErrorMessage, setPhase, setSelectedName]);

  const handlePickPdf = useCallback(async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: "*/*",
      copyToCacheDirectory: pickerCopyToCacheDirectory(),
    });

    if (result.canceled || !result.assets?.length) {
      return;
    }

    const asset = result.assets[0];
    if (!isPdfAsset(asset.name, asset.mimeType)) {
      setPhase("error");
      setErrorMessage("Please choose a PDF file.");
      return;
    }
    await importPdf(asset);
  }, [importPdf, setErrorMessage, setPhase]);

  // Opens photos in the page picker, in the given order.
  const importPhotos = useCallback(async (assets: { uri: string; name: string }[]) => {
    onBeginImport();
    reset();

    setPageImportMode("photos");
    setSelectedName(assets[0]?.name ?? "Photos");
    setPhase("copying");

    try {
      const cachedUris = await copyImagesToAppCache(assets);
      setPendingImageUris(cachedUris);
      setPendingPdfUri(null);
      setPhase("loadingPreviews");

      const previews = await buildImagePreviews(cachedUris);
      setPagePreviews(previews);
      setSelectedPageIndices(new Set(previews.map((preview) => preview.pageIndex)));
      setPhase("choosing");
    } catch (error) {
      setPhase("error");
      setErrorMessage(errorFromUnknown(error));
      setPendingImageUris([]);
      setPagePreviews([]);
      setSelectedPageIndices(new Set());
    }
  }, [onBeginImport, reset, setErrorMessage, setPhase, setSelectedName]);

  const handlePickPhotos = useCallback(async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setPhase("error");
      setErrorMessage("Photo library access is required to import photos.");
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      orderedSelection: true,
      quality: 1,
    });

    if (result.canceled || !result.assets?.length) {
      return;
    }

    await importPhotos(
      result.assets.map((asset, index) => ({
        uri: asset.uri,
        name: asset.fileName ?? `photo-${index + 1}.jpg`,
      }))
    );
  }, [importPhotos, setErrorMessage, setPhase]);


  // PDFs sent to be added to the library (by Moose): each is sliced whole and
  // saved as its own score, without the page picker.
  const addToLibrary = useCallback(
    async (pdfs: SharedFile[]) => {
      onBeginImport();
      reset();
      clearProgressSubscription();
      progressSubscription.current = addProgressListener((event) => {
        setProgress(event);
      });
      setPhase("processing");
      let result: AddScoresResult = { added: [], failed: [] };
      try {
        result = await addScoresToLibrary(pdfs, (index, title) => {
          setAddingLabel(pdfs.length > 1 ? `Adding ${index + 1} of ${pdfs.length}: ${title}` : `Adding ${title}`);
          setProgress(null);
        });
      } finally {
        clearProgressSubscription();
        setProgress(null);
        setAddingLabel(null);
        setPhase("idle");
      }
      onScoresAdded(result.added, result.failed);
    },
    [clearProgressSubscription, onBeginImport, onScoresAdded, reset, setPhase]
  );

  // Files shared from another app: a PDF, or photos.
  const importShared = useCallback(
    async (files: SharedFile[]) => {
      const forLibrary = files.filter(
        (file) => file.addToLibrary && isPdfAsset(file.name, file.mimeType ?? "application/pdf")
      );
      if (forLibrary.length > 0) {
        await addToLibrary(forLibrary);
        return;
      }
      const pdf = files.find((file) => isPdfAsset(file.name, file.mimeType));
      if (pdf) {
        await importPdf(pdf);
        return;
      }
      const photos = files.filter((file) => file.mimeType?.startsWith("image/"));
      if (photos.length > 0) {
        await importPhotos(photos);
        return;
      }
      if (files.length > 0) {
        setPhase("error");
        setErrorMessage("Rescore can open a PDF or photos of sheet music.");
      }
    },
    [addToLibrary, importPdf, importPhotos, setErrorMessage, setPhase]
  );

  const toggleBookmark = useCallback((pageIndex: number) => {
    setBookmarkedPages((current) => {
      const next = new Set(current);
      if (next.has(pageIndex)) {
        next.delete(pageIndex);
      } else {
        next.add(pageIndex);
      }
      return next;
    });
  }, []);

  const handleToggleReorderMode = useCallback(() => {
    if (reorderMode) {
      const picked = new Set(orderSequence);
      const byPageIndex = new Map(pagePreviews.map((preview) => [preview.pageIndex, preview]));
      const orderedPicked = orderSequence
        .map((pageIndex) => byPageIndex.get(pageIndex))
        .filter((preview): preview is PagePreview => preview !== undefined);
      const unpicked = pagePreviews.filter((preview) => !picked.has(preview.pageIndex));
      setPagePreviews([...orderedPicked, ...unpicked]);
      setSelectedPageIndices(picked);
      setReorderMode(false);
      return;
    }

    const initialSequence = pagePreviews
      .filter((preview) => selectedPageIndices.has(preview.pageIndex))
      .map((preview) => preview.pageIndex);
    setOrderSequence(initialSequence);
    setBookmarkMode(false);
    setReorderMode(true);
  }, [orderSequence, pagePreviews, reorderMode, selectedPageIndices]);

  // Bookmarking and reordering both take over page taps, so one ends the other.
  const handleToggleBookmarkMode = useCallback(() => {
    if (!bookmarkMode && reorderMode) {
      handleToggleReorderMode();
    }
    setBookmarkMode(!bookmarkMode);
  }, [bookmarkMode, handleToggleReorderMode, reorderMode]);

  const handleTogglePage = useCallback(
    (pageIndex: number) => {
      if (reorderMode) {
        setOrderSequence((current) => {
          const existingIndex = current.indexOf(pageIndex);
          if (existingIndex >= 0) {
            return current.filter((_, index) => index !== existingIndex);
          }
          return [...current, pageIndex];
        });
        return;
      }

      setSelectedPageIndices((current) => {
        const next = new Set(current);
        if (next.has(pageIndex)) {
          next.delete(pageIndex);
        } else {
          next.add(pageIndex);
        }
        return next;
      });
    },
    [reorderMode]
  );

  const handleSelectAllPages = useCallback(() => {
    if (reorderMode) {
      setOrderSequence(pagePreviews.map((preview) => preview.pageIndex));
      return;
    }
    setSelectedPageIndices(new Set(pagePreviews.map((preview) => preview.pageIndex)));
  }, [pagePreviews, reorderMode]);

  const handleClearPageSelection = useCallback(() => {
    if (reorderMode) {
      setOrderSequence([]);
      return;
    }
    setSelectedPageIndices(new Set());
  }, [reorderMode]);

  const handleProcessSelectedPages = useCallback(() => {
    const orderedPageIndices = reorderMode
      ? orderSequence
      : pagePreviews
          .filter((preview) => selectedPageIndices.has(preview.pageIndex))
          .map((preview) => preview.pageIndex);

    if (orderedPageIndices.length === 0) {
      return;
    }
    const bookmarks = pageBookmarks(orderedPageIndices, bookmarkedPages);

    if (pageImportMode === "photos") {
      const imageUris = orderedPageIndices
        .map((pageIndex) => pendingImageUris[pageIndex])
        .filter((uri): uri is string => typeof uri === "string" && uri.length > 0);
      if (imageUris.length === 0) {
        return;
      }
      void processSelectedImages(imageUris, bookmarks);
      return;
    }

    if (!pendingPdfUri) {
      return;
    }

    void processSelectedPages(pendingPdfUri, orderedPageIndices, bookmarks);
  }, [
    bookmarkedPages,
    orderSequence,
    pageImportMode,
    pagePreviews,
    pendingImageUris,
    pendingPdfUri,
    processSelectedImages,
    processSelectedPages,
    reorderMode,
    selectedPageIndices,
  ]);

  // Busy covers the full-screen spinner; pickBusy also covers the page picker.
  const busy = phase === "copying" || phase === "loadingPreviews" || phase === "processing";
  const pickBusy = busy || phase === "choosing";
  const slicingProgress = progress ? ` (page ${progress.pageIndex + 1} of ${progress.pageCount})` : "";
  const busyMessage = addingLabel
    ? `${addingLabel}…${slicingProgress}`
    : phase === "copying"
      ? pageImportMode === "photos"
        ? "Copying photos…"
        : "Copying PDF…"
      : phase === "loadingPreviews"
        ? "Loading pages…"
        : progress
          ? `Slicing ${pageImportMode === "photos" ? "image" : "page"} ${progress.pageIndex + 1} of ${progress.pageCount}…`
          : "Slicing…";
  const pickerReady =
    phase === "choosing" &&
    pagePreviews.length > 0 &&
    (pageImportMode === "pdf" ? pendingPdfUri !== null : pendingImageUris.length > 0);

  return {
    busy,
    pickBusy,
    busyMessage,
    pickerReady,
    pageImportMode,
    pendingPdfUri,
    pagePreviews,
    reorderMode,
    orderSequence,
    selectedPageIndices,
    bookmarkMode,
    bookmarkedPages,
    handleToggleBookmarkMode,
    toggleBookmark,
    reset,
    clearPageSelection,
    handlePickPdf,
    handlePickPhotos,
    importShared,
    handleToggleReorderMode,
    handleTogglePage,
    handleSelectAllPages,
    handleClearPageSelection,
    handleProcessSelectedPages,
  };
}
