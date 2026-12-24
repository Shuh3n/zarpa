import { afterEach, describe, expect, it, vi } from "vitest";
import { isMac } from "./platform";

describe("isMac", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", true],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36", false],
  ])("reads %s as Mac: %s", (userAgent, mac) => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(userAgent);
    expect(isMac()).toBe(mac);
  });
});
