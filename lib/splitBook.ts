import { orderedBookmarks, type Bookmark } from "./bookmarks";
import { stripPagePosition, type ReaderStrip } from "./corrections";

export type BookPiece = {
  title: string;
  strips: ReaderStrip[];
  garbage: ReaderStrip[];
};

// Titles the import picker gives bookmarks nobody has renamed.
const DEFAULT_BOOKMARK_TITLE = /^Bookmark \d+$/;

function comparePosition(
  a: { pageIndex: number; y0: number },
  b: { pageIndex: number; y0: number }
): number {
  return a.pageIndex !== b.pageIndex ? a.pageIndex - b.pageIndex : a.y0 - b.y0;
}

/**
 * Cuts a book into one piece per bookmark, for saving each as its own score.
 * Systems before the first bookmark become a piece of their own. A removed
 * system goes with the piece whose pages it was removed from. Pieces keep their
 * bookmark's title; unrenamed bookmarks get "<book> – Part n".
 */
export function bookPieces(
  bookTitle: string,
  strips: ReaderStrip[],
  garbage: ReaderStrip[],
  bookmarks: Bookmark[]
): BookPiece[] {
  const marks = orderedBookmarks(strips, bookmarks);
  const starts: { startIndex: number; title: string | null }[] = marks.map(({ bookmark, startIndex }) => ({
    startIndex,
    title: DEFAULT_BOOKMARK_TITLE.test(bookmark.title.trim()) ? null : bookmark.title.trim() || null,
  }));
  if (starts.length === 0 || starts[0].startIndex > 0) {
    starts.unshift({ startIndex: 0, title: null });
  }

  const pieces = starts.map(({ startIndex, title }, i): BookPiece => {
    const end = i + 1 < starts.length ? starts[i + 1].startIndex : strips.length;
    return {
      title: title ?? `${bookTitle} – Part ${i + 1}`,
      strips: strips.slice(startIndex, end),
      garbage: [],
    };
  });

  const firstPositions = pieces.map((piece) => stripPagePosition(piece.strips[0]));
  for (const removed of garbage) {
    const position = stripPagePosition(removed);
    let owner = 0;
    for (let i = 1; i < pieces.length; i++) {
      if (comparePosition(position, firstPositions[i]) >= 0) {
        owner = i;
      }
    }
    pieces[owner].garbage.push(removed);
  }

  return pieces.filter((piece) => piece.strips.length > 0);
}
