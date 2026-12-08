import { describe, expect, test } from "vitest";
import { privacyEmbedUrl } from "@/lib/youtube";

describe("privacyEmbedUrl", () => {
  test("moves YouTube embeds to the no-cookie address, keeping the rest", () => {
    expect(privacyEmbedUrl("https://www.youtube.com/embed/live_stream?html5=1&channel=UCabc"))
      .toBe("https://www.youtube-nocookie.com/embed/live_stream?html5=1&channel=UCabc");
    expect(privacyEmbedUrl("https://youtube.com/embed/abc123")).toBe("https://www.youtube-nocookie.com/embed/abc123");
  });

  test("leaves other addresses alone", () => {
    for (const url of ["https://www.youtube-nocookie.com/embed/x", "https://vimeo.com/123", "https://www.youtube.com/watch?v=x"]) {
      expect(privacyEmbedUrl(url)).toBe(url);
    }
  });
});
