import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { BackHandler, FlatList, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleCheck,
  Folder as FolderIcon,
  FolderInput,
  ListChecks,
  PencilLine,
  Scissors,
  Trash2,
} from "lucide-react-native";

import { ActionSheet, type ActionSheetItem } from "./ActionSheet";
import { ConfirmDialog } from "./ConfirmDialog";
import { FolderPickerOverlay } from "./FolderPickerOverlay";
import { MusicImage } from "./MusicImage";
import { SaveNameOverlay } from "./SaveNameOverlay";
import { errorFromUnknown } from "../lib/errors";
import {
  canMoveFolder,
  childFolders,
  folderItemCount,
  folderPath,
  resolveParentId,
  type Folder,
} from "../lib/folders";
import {
  deleteFolder,
  deleteScore,
  deleteScores,
  formatScoreDate,
  loadLibrary,
  moveFolder,
  moveScore,
  renameFolder,
  renameScore,
  savedBookmarks,
  splitPieceCount,
  splitScore,
  type Library,
  type SavedScore,
  type SavedStrip,
} from "../lib/library";
import type { Bookmark } from "../lib/bookmarks";
import { SCORE_TITLE_FONT, useTheme } from "../lib/theme";

const LONG_PRESS_DELAY_MS = 250;

type LibraryListProps = {
  // Change to reload the list (e.g. after closing a score that was just saved).
  refreshKey: number;
  // Search text from the home toolbar; searches the whole library by name.
  query: string;
  // Folder ids from the root to the open folder; empty at the library root.
  folderPath: string[];
  onNavigate: (folderPath: string[]) => void;
  // Opens a score, at a bookmark when one is given.
  onOpen: (scoreId: string, bookmarkId?: string) => void;
  onError: (message: string) => void;
  // Shown under the empty state.
  emptyAction?: ReactNode;
};

type Row =
  | { kind: "folder"; folder: Folder; location?: string }
  | { kind: "score"; score: SavedScore; location?: string }
  | {
      kind: "bookmark";
      score: SavedScore;
      bookmark: Bookmark;
      location?: string;
    };

type Target =
  { kind: "folder"; folder: Folder } | { kind: "score"; score: SavedScore };

function targetName(target: Target): string {
  return target.kind === "folder" ? target.folder.name : target.score.title;
}

