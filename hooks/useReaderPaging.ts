import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  PanResponder,
  useWindowDimensions,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from "react-native";

import {
  chunkStrips,
  clampVisibleCount,
  columnContainingStrip,
  stripSlotHeight,
  type ReaderStrip,
} from "../lib/corrections";
import { bookmarkBreaks, type Bookmark } from "../lib/bookmarks";

const CHROME_SWIPE_THRESHOLD = 36;
const SWIPE_BACK_THRESHOLD = 36;

type ReaderLayoutSnapshot = {
  width: number;
  height: number;
  // The system at the top of the screen, kept on screen across a rotation.
  firstStripIndex: number;
  // Where bookmarks force a new column; adding or removing one re-forms the columns.
  breaksKey: string;
};

type ReaderPagingOptions = {
  strips: ReaderStrip[];
  // Each bookmark starts on a fresh column.
  bookmarks: Bookmark[];
  portraitVisibleCount: number;
  landscapeVisibleCount: number;
  setPortraitVisibleCount: Dispatch<SetStateAction<number>>;
  setLandscapeVisibleCount: Dispatch<SetStateAction<number>>;
  overlayOpen: boolean;
  setChromeVisible: Dispatch<SetStateAction<boolean>>;
  bumpBar: () => void;
};

/**
 * Which column of systems is on screen, and the taps, swipes and rotation
 * handling that move between columns.
 */
