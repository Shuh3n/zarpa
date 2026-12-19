import { describe, expect, it } from "vitest";
import { applySendEvent, parseAddress, type SendEvent, type SendJob } from "./send";

describe("parseAddress", () => {
  it("defaults to port 8000", () => {
    expect(parseAddress(" 10.0.0.4 ")).toEqual({ address: "10.0.0.4", port: 8000 });
  });
  it("reads host:port and bracketed or bare IPv6", () => {
    expect(parseAddress("pc:9000")).toEqual({ address: "pc", port: 9000 });
    expect(parseAddress("[fd00::1]:9000")).toEqual({ address: "fd00::1", port: 9000 });
    expect(parseAddress("fd00::1")).toEqual({ address: "fd00::1", port: 8000 });
  });
  it("rejects empty text and bad ports", () => {
    expect(parseAddress("")).toBeNull();
    expect(parseAddress("pc:abc")).toBeNull();
    expect(parseAddress("pc:70000")).toBeNull();
    expect(parseAddress(":8000")).toBeNull();
  });
});

describe("applySendEvent", () => {
  const file = (over: Partial<SendEvent>): SendEvent => ({
    jobId: "j",
    file: "a.txt",
    index: 0,
    total: 2,
    sent: 0,
    size: 10,
    state: "sending",
    ...over,
  });

  it("creates a job from its first event and moves progress forward", () => {
    let jobs: SendJob[] = [];
    jobs = applySendEvent(jobs, file({ sent: 6 }));
    jobs = applySendEvent(jobs, file({ sent: 3 }));
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ position: 1, total: 2, sent: 6, state: "running" });
  });

  it("restarts progress on the next file and records failures", () => {
    let jobs = applySendEvent([], file({ sent: 10, state: "done" }));
    jobs = applySendEvent(jobs, file({ file: "b.txt", index: 1, sent: 0 }));
    expect(jobs[0]).toMatchObject({ file: "b.txt", position: 2, sent: 0 });
    jobs = applySendEvent(
      jobs,
      file({ file: "b.txt", index: 1, state: "failed", error: { kind: "diskFull" } }),
    );
    expect(jobs[0].failures).toEqual([{ file: "b.txt", error: { kind: "diskFull" } }]);
  });

  it("pauses a job and runs it again when it sends again", () => {
    let jobs = applySendEvent([], file({ sent: 4 }));
    jobs = applySendEvent(jobs, { jobId: "j", state: "paused" });
    expect(jobs[0]).toMatchObject({ state: "paused", sent: 4, fileState: "sending" });
    jobs = applySendEvent(jobs, file({ sent: 4 }));
    expect(jobs[0].state).toBe("running");
    jobs = applySendEvent(jobs, { jobId: "j", state: "cancelled" });
    expect(jobs[0].state).toBe("cancelled");
  });

  it("ends the job on the closing event", () => {
    const jobs = applySendEvent(applySendEvent([], file({})), { jobId: "j", state: "finished" });
    expect(jobs[0].state).toBe("finished");
  });
});
