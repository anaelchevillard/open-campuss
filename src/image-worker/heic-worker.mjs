// Décodage d'une photo HEIC (iPhone) en pixels bruts, dans un fil d'exécution à part (worker_threads), empaqueté
// par scripts/build-heic.mjs. Le décodeur est libheif compilé en WebAssembly (libheif-js, LGPL-3.0, décodeur HEVC
// libde265) : aucun binaire natif, rien à compiler pour Alpine. Un fil neuf par photo : le décodage ne bloque pas le
// serveur, et la mémoire WebAssembly (qui ne rétrécit jamais) est rendue quand le fil s'arrête.
// Seule l'image principale est décodée (rafale, Live Photo : les autres sont ignorées), avec sa rotation et son
// miroir (irot, imir) appliqués. Les métadonnées (EXIF, GPS, XMP) ne sont jamais lues : seuls les pixels repartent.
import { parentPort } from "node:worker_threads";
import factory from "libheif-js/libheif-wasm/libheif-bundle.mjs";

const fail = (error) => parentPort.postMessage({ error });

parentPort.once("message", async ({ input, maxPixels }) => {
  const lib = await factory();
  const context = lib.heif_context_alloc();
  let handle = null;
  let image = null;
  try {
    const read = lib.heif_context_read_from_memory(context, new Uint8Array(input));
    if (read.code !== lib.heif_error_code.heif_error_Ok) return fail("illisible");
    handle = lib.heif_js_context_get_primary_image_handle(context);
    if (!handle || handle.code) { handle = null; return fail("illisible"); }
    // Dimensions après rotation, lues dans l'en-tête : une image trop grande est refusée avant d'être décodée
    const width = lib.heif_image_handle_get_width(handle);
    const height = lib.heif_image_handle_get_height(handle);
    if (!(width > 0 && height > 0)) return fail("illisible");
    if (width * height > maxPixels) return fail("trop grande");
    const alpha = Boolean(lib.heif_image_handle_has_alpha_channel(handle));
    const channels = alpha ? 4 : 3;
    const chroma = alpha ? lib.heif_chroma.heif_chroma_interleaved_RGBA : lib.heif_chroma.heif_chroma_interleaved_RGB;
    image = await lib.heif_js_decode_image2(handle, lib.heif_colorspace.heif_colorspace_RGB, chroma);
    if (!image || image.code) { image = null; return fail("illisible"); }
    const plane = image.channels?.find((channel) => channel.id === lib.heif_channel.heif_channel_interleaved);
    if (!plane || plane.width !== width || plane.height !== height) return fail("illisible");
    // Le plan est une vue sur la mémoire WebAssembly : on recopie les lignes, sans le pas d'alignement
    const row = width * channels;
    const pixels = new Uint8Array(row * height);
    for (let y = 0; y < height; y++) pixels.set(plane.data.subarray(y * plane.stride, y * plane.stride + row), y * row);
    parentPort.postMessage({ width, height, channels, pixels }, [pixels.buffer]);
  } catch {
    fail("illisible");
  } finally {
    if (image?.image) lib.heif_image_release(image.image);
    if (handle) lib.heif_image_handle_release(handle);
    lib.heif_context_free(context);
  }
});
