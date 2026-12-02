import { headers } from "next/headers";

type Node = Record<string, unknown>;

/**
 * Plusieurs nœuds deviennent un seul objet `{ "@context", "@graph" }` : un tableau en racine est du JSON-LD valide,
 * mais des lecteurs (Safari, extensions) lisent `data["@context"]` directement et plantent dessus.
 */
export function jsonLdDocument(data: Node | Node[]): Node {
  if (!Array.isArray(data)) return data;
  const graph = data.map((node) => Object.fromEntries(Object.entries(node).filter(([key]) => key !== "@context")));
  return { "@context": "https://schema.org", "@graph": graph };
}

/** Données structurées sous le nonce de la page (CSP stricte) ; « < » échappé pour ne jamais fermer la balise. */
export async function JsonLd({ data }: { data: Node | Node[] }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLdDocument(data)).replace(/</g, "\\u003c") }} />;
}
