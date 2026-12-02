import { apiMember } from "@/lib/auth";
import { sniffInline } from "@/lib/content-utils";
import { json } from "@/lib/http";
import { cleanImage, ImageRejected } from "@/lib/image-clean";
import { rateHit, rateLimited } from "@/lib/security";

// Même plafond que l'image d'origine choisie dans le navigateur (image-crop.ts, heic-client.ts)
const MAX_HEIC = 20 * 1024 * 1024;

/**
 * Photo HEIC choisie dans un navigateur qui ne sait pas la lire (Chrome, Firefox) : rendue en JPEG, sans métadonnées,
 * par le même code que tout envoi d'image (file d'une image à la fois, 50 Mpx au plus). Rien n'est gardé ici :
 * le JPEG repart au navigateur, qui le recadre ou l'envoie ensuite par le chemin habituel, où il est revérifié.
 */
export async function POST(request: Request) {
  const user = await apiMember();
  if (!user) return json({ error: "Accès refusé" }, 403);
  const key = `heic:${user.id}`;
  if (await rateLimited(key, 60, 60)) return json({ error: "Trop de photos converties. Réessaie plus tard." }, 429);
  if (Number(request.headers.get("content-length")) > MAX_HEIC) return json({ error: "Photo trop lourde (20 Mo maximum)." }, 413);
  const received = Buffer.from(await request.arrayBuffer());
  if (received.length > MAX_HEIC) return json({ error: "Photo trop lourde (20 Mo maximum)." }, 413);
  if (sniffInline(received.subarray(0, 16)) !== "image/heic") return json({ error: "Ce fichier n’est pas une photo HEIC." }, 415);
  await rateHit(key);
  try {
    const { buffer } = await cleanImage(received, { format: "jpeg" });
    return new Response(new Uint8Array(buffer), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    if (error instanceof ImageRejected) return json({ error: error.message }, 415);
    throw error;
  }
}
