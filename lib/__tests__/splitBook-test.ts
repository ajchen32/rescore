import { bookmarkAnchor, type Bookmark } from "../bookmarks";
import type { ReaderStrip } from "../corrections";
import { bookPieces } from "../splitBook";

function strip(id: string, pageIndex: number, y0: number): ReaderStrip {
  return { id, uri: `file:///${id}.png`, width: 1000, height: 200, pageIndex, x0: 100, y0 };
}

function bookmark(title: string, startStrip: ReaderStrip): Bookmark {
  return { id: `b-${title}`, title, start: bookmarkAnchor(startStrip) };
}

// Page 0: a b c, page 1: d e, page 2: f
const [a, b, c, d, e, f] = [
  strip("a", 0, 0),
  strip("b", 0, 300),
  strip("c", 0, 600),
  strip("d", 1, 0),
  strip("e", 1, 300),
  strip("f", 2, 0),
];
const strips = [a, b, c, d, e, f];

const ids = (list: ReaderStrip[]) => list.map((s) => s.id);

describe("bookPieces", () => {
  it("makes one piece per bookmark, named after it", () => {
    const pieces = bookPieces("Book", strips, [], [bookmark("Waltz", a), bookmark("Nocturne", d)]);
    expect(pieces.map((p) => p.title)).toEqual(["Waltz", "Nocturne"]);
    expect(pieces.map((p) => ids(p.strips))).toEqual([["a", "b", "c"], ["d", "e", "f"]]);
  });

  it("keeps systems before the first bookmark as their own piece", () => {
    const pieces = bookPieces("Book", strips, [], [bookmark("Waltz", c), bookmark("Nocturne", f)]);
    expect(pieces.map((p) => p.title)).toEqual(["Book – Part 1", "Waltz", "Nocturne"]);
    expect(pieces.map((p) => ids(p.strips))).toEqual([["a", "b"], ["c", "d", "e"], ["f"]]);
  });

  it("numbers pieces whose bookmarks were never renamed", () => {
    const pieces = bookPieces("Book", strips, [], [bookmark("Bookmark 1", a), bookmark("Bookmark 2", d)]);
    expect(pieces.map((p) => p.title)).toEqual(["Book – Part 1", "Book – Part 2"]);
  });

  it("sends removed systems to the piece they were removed from", () => {
    const removedTitle = strip("title", 0, 0);
    const removedFooter = strip("footer", 1, 900);
    const removedLast = strip("credits", 2, 500);
    const pieces = bookPieces(
      "Book",
      [b, c, d, e, f],
      [removedTitle, removedFooter, removedLast],
      [bookmark("Waltz", b), bookmark("Nocturne", d), bookmark("Etude", f)]
    );
    expect(pieces.map((p) => ids(p.garbage))).toEqual([["title"], ["footer"], ["credits"]]);
  });

  it("returns the whole book as one piece without bookmarks", () => {
    const pieces = bookPieces("Book", strips, [], []);
    expect(pieces).toHaveLength(1);
    expect(ids(pieces[0].strips)).toEqual(ids(strips));
  });
});
