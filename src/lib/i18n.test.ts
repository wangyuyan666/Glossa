import { describe, expect, it } from "vitest";

import { resolveLocale } from "./i18n";

describe("resolveLocale", () => {
  it("honors explicit zh and en choices regardless of system language", () => {
    expect(resolveLocale("zh", "en-US")).toBe("zh");
    expect(resolveLocale("en", "zh-CN")).toBe("en");
  });

  it("follows system language when set to system", () => {
    expect(resolveLocale("system", "zh-CN")).toBe("zh");
    expect(resolveLocale("system", "zh-Hans-CN")).toBe("zh");
    expect(resolveLocale("system", "zh-TW")).toBe("zh");
    expect(resolveLocale("system", "en-US")).toBe("en");
    expect(resolveLocale("system", "ja-JP")).toBe("en");
  });
});
