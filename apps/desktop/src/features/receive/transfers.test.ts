import { describe, expect, it } from "vitest";
import {
  STALL_MS,
  applyTransferEvent as applyAt,
  connectionState,
  markCancelled,
  withoutFinished,
  type Transfer,
  type TransferEvent,
} from "./transfers";

/** Every event at time 0, so whole transfers can be compared. */
const applyTransferEvent = (list: Transfer[], event: TransferEvent) => applyAt(list, event, 0);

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
        updatedAt: 0,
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
      { key: "a.jpg:100", name: "a.jpg", size: 100, received: 30, status: "active", updatedAt: 0 },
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

const pixel = { id: "dev1", name: "Pixel" };

describe("senders and cancellation", () => {
  it("remembers who sends a file", () => {
    const list = applyTransferEvent([], { ...progress("a.jpg", 10), from: pixel });
    expect(list[0].from).toEqual(pixel);
  });

  it("marks a transfer cancelled when the server says so", () => {
    let list = applyTransferEvent([], { ...progress("a.jpg", 10), from: pixel });
    list = applyTransferEvent(list, { type: "cancelled", name: "a.jpg", size: 100 });
    expect(list.map((t) => [t.status, t.received, t.from])).toEqual([["cancelled", 10, pixel]]);
  });

  it("starts over when a cancelled file is sent again", () => {
    let list = applyTransferEvent([], progress("a.jpg", 10));
    list = applyTransferEvent(list, { type: "cancelled", name: "a.jpg", size: 100 });
    list = applyTransferEvent(list, progress("a.jpg", 5));
    expect(list.map((t) => [t.status, t.received])).toEqual([["active", 5]]);
  });

  it("cancels only the unfinished transfers that match", () => {
    let list = applyTransferEvent([], { ...progress("a.jpg", 10), from: pixel });
    list = applyTransferEvent(list, progress("b.jpg", 10));
    list = applyTransferEvent(list, { ...progress("c.jpg", 100), from: pixel });
    list = applyTransferEvent(list, {
      type: "completed",
      name: "c.jpg",
      size: 100,
      path: "C:\\c.jpg",
      from: pixel,
    });
    list = markCancelled(list, (t) => t.from?.id === "dev1");
    expect(list.map((t) => [t.name, t.status])).toEqual([
      ["c.jpg", "done"],
      ["b.jpg", "active"],
      ["a.jpg", "cancelled"],
    ]);
  });

  it("clears cancelled transfers with the finished ones", () => {
    let list = applyTransferEvent([], progress("a.jpg", 10));
    list = applyTransferEvent(list, { type: "cancelled", name: "a.jpg", size: 100 });
    list = applyTransferEvent(list, progress("b.jpg", 10));
    expect(withoutFinished(list).map((t) => t.name)).toEqual(["b.jpg"]);
  });
});

describe("connectionState", () => {
  const online = new Set(["dev1"]);
  const at = (event: TransferEvent, time: number) => applyAt([], event, time)[0];

  it("is receiving while bytes keep arriving", () => {
    const t = at({ ...progress("a", 10), from: pixel }, 1000);
    expect(connectionState(t, online, 1000 + STALL_MS)).toBe("receiving");
  });

  it("is paused when the sender paused it, even after its page closed", () => {
    let list = applyAt([], { ...progress("a", 10), from: pixel }, 1000);
    list = applyAt(list, { type: "paused", name: "a", size: 100, from: pixel }, 1500);
    expect(list[0].received).toBe(10);
    expect(list[0].status).toBe("active");
    expect(connectionState(list[0], new Set(), 1500 + 10 * STALL_MS)).toBe("paused");
  });

  it("is receiving again once bytes arrive after a pause", () => {
    let list = applyAt([], { ...progress("a", 10), from: pixel }, 1000);
    list = applyAt(list, { type: "paused", name: "a", size: 100, from: pixel }, 1500);
    list = applyAt(list, { ...progress("a", 20), from: pixel }, 2000);
    expect(list[0].paused).toBeUndefined();
    expect(connectionState(list[0], online, 2000)).toBe("receiving");
  });

  it("is no signal when bytes stop arriving", () => {
    const t = at({ ...progress("a", 10), from: pixel }, 1000);
    expect(connectionState(t, online, 1001 + STALL_MS)).toBe("noSignal");
  });

  it("is disconnected when the sender closed the page", () => {
    const t = at({ ...progress("a", 10), from: pixel }, 1000);
    expect(connectionState(t, new Set(), 1000)).toBe("disconnected");
  });

  it("ignores presence when no PIN names the sender", () => {
    const t = at(progress("a", 10), 1000);
    expect(connectionState(t, new Set(), 1000)).toBe("receiving");
  });

  it("reports done and cancelled as they are", () => {
    const done = at({ type: "completed", name: "a", size: 1, path: "C:\\a", from: pixel }, 0);
    const cancelled = at({ type: "cancelled", name: "a", size: 1, from: pixel }, 0);
    expect(connectionState(done, new Set(), 0)).toBe("done");
    expect(connectionState(cancelled, new Set(), 0)).toBe("cancelled");
  });
});
