import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { proxy } from "@/proxy";

describe("proxy : refus lisibles par une action serveur", () => {
  it("répond en text/plain exact, pour que Next affiche la raison au lieu d'une erreur générique", async () => {
    // Arrange
    vi.stubEnv("BASE_URL", "https://campuss.fr");
    const request = new NextRequest("https://campuss.fr/matieres/2", {
      method: "POST",
      headers: { origin: "https://ailleurs.example", "next-action": "x", "content-length": "2" },
      body: "[]",
    });

    // Act
    const response = proxy(request);

    // Assert
    expect(response.status).toBe(403);
    expect(response.headers.get("content-type")).toBe("text/plain");
    expect(await response.text()).toBe("Origine refusée");
  });
});