export function LibraryList({
  refreshKey,
  query,
  folderPath: openPath,
  onNavigate,
  onOpen,
  onError,
  emptyAction,
}: LibraryListProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [library, setLibrary] = useState<Library | null>(null);
  const [reloadCount, setReloadCount] = useState(0);
  const [actionTarget, setActionTarget] = useState<Target | null>(null);
  const [renameTarget, setRenameTarget] = useState<Target | null>(null);
  const [moveTarget, setMoveTarget] = useState<Target | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Target | null>(null);
  const [renaming, setRenaming] = useState(false);
  // Scores ticked for deleting together; null when not selecting.
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [splitTarget, setSplitTarget] = useState<{
    score: SavedScore;
    pieces: number;
  } | null>(null);
  // Books whose bookmark list is shown.
  const [expandedBooks, setExpandedBooks] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    void loadLibrary()
      .then((loaded) => {
        if (!cancelled) {
          setLibrary(loaded);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setLibrary({ scores: [] });
          onError(errorFromUnknown(error));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [onError, refreshKey, reloadCount]);

  const folders = useMemo(() => library?.folders ?? [], [library]);
  const scores = useMemo(() => library?.scores ?? [], [library]);
  const openFolderId = openPath.at(-1) ?? null;
  // The open folder's real path (it may have been moved or deleted meanwhile).
  const currentPath = useMemo(
    () => folderPath(folders, openFolderId),
    [folders, openFolderId],
  );
  const currentFolder = currentPath.at(-1) ?? null;
  const currentFolderId = currentFolder?.id ?? null;

  useEffect(() => {
    if (library === null) {
      return;
    }
    const actualPath = currentPath.map((folder) => folder.id);
    if (actualPath.join("/") !== openPath.join("/")) {
      onNavigate(actualPath);
    }
  }, [currentPath, library, onNavigate, openPath]);

  const locationOf = useCallback(
    (folderId: string | null | undefined) => {
      const path = folderPath(folders, resolveParentId(folders, folderId));
      return path.length > 0
        ? path.map((folder) => folder.name).join(" › ")
        : "Library";
    },
    [folders],
  );

  const searching = query.trim().length > 0;
  const rows = useMemo<Row[]>(() => {
    const needle = query.trim().toLowerCase();
    if (needle.length > 0) {
      return [
        ...folders
          .filter((folder) => folder.name.toLowerCase().includes(needle))
          .map((folder): Row => ({
            kind: "folder",
            folder,
            location: locationOf(folder.parentId),
          })),
        ...scores
          .filter((score) => score.title.toLowerCase().includes(needle))
          .map((score): Row => ({
            kind: "score",
            score,
            location: locationOf(score.folderId),
          })),
        ...scores.flatMap((score) =>
          savedBookmarks(score)
            .filter((bookmark) => bookmark.title.toLowerCase().includes(needle))
            .map((bookmark): Row => ({
              kind: "bookmark",
              score,
              bookmark,
              location: score.title,
            })),
        ),
      ];
    }
    return [
      ...childFolders(folders, currentFolderId).map((folder): Row => ({
        kind: "folder",
        folder,
      })),
      ...scores
        .filter(
          (score) =>
            resolveParentId(folders, score.folderId) === currentFolderId,
        )
        .flatMap((score): Row[] => [
          { kind: "score", score },
          ...(expandedBooks.has(score.id)
            ? savedBookmarks(score).map((bookmark): Row => ({
                kind: "bookmark",
                score,
                bookmark,
              }))
            : []),
        ]),
    ];
  }, [currentFolderId, expandedBooks, folders, locationOf, query, scores]);

  const toggleBook = useCallback((scoreId: string) => {
    setExpandedBooks((current) => {
      const next = new Set(current);
      if (next.has(scoreId)) {
        next.delete(scoreId);
      } else {
        next.add(scoreId);
      }
      return next;
    });
  }, []);

  const reload = useCallback(() => setReloadCount((count) => count + 1), []);

  const toggleSelected = useCallback((scoreId: string) => {
    setSelected((current) => {
      const next = new Set(current ?? []);
      if (next.has(scoreId)) {
        next.delete(scoreId);
      } else {
        next.add(scoreId);
      }
      return next;
    });
  }, []);

  const endSelection = useCallback(() => {
    setSelected(null);
    setConfirmBulkDelete(false);
  }, []);

  // Back leaves selection mode (registered while selecting, so it runs first).
  const selecting = selected !== null;
  useEffect(() => {
    if (!selecting) {
      return;
    }
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        endSelection();
        return true;
      },
    );
    return () => subscription.remove();
  }, [endSelection, selecting]);

  // Drop ticks for scores that no longer exist (e.g. deleted elsewhere).
  useEffect(() => {
    if (library === null) {
      return;
    }
    setSelected((current) => {
      if (current === null) {
        return current;
      }
      const existing = new Set(library.scores.map((score) => score.id));
      const kept = [...current].filter((id) => existing.has(id));
      return kept.length === current.size ? current : new Set(kept);
    });
  }, [library]);

  const runAndReload = useCallback(
    async (action: () => Promise<unknown>) => {
      try {
        await action();
      } catch (error) {
        onError(errorFromUnknown(error));
      }
      reload();
    },
    [onError, reload],
  );

  const handleDeleteConfirm = useCallback(() => {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (!target) {
      return;
    }
    void runAndReload(() =>
      target.kind === "score"
        ? deleteScore(target.score.id)
        : deleteFolder(target.folder.id),
    );
  }, [deleteTarget, runAndReload]);

  const cancelDelete = useCallback(() => setDeleteTarget(null), []);

  const handleBulkDeleteConfirm = useCallback(() => {
    const ids = [...(selected ?? [])];
    endSelection();
    if (ids.length > 0) {
      void runAndReload(() => deleteScores(ids));
    }
  }, [endSelection, runAndReload, selected]);

  const cancelBulkDelete = useCallback(() => setConfirmBulkDelete(false), []);

  const handleSplitConfirm = useCallback(() => {
    const target = splitTarget;
    setSplitTarget(null);
    if (target) {
      void runAndReload(() => splitScore(target.score.id));
    }
  }, [runAndReload, splitTarget]);

  const cancelSplit = useCallback(() => setSplitTarget(null), []);

  const splitItems = (target: Target): ActionSheetItem[] => {
    if (target.kind !== "score") {
      return [];
    }
    const pieces = splitPieceCount(target.score);
    return pieces < 2
      ? []
      : [
          {
            label: `Split into ${pieces} scores`,
            icon: Scissors,
            onPress: () => setSplitTarget({ score: target.score, pieces }),
          },
        ];
  };

  const actionItems = (target: Target): ActionSheetItem[] => [
    ...(target.kind === "score"
      ? [
          {
            label: "Select",
            icon: ListChecks,
            onPress: () => setSelected(new Set([target.score.id])),
          },
        ]
      : []),
    ...splitItems(target),
    {
      label: "Rename",
      icon: PencilLine,
      onPress: () => setRenameTarget(target),
    },
    {
      label: "Move to…",
      icon: FolderInput,
      onPress: () => setMoveTarget(target),
    },
    {
      label: target.kind === "folder" ? "Delete folder" : "Delete",
      icon: Trash2,
      destructive: true,
      onPress: () => setDeleteTarget(target),
    },
  ];

  const handleRenameConfirm = useCallback(
    async (name: string) => {
      if (!renameTarget) {
        return;
      }
      setRenaming(true);
      try {
        if (renameTarget.kind === "score") {
          await renameScore(renameTarget.score.id, name);
        } else {
          await renameFolder(renameTarget.folder.id, name);
        }
        setRenameTarget(null);
        reload();
      } catch (error) {
        onError(errorFromUnknown(error));
      } finally {
        setRenaming(false);
      }
    },
    [onError, reload, renameTarget],
  );

  const handleMove = useCallback(
    (folderId: string | null) => {
      const target = moveTarget;
      setMoveTarget(null);
      if (!target) {
        return;
      }
      void runAndReload(() =>
        target.kind === "score"
          ? moveScore(target.score.id, folderId)
          : moveFolder(target.folder.id, folderId),
      );
    },
    [moveTarget, runAndReload],
  );

  if (library === null) {
    return <View className="flex-1" />;
  }

  const libraryEmpty = scores.length === 0 && folders.length === 0;

  const renderRow = ({ item }: { item: Row }) => {
    if (item.kind === "folder") {
      const { folder } = item;
      const count = folderItemCount({ folders, items: scores }, folder.id);
      return (
        <Pressable
          onPress={() =>
            onNavigate(folderPath(folders, folder.id).map((entry) => entry.id))
          }
          onLongPress={
            selecting
              ? undefined
              : () => setActionTarget({ kind: "folder", folder })
          }
          delayLongPress={LONG_PRESS_DELAY_MS}
          className="flex-row items-center gap-3 border-b px-4 py-2.5"
          style={{ borderBottomColor: colors.border }}
        >
          <FolderIcon size={22} color={colors.controlActive} strokeWidth={2} />
          <View className="min-w-0 flex-1">
            <Text
              className="text-base font-medium"
              style={{ color: colors.text }}
              numberOfLines={1}
            >
              {folder.name}
            </Text>
            <Text
              className="text-xs"
              style={{ color: colors.textMuted }}
              numberOfLines={1}
            >
              {item.location ? `${item.location} · ` : ""}
              {count} {count === 1 ? "item" : "items"}
            </Text>
          </View>
          <ChevronRight size={18} color={colors.textMuted} strokeWidth={2} />
        </Pressable>
      );
    }

    if (item.kind === "bookmark") {
      const { score, bookmark } = item;
      return (
        <Pressable
          onPress={() => onOpen(score.id, bookmark.id)}
          className="flex-row items-center gap-3 border-b py-2.5 pr-4"
          style={{
            borderBottomColor: colors.border,
            paddingLeft: item.location ? 16 : 40,
          }}
        >
          <View className="min-w-0 flex-1">
            <Text
              className="text-base"
              style={{ color: colors.text }}
              numberOfLines={1}
            >
              {bookmark.title}
            </Text>
            {item.location && (
              <Text
                className="text-xs"
                style={{ color: colors.textMuted }}
                numberOfLines={1}
              >
                in {item.location}
              </Text>
            )}
          </View>
          <Text className="text-xs" style={{ color: colors.textMuted }}>
            p. {bookmark.start.pageIndex + 1}
          </Text>
        </Pressable>
      );
    }

    const { score } = item;
    const bookmarkCount = savedBookmarks(score).length;
    const expanded = expandedBooks.has(score.id);
    const Chevron = expanded ? ChevronDown : ChevronRight;
    const ticked = selected?.has(score.id) ?? false;
    const Tick = ticked ? CircleCheck : Circle;
    return (
      <Pressable
        onPress={() =>
          selecting ? toggleSelected(score.id) : onOpen(score.id)
        }
        onLongPress={
          selecting
            ? () => toggleSelected(score.id)
            : () => setActionTarget({ kind: "score", score })
        }
        delayLongPress={LONG_PRESS_DELAY_MS}
        accessibilityState={selecting ? { selected: ticked } : undefined}
        className="flex-row items-center gap-3 border-b py-2.5 pl-4 pr-2"
        style={{
          borderBottomColor: colors.border,
          backgroundColor: ticked ? colors.control : undefined,
        }}
      >
        {selecting && (
          <View className="mr-3">
            <Tick
              size={22}
              color={ticked ? colors.controlActive : colors.textMuted}
              strokeWidth={2}
            />
          </View>
        )}
        <ScorePreview score={score} />
        <View className="min-w-0 flex-1">
          <Text
            className="text-lg"
            style={{ color: colors.text, fontFamily: SCORE_TITLE_FONT }}
            numberOfLines={1}
          >
            {score.title}
          </Text>
          <Text
            className="text-xs"
            style={{ color: colors.textMuted }}
            numberOfLines={1}
          >
            {item.location ? `${item.location} · ` : ""}
            {formatScoreDate(score.createdAt)} ·{" "}
            {bookmarkCount > 0
              ? `${bookmarkCount} ${bookmarkCount === 1 ? "bookmark" : "bookmarks"}`
              : `${score.stripCount} ${score.stripCount === 1 ? "system" : "systems"}`}
          </Text>
        </View>
        {bookmarkCount > 0 && !searching && !selecting && (
          <Pressable
            onPress={() => toggleBook(score.id)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={expanded ? "Hide bookmarks" : "Show bookmarks"}
            className="h-9 w-9 items-center justify-center rounded-full"
          >
            <Chevron size={20} color={colors.textMuted} strokeWidth={2} />
          </Pressable>
        )}
      </Pressable>
    );
  };

  return (
    <View className="flex-1">
      {currentFolder && !searching && (
        <Pressable
          onPress={() =>
            onNavigate(currentPath.slice(0, -1).map((folder) => folder.id))
          }
          accessibilityRole="button"
          accessibilityLabel={`Back to ${locationOf(currentFolder.parentId)}`}
          className="flex-row items-center gap-1 border-b py-2"
          // Background reaches the screen edges past the side insets, like the toolbar.
          style={{
            borderBottomColor: colors.border,
            backgroundColor: colors.surfaceElevated,
            marginLeft: -insets.left,
            marginRight: -insets.right,
            paddingLeft: 8 + insets.left,
            paddingRight: 8 + insets.right,
          }}
        >
          <ChevronLeft size={20} color={colors.text} strokeWidth={2} />
          <View className="min-w-0 flex-1">
            <Text
              className="text-base font-semibold"
              style={{ color: colors.text }}
              numberOfLines={1}
            >
              {currentFolder.name}
            </Text>
            {currentPath.length > 1 && (
              <Text
                className="text-xs"
                style={{ color: colors.textMuted }}
                numberOfLines={1}
              >
                {locationOf(currentFolder.parentId)}
              </Text>
            )}
          </View>
        </Pressable>
      )}

      {libraryEmpty ? (
        <View className="flex-1 items-center justify-center gap-4 px-6">
          <Text
            className="text-center text-base"
            style={{ color: colors.textMuted }}
          >
            Import a PDF or photos of sheet music to start.
          </Text>
          {emptyAction}
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) =>
            item.kind === "folder"
              ? `f-${item.folder.id}`
              : item.kind === "bookmark"
                ? `s-${item.score.id}-${item.bookmark.id}`
                : item.score.id
          }
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text
              className="px-4 py-6 text-center text-base"
              style={{ color: colors.textMuted }}
            >
              {searching ? "No matching scores." : "This folder is empty."}
            </Text>
          }
          renderItem={renderRow}
        />
      )}

      {selected !== null && (
        <View
          className="flex-row items-center gap-2 border-t py-2"
          style={{
            borderTopColor: colors.border,
            backgroundColor: colors.surfaceElevated,
            marginLeft: -insets.left,
            marginRight: -insets.right,
            paddingLeft: 16 + insets.left,
            paddingRight: 8 + insets.right,
          }}
        >
          <Text
            className="flex-1 text-base font-medium"
            style={{ color: colors.text }}
          >
            {selected.size} selected
          </Text>
          <Pressable
            onPress={endSelection}
            accessibilityRole="button"
            className="rounded-full px-4 py-2"
          >
            <Text className="text-base" style={{ color: colors.text }}>
              Cancel
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setConfirmBulkDelete(true)}
            disabled={selected.size === 0}
            accessibilityRole="button"
            accessibilityLabel={`Delete ${selected.size} selected`}
            className="flex-row items-center gap-2 rounded-full px-4 py-2"
            style={{
              backgroundColor: colors.destructiveBg,
              opacity: selected.size === 0 ? 0.5 : 1,
            }}
          >
            <Trash2 size={18} color={colors.destructive} strokeWidth={2} />
            <Text
              className="text-base font-medium"
              style={{ color: colors.destructive }}
            >
              Delete
            </Text>
          </Pressable>
        </View>
      )}

      {confirmBulkDelete && selected !== null && (
        <ConfirmDialog
          title={`Delete ${selected.size} ${selected.size === 1 ? "score" : "scores"}?`}
          message="This can't be undone."
          confirmLabel="Delete"
          destructive
          onConfirm={handleBulkDeleteConfirm}
          onCancel={cancelBulkDelete}
        />
      )}

      {splitTarget && (
        <ConfirmDialog
          title={`Split "${splitTarget.score.title}" into ${splitTarget.pieces} scores?`}
          message="Each bookmarked piece becomes its own score in the same folder, and this one is replaced by them."
          confirmLabel="Split"
          onConfirm={handleSplitConfirm}
          onCancel={cancelSplit}
        />
      )}

      {actionTarget && (
        <ActionSheet
          title={targetName(actionTarget)}
          items={actionItems(actionTarget)}
          onClose={() => setActionTarget(null)}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={
            deleteTarget.kind === "score"
              ? `Delete "${deleteTarget.score.title}"?`
              : `Delete folder "${deleteTarget.folder.name}"?`
          }
          message={
            deleteTarget.kind === "score"
              ? "This can't be undone."
              : `Its scores and folders move to ${locationOf(deleteTarget.folder.parentId)}.`
          }
          confirmLabel="Delete"
          destructive
          onConfirm={handleDeleteConfirm}
          onCancel={cancelDelete}
        />
      )}

      {moveTarget && (
        <FolderPickerOverlay
          title={`Move "${targetName(moveTarget)}"`}
          folders={folders}
          currentFolderId={resolveParentId(
            folders,
            moveTarget.kind === "folder"
              ? moveTarget.folder.parentId
              : moveTarget.score.folderId,
          )}
          isDisabled={
            moveTarget.kind === "folder"
              ? (folderId) =>
                  !canMoveFolder(folders, moveTarget.folder.id, folderId)
              : undefined
          }
          onPick={handleMove}
          onCancel={() => setMoveTarget(null)}
        />
      )}

      {renameTarget && (
        <SaveNameOverlay
          initialTitle={targetName(renameTarget)}
          saving={renaming}
          heading={renameTarget.kind === "folder" ? "Rename folder" : "Rename"}
          placeholder={
            renameTarget.kind === "folder" ? "Folder name" : "Piece name"
          }
          cancelAccessibilityLabel="Cancel rename"
          confirmAccessibilityLabel={renaming ? "Renaming" : "Rename"}
          onCancel={() => {
            if (!renaming) {
              setRenameTarget(null);
            }
          }}
          onConfirm={(name) => void handleRenameConfirm(name)}
        />
      )}
    </View>
  );
}

// A title page is tall; a system is wide and short. Look a little way in for the first
// system-shaped strip, so the preview isn't a cover or a block of title text.
function previewStrip(score: SavedScore): SavedStrip | undefined {
  const early = score.strips.slice(0, 8);
  return (
    early.find(
      (strip) =>
        strip.height / strip.width >= 0.18 && strip.height / strip.width <= 0.5,
    ) ?? score.strips[0]
  );
}

// The start of a score's first system (clef, key and opening bars), so scores are
// easy to tell apart at a glance.
function ScorePreview({ score }: { score: SavedScore }) {
  const { colors, darkMode } = useTheme();
  const first = previewStrip(score);
  return (
    <View
      className="h-12 w-20 overflow-hidden rounded-md border"
      style={{ borderColor: colors.border, backgroundColor: colors.control }}
    >
      {first && (
        <MusicImage
          source={{ uri: (first.parts?.[0] ?? first).uri }}
          inverted={darkMode}
          contentFit="cover"
          contentPosition="left"
          recyclingKey={score.id}
          style={{ flex: 1 }}
        />
      )}
    </View>
  );
}