export function useReaderPaging({
  strips,
  bookmarks,
  portraitVisibleCount,
  landscapeVisibleCount,
  setPortraitVisibleCount,
  setLandscapeVisibleCount,
  overlayOpen,
  setChromeVisible,
  bumpBar,
}: ReaderPagingOptions) {
  const { width: viewportWidth, height: viewportHeight } =
    useWindowDimensions();
  const isLandscape = viewportWidth > viewportHeight;
  const [readerHeight, setReaderHeight] = useState(0);
  const [columnIndex, setColumnIndex] = useState(0);
  const readerLayoutRef = useRef<ReaderLayoutSnapshot>({
    width: viewportWidth,
    height: viewportHeight,
    firstStripIndex: 0,
    breaksKey: "",
  });

  const activeVisibleCount = isLandscape
    ? landscapeVisibleCount
    : portraitVisibleCount;

  const breaks = useMemo(
    () => bookmarkBreaks(strips, bookmarks),
    [bookmarks, strips],
  );
  const columns = useMemo(
    () => chunkStrips(strips, activeVisibleCount, breaks),
    [activeVisibleCount, breaks, strips],
  );
  const clampedColumnIndex =
    columns.length > 0 ? Math.min(columnIndex, columns.length - 1) : 0;
  const preloadedColumns = useMemo(() => {
    if (columns.length === 0) {
      return [];
    }

    const indices = new Set<number>();
    for (const offset of [-1, 0, 1]) {
      const index = clampedColumnIndex + offset;
      if (index >= 0 && index < columns.length) {
        indices.add(index);
      }
    }

    return [...indices]
      .sort((a, b) => a - b)
      .map((index) => ({
        index,
        column: columns[index],
        isActive: index === clampedColumnIndex,
      }));
  }, [clampedColumnIndex, columns]);
  const firstStripIndex = columns[clampedColumnIndex]?.startIndex ?? 0;
  // Separators overlay the strip boundaries, so they take no layout space.
  const slotHeight = stripSlotHeight(readerHeight, activeVisibleCount);

  // The pan responder is created once, so it reads these through refs.
  const overlayOpenRef = useRef(overlayOpen);
  overlayOpenRef.current = overlayOpen;
  const columnCountRef = useRef(columns.length);
  columnCountRef.current = columns.length;

  const goToNextColumn = useCallback(() => {
    setColumnIndex((current) =>
      Math.min(current + 1, Math.max(columnCountRef.current - 1, 0)),
    );
  }, []);

  const goToPreviousColumn = useCallback(() => {
    setColumnIndex((current) => Math.max(current - 1, 0));
  }, []);

  // Taps turn pages: the left third goes back, the rest forward.
  const handleReaderPress = useCallback(
    (event: GestureResponderEvent) => {
      bumpBar();
      const tapX = event.nativeEvent.locationX;
      if (tapX < viewportWidth / 3) {
        goToPreviousColumn();
        return;
      }
      goToNextColumn();
    },
    [bumpBar, goToNextColumn, goToPreviousColumn, viewportWidth],
  );

  const goToPreviousColumnRef = useRef(goToPreviousColumn);
  goToPreviousColumnRef.current = goToPreviousColumn;

  // A vertical swipe toggles the bar; a swipe to the right goes back a page.
  const readerPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gestureState) => {
        if (overlayOpenRef.current) {
          return false;
        }
        const { dx, dy } = gestureState;
        const absDx = Math.abs(dx);
        const absDy = Math.abs(dy);
        if (absDy >= CHROME_SWIPE_THRESHOLD && absDy > absDx) {
          return true;
        }
        if (dx >= SWIPE_BACK_THRESHOLD && absDx > absDy) {
          return true;
        }
        return false;
      },
      onPanResponderTerminationRequest: () => true,
      onPanResponderRelease: (_, gestureState) => {
        if (overlayOpenRef.current) {
          return;
        }
        const { dx, dy } = gestureState;
        const absDx = Math.abs(dx);
        const absDy = Math.abs(dy);
        if (absDy >= CHROME_SWIPE_THRESHOLD && absDy > absDx) {
          setChromeVisible((visible) => !visible);
          return;
        }
        if (dx >= SWIPE_BACK_THRESHOLD && absDx > absDy) {
          goToPreviousColumnRef.current();
        }
      },
    }),
  ).current;

  // When the columns are re-formed by a rotation or by adding or removing a bookmark,
  // keep the system that was at the top of the screen visible.
  const breaksKey = breaks.join(",");
  useEffect(() => {
    const previous = readerLayoutRef.current;
    const sizeChanged =
      previous.width !== viewportWidth || previous.height !== viewportHeight;
    const breaksChanged = previous.breaksKey !== breaksKey;

    let shownColumn = Math.min(columnIndex, Math.max(columns.length - 1, 0));
    if (
      strips.length > 0 &&
      ((sizeChanged && previous.width > 0) || breaksChanged)
    ) {
      shownColumn = columnContainingStrip(columns, previous.firstStripIndex);
      setColumnIndex(shownColumn);
    }

    readerLayoutRef.current = {
      width: viewportWidth,
      height: viewportHeight,
      firstStripIndex: columns[shownColumn]?.startIndex ?? 0,
      breaksKey,
    };
  }, [
    breaksKey,
    columnIndex,
    columns,
    strips.length,
    viewportHeight,
    viewportWidth,
  ]);

  // Keep the column in range. This runs right after the rotation effect above,
  // in the same commit, so it must clamp the index that effect just set rather
  // than this render's (pre-rotation) value; otherwise turning back to portrait
  // clamps the old landscape index to the last page.
  useEffect(() => {
    setColumnIndex((current) =>
      columns.length === 0 ? 0 : Math.min(current, columns.length - 1),
    );
  }, [columnIndex, columns.length]);

  const handleReaderLayout = useCallback((event: LayoutChangeEvent) => {
    setReaderHeight(event.nativeEvent.layout.height);
  }, []);

  // Changing how many systems show per column keeps the top system on screen.
  const changeVisibleCount = useCallback(
    (delta: number) => {
      const nextCount = clampVisibleCount(activeVisibleCount + delta);
      if (nextCount === activeVisibleCount) {
        return;
      }
      if (isLandscape) {
        setLandscapeVisibleCount(nextCount);
      } else {
        setPortraitVisibleCount(nextCount);
      }
      const nextColumns = chunkStrips(strips, nextCount, breaks);
      setColumnIndex(columnContainingStrip(nextColumns, firstStripIndex));
    },
    [
      activeVisibleCount,
      breaks,
      firstStripIndex,
      isLandscape,
      setLandscapeVisibleCount,
      setPortraitVisibleCount,
      strips,
    ],
  );
  const decreaseVisibleCount = useCallback(
    () => changeVisibleCount(-1),
    [changeVisibleCount],
  );
  const increaseVisibleCount = useCallback(
    () => changeVisibleCount(1),
    [changeVisibleCount],
  );

  const jumpToStrip = useCallback(
    (stripIndex: number) =>
      setColumnIndex(columnContainingStrip(columns, stripIndex)),
    [columns],
  );

  return {
    activeVisibleCount,
    preloadedColumns,
    readerHeight,
    slotHeight,
    firstStripIndex,
    setColumnIndex,
    jumpToStrip,
    handleReaderLayout,
    handleReaderPress,
    goToNextColumn,
    goToPreviousColumn,
    panHandlers: readerPanResponder.panHandlers,
    decreaseVisibleCount,
    increaseVisibleCount,
  };
}
