/**
 * Photos HEIC (iPhone) côté navigateur. Seul Safari sait les lire : ailleurs, createImageBitmap et <img> échouent.
 * `readableImage` rend donc un fichier que tout le site sait afficher et recadrer : décodé par le navigateur s'il en
 * est capable, sinon converti en JPEG par le serveur (/api/images/heic, même code que tout envoi d'image).
 * Le serveur revérifie de toute façon chaque image reçue (signature, taille, réencodage sans métadonnées).
 */

/** À ajouter aux attributs `accept` qui listent des types précis : sans cela, le sélecteur grise les photos HEIC. */
export const HEIC_ACCEPT = ".heic,.heif,image/heic,image/heif";
/** Même plafond que l'image d'origine des autres envois (image-crop.ts) */
export const MAX_HEIC_BYTES = 20 * 1024 * 1024;
const MAX_PIXELS = 50_000_000;
// Safari sur iPhone refuse les canvas de plus de 16,7 millions de pixels : 4096 de côté au plus
const NATIVE_MAX_SIDE = 4096;
const ENDPOINT = "/api/images/heic";

/** Le type annoncé, ou, quand le navigateur n'en donne pas (Chrome, Firefox), l'extension du nom. */
export function isHeicFile(file: { name: string; type: string }) {
  if (/^image\/hei[cf](-sequence)?$/i.test(file.type)) return true;
  return (file.type === "" || file.type === "application/octet-stream") && /\.hei[cf]$/i.test(file.name);
}

export const jpegName = (name: string) => `${name.replace(/\.hei[cf]$/i, "") || "photo"}.jpg`;

/** Safari : décodage local (orientation comprise), réduit pour tenir dans un canvas, en JPEG. Ailleurs : null. */
async function decodeHere(file: File): Promise<File | null> {
  if (typeof createImageBitmap !== "function") return null;
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!bitmap) return null;
  try {
    if (bitmap.width * bitmap.height > MAX_PIXELS) throw new Error("Image trop grande (plus de 50 millions de pixels).");
    const scale = Math.min(1, NATIVE_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    return blob ? new File([blob], jpegName(file.name), { type: "image/jpeg" }) : null;
  } finally {
    bitmap.close();
  }
}

async function convertOnServer(file: File): Promise<File> {
  const response = await fetch(ENDPOINT, { method: "POST", body: file }).catch(() => null);
  if (!response) throw new Error("Connexion perdue pendant la conversion de la photo. Réessaie.");
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? "Cette photo HEIC n’a pas pu être convertie.");
  }
  return new File([await response.blob()], jpegName(file.name), { type: "image/jpeg" });
}

/** Un fichier HEIC devient un JPEG lisible partout ; tout autre fichier repart tel quel. */
export async function readableImage(file: File): Promise<File> {
  if (!isHeicFile(file)) return file;
  if (file.size > MAX_HEIC_BYTES) throw new Error(`Photo trop lourde : ${Math.round(MAX_HEIC_BYTES / 1024 / 1024)} Mo au plus.`);
  if (file.size === 0) throw new Error("Ce fichier est vide.");
  return (await decodeHere(file)) ?? convertOnServer(file);
}
