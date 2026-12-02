import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { sniffInline } from "../src/lib/content-utils";
import { HEIC_ACCEPT, isHeicFile, jpegName } from "../src/lib/heic-client";
import { cleanImage, ImageRejected, nameForType } from "../src/lib/image-clean";

// Fixtures faites pour ces tests (scripts : heif-enc de libheif-tools, Alpine 3.22, encodeur x265) depuis une image
// 96 × 64 générée par sharp : moitié gauche rouge, moitié droite bleue, EXIF orientation 6 (rotation 90° horaire),
// marque « Essai », modèle « Fixture » et position GPS. heif-enc range l'orientation en irot et garde l'EXIF.
// rafale.heic : deux images, une verte 40 × 40 en premier, la photo ci-dessus en image principale (pitm = 2).
// geante.heic : photo.heic dont la boîte ispe annonce 10 000 × 6 000 pixels.
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const pixel = async (jpeg: Buffer, x: number, y: number) => {
  const { data, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return [data[i], data[i + 1], data[i + 2]];
};
const ftyp = (brand: string) => Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from(`ftyp${brand}`, "latin1"), Buffer.alloc(16)]);

describe("signature HEIC", () => {
  it("reconnaît une vraie photo HEIC à son contenu", () => {
    expect(sniffInline(fixture("photo.heic").subarray(0, 16))).toBe("image/heic");
    for (const brand of ["heic", "heix", "hevc", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]) expect(sniffInline(ftyp(brand).subarray(0, 16))).toBe("image/heic");
  });

  it("ne croit ni l'extension ni une autre marque ftyp", () => {
    // Un PNG nommé .heic reste un PNG ; une vidéo MP4 ou un audio M4A ne deviennent pas des images
    expect(sniffInline(fixture("page.png").subarray(0, 16))).toBe("image/png");
    expect(sniffInline(ftyp("isom").subarray(0, 16))).toBe("video/mp4");
    expect(sniffInline(ftyp("M4A ").subarray(0, 16))).toBe("audio/mp4");
    expect(sniffInline(ftyp("avif").subarray(0, 16))).toBe("video/mp4");
    expect(sniffInline(Buffer.from("heic heic heic heic"))).toBeNull();
  });

  it("refuse un faux HEIC : la bonne signature ne suffit pas", async () => {
    await expect(cleanImage(Buffer.concat([ftyp("heic"), Buffer.alloc(256, 7)]))).rejects.toBeInstanceOf(ImageRejected);
    // Fichier coupé en deux
    const photo = fixture("photo.heic");
    await expect(cleanImage(photo.subarray(0, photo.length / 2))).rejects.toBeInstanceOf(ImageRejected);
  });
});

describe("conversion HEIC", () => {
  it("devient un JPEG sans métadonnées, à la bonne orientation", async () => {
    const photo = fixture("photo.heic");
    expect(photo.includes("Essai")).toBe(true);
    const { buffer, inlineType } = await cleanImage(photo);
    expect(inlineType).toBe("image/jpeg");
    const meta = await sharp(buffer).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 64, 96]);
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect(buffer.includes("Essai")).toBe(false);
    expect(buffer.includes("Fixture")).toBe(false);
    // Rotation 90° horaire : la moitié gauche (rouge) passe en haut, la droite (bleue) en bas
    const [r1, , b1] = await pixel(buffer, 32, 10);
    const [r2, , b2] = await pixel(buffer, 32, 85);
    expect(r1).toBeGreaterThan(180);
    expect(b1).toBeLessThan(60);
    expect(b2).toBeGreaterThan(180);
    expect(r2).toBeLessThan(60);
  });

  it("garde l'image principale d'une rafale", async () => {
    const { buffer } = await cleanImage(fixture("rafale.heic"));
    const meta = await sharp(buffer).metadata();
    expect([meta.width, meta.height]).toEqual([64, 96]);
  });

  it("suit les options de l'appelant (photo de profil en JPEG réduit)", async () => {
    const { buffer, inlineType } = await cleanImage(fixture("photo.heic"), { format: "jpeg", maxSide: 48 });
    const meta = await sharp(buffer).metadata();
    expect([inlineType, meta.width, meta.height]).toEqual(["image/jpeg", 32, 48]);
  });

  it("refuse une image de plus de 50 millions de pixels avant de la décoder", async () => {
    await expect(cleanImage(fixture("geante.heic"))).rejects.toBeInstanceOf(ImageRejected);
  });

  it("traite plusieurs envois l'un après l'autre", async () => {
    const results = await Promise.all([cleanImage(fixture("photo.heic")), cleanImage(fixture("rafale.heic")), cleanImage(fixture("photo.heic"))]);
    expect(results.map((r) => r.inlineType)).toEqual(["image/jpeg", "image/jpeg", "image/jpeg"]);
  });
});

describe("noms et choix de fichier", () => {
  it("renomme le HEIC converti en .jpg", () => {
    expect(nameForType("IMG_0042.HEIC", "image/jpeg")).toBe("IMG_0042.jpg");
    expect(nameForType("tableau.heif", "image/jpeg")).toBe("tableau.jpg");
    expect(jpegName("IMG_0042.HEIC")).toBe("IMG_0042.jpg");
    expect(jpegName("photo")).toBe("photo.jpg");
  });

  it("reconnaît un HEIC au type ou, type vide, à l'extension", () => {
    expect(isHeicFile({ name: "a.jpg", type: "image/heic" })).toBe(true);
    expect(isHeicFile({ name: "a", type: "image/heif" })).toBe(true);
    expect(isHeicFile({ name: "IMG_1.HEIC", type: "" })).toBe(true);
    expect(isHeicFile({ name: "IMG_1.heif", type: "application/octet-stream" })).toBe(true);
    expect(isHeicFile({ name: "photo.jpg", type: "image/jpeg" })).toBe(false);
    expect(isHeicFile({ name: "notes.pdf", type: "application/pdf" })).toBe(false);
    expect(HEIC_ACCEPT).toBe(".heic,.heif,image/heic,image/heif");
  });
});
