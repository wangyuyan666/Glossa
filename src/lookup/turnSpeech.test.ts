import { describe, expect, it } from "vitest";

import { extractSpeakableEnglish, stripMarkdown } from "./turnSpeech";

describe("stripMarkdown", () => {
  it("strips markdown markers while preserving readable text", () => {
    const md = [
      "### 用法说明",
      "- **含义**：`improper conduct` 指不当行为",
      "1. [Example](https://example.com) sentence here.",
    ].join("\n");
    expect(stripMarkdown(md)).toBe(
      "用法说明\n含义：improper conduct 指不当行为\nExample sentence here.",
    );
  });
});

describe("extractSpeakableEnglish", () => {
  it("extracts plain English sentences", () => {
    expect(
      extractSpeakableEnglish(
        "The hospital investigated the doctor for improper conduct.",
      ),
    ).toBe("The hospital investigated the doctor for improper conduct.");
  });

  it("strips trailing parenthesized or newline Chinese translations", () => {
    expect(
      extractSpeakableEnglish(
        "The company took action against improper conduct. （公司对不当行为采取了行动。）",
      ),
    ).toBe("The company took action against improper conduct.");

    expect(
      extractSpeakableEnglish(
        "She was suspended for improper conduct.\n她因不当行为被停职。",
      ),
    ).toBe("She was suspended for improper conduct.");
  });

  it("ignores Chinese explanation bullets and very short fragments", () => {
    expect(
      extractSpeakableEnglish("含义：improper conduct 指不当行为，常用于正式场合。"),
    ).toBeNull();
    expect(extractSpeakableEnglish("Take on")).toBeNull();
  });
});
