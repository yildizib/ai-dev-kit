import { afterEach, describe, expect, it } from "vitest";
import { setLang, t } from "../src/i18n.js";

describe("i18n", () => {
  afterEach(() => setLang("en"));

  it("answers in English by default", () => {
    setLang("en");
    expect(t("action.cancelled")).toBe("Cancelled.");
    expect(t("profile.saved", { id: 2, name: "demo" })).toBe("#2 · demo saved");
  });

  it("answers in Turkish when selected", () => {
    setLang("tr");
    expect(t("action.cancelled")).toBe("İptal edildi.");
    expect(t("profile.saved", { id: 2, name: "demo" })).toBe(
      "#2 · demo kaydedildi",
    );
  });

  it("ignores unknown languages and returns the key for unknown messages", () => {
    setLang("xx");
    expect(t("action.cancelled")).toBe("Cancelled.");
    expect(t("no.such.key" as never)).toBe("no.such.key");
  });
});
