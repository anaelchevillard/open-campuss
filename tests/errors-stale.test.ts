import { describe, expect, it } from "vitest";
import { isStaleDeployment } from "@/lib/errors/stale";

describe("isStaleDeployment", () => {
  it("reconnaît une action serveur disparue après une mise en ligne", () => {
    const error = Object.assign(new Error('Server Action "abc123" was not found on the server. Read more: https://nextjs.org/docs/messages/failed-to-find-server-action'), { name: "UnrecognizedActionError" });
    expect(isStaleDeployment(error)).toBe(true);
    expect(isStaleDeployment(new Error('Server Action "x" was not found on the server.'))).toBe(true);
  });

  it("reconnaît un morceau de JavaScript disparu", () => {
    expect(isStaleDeployment(Object.assign(new Error("boom"), { name: "ChunkLoadError" }))).toBe(true);
    expect(isStaleDeployment(new Error("Loading chunk 1izl8mzxerc0g failed."))).toBe(true);
    expect(isStaleDeployment(new TypeError("Failed to fetch dynamically imported module: https://campuss.fr/_next/static/chunks/a.js"))).toBe(true);
  });

  it("laisse passer les vraies erreurs", () => {
    expect(isStaleDeployment(new TypeError("undefined is not an object"))).toBe(false);
    expect(isStaleDeployment("NetworkError")).toBe(false);
    expect(isStaleDeployment(null)).toBe(false);
  });
});
