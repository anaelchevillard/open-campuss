/**
 * Onglet ouvert avant une mise en ligne : ses actions serveur et ses morceaux de JavaScript n'existent plus sur le
 * nouveau serveur. Ce n'est pas un bogue, il suffit de recharger la page.
 */
export function isStaleDeployment(error: unknown): boolean {
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return name === "UnrecognizedActionError" || name === "ChunkLoadError"
    || /Server Action .* was not found on the server|failed-to-find-server-action|Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module/i.test(message);
}

export const STALE_TITLE = "Campuss vient d’être mis à jour";
export const STALE_TEXT = "Recharge la page pour continuer. Ta dernière action n’a pas été enregistrée.";
