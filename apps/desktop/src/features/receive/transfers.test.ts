import { describe, expect, it } from "vitest";
import { applyTransferEvent, withoutFinished, type Transfer } from "./transfers";

const progress = (name: string, received: number, size = 100) =>
  ({ type: "progress", name, size, received }) as const;

describe("applyTransferEvent", () => {
  it("adds a new transfer at the top", () => {
    let list: Transfer[] = [];
    list = applyTransferEvent(list, progress("a.jpg", 10));
    list = applyTransferEvent(list, progress("b.jpg", 20));
    expect(list.map((t) => [t.name, t.received, t.status])).toEqual([
      ["b.jpg", 20, "active"],
      ["a.jpg", 10, "active"],
    ]);
  });

  it("updates a transfer in place and never moves progress backwards", () => {
    let list = applyTransferEvent([], progress("a.jpg", 50));
    list = applyTransferEvent(list, progress("b.jpg", 1));
    list = applyTransferEvent(list, progress("a.jpg", 40));
    list = applyTransferEvent(list, progress("a.jpg", 70));
    expect(list.map((t) => [t.name, t.received])).toEqual([
      ["b.jpg", 1],
      ["a.jpg", 70],
    ]);
  });

  it("marks a transfer done with where it was saved", () => {
    let list = applyTransferEvent([], progress("a.jpg", 100));
    list = applyTransferEvent(list, {
      type: "completed",
      name: "a.jpg",
      size: 100,
      path: "C:\\Zarpa\\a (1).jpg",
    });
    expect(list).toEqual([
      {
        key: "a.jpg:100",
        name: "a.jpg",
        size: 100,
        received: 100,
        status: "done",
        path: "C:\\Zarpa\\a (1).jpg",
      },
    ]);
  });

  it("tells apart files with the same name and different sizes", () => {
    let list = applyTransferEvent([], progress("a.jpg", 5, 10));
    list = applyTransferEvent(list, progress("a.jpg", 5, 20));
    expect(list).toHaveLength(2);
  });

  it("keeps only the latest transfers", () => {
    let list: Transfer[] = [];
    for (let i = 0; i < 60; i++) list = applyTransferEvent(list, progress(`f${i}`, 1));
    expect(list).toHaveLength(50);
    expect(list[0].name).toBe("f59");
  });

  it("starts over when a finished file is sent again", () => {
    let list = applyTransferEvent([], progress("a.jpg", 100));
    list = applyTransferEvent(list, {
      type: "completed",
      name: "a.jpg",
      size: 100,
      path: "C:\\a.jpg",
    });
    list = applyTransferEvent(list, progress("a.jpg", 30));
    expect(list).toEqual([
      { key: "a.jpg:100", name: "a.jpg", size: 100, received: 30, status: "active" },
    ]);
  });

  it("drops finished transfers and keeps the rest", () => {
    let list = applyTransferEvent([], progress("a.jpg", 100));
    list = applyTransferEvent(list, {
      type: "completed",
      name: "a.jpg",
      size: 100,
      path: "C:\\a.jpg",
    });
    list = applyTransferEvent(list, progress("b.jpg", 10));
    expect(withoutFinished(list).map((t) => t.name)).toEqual(["b.jpg"]);
  });
});
