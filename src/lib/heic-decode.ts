import "server-only";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";

// Une photo d'iPhone se décode en une à trois secondes ; au-delà, le fil est arrêté
const TIMEOUT_MS = 30_000;

/** Fil empaqueté par scripts/build-heic.mjs (image Docker), sinon la source, qui lit libheif-js dans node_modules (dev, tests). */
const workerPath = () => {
  const built = join(process.cwd(), "heic-worker.mjs");
  return existsSync(built) ? built : join(process.cwd(), "src", "image-worker", "heic-worker.mjs");
};

export type RawImage = { pixels: Buffer; width: number; height: number; channels: 3 | 4 };
export class HeicError extends Error {}

type Reply = { error?: string; pixels?: Uint8Array; width?: number; height?: number; channels?: 3 | 4 };

/**
 * Décode l'image principale d'un HEIC en pixels bruts (orientation appliquée, aucune métadonnée).
 * L'appelant garantit une seule image à la fois (file de image-clean.ts) et vérifie la signature avant.
 */
export function decodeHeic(input: Buffer, maxPixels: number): Promise<RawImage> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(workerPath(), { resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 32 } });
    let settled = false;
    const finish = (outcome: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      outcome();
    };
    const timer = setTimeout(() => finish(() => reject(new HeicError("décodage HEIC trop long"))), TIMEOUT_MS);
    worker.once("message", (reply: Reply) => finish(() => {
      if (reply.error || !reply.pixels || !reply.width || !reply.height || !reply.channels) return reject(new HeicError(`HEIC ${reply.error ?? "illisible"}`));
      resolve({ pixels: Buffer.from(reply.pixels.buffer, reply.pixels.byteOffset, reply.pixels.byteLength), width: reply.width, height: reply.height, channels: reply.channels });
    }));
    worker.once("error", (error) => finish(() => reject(new HeicError(`décodeur HEIC : ${error.message}`))));
    worker.once("exit", () => finish(() => reject(new HeicError("décodeur HEIC arrêté"))));
    // Copie transférée : le fil reçoit ses propres octets, le tampon de l'appelant reste intact
    const copy = new Uint8Array(input);
    worker.postMessage({ input: copy.buffer, maxPixels }, [copy.buffer]);
  });
}
