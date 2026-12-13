// Loads pictures from the project folder only: no network, no path outside the folder, also not through a symlink.
import { readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

export interface Picture {
  src: string;
  width: number;
  height: number;
}

export function loadImage(root: string, path: string): Picture {
  if (/^[a-z][a-z0-9+.-]+:/i.test(path) || path.startsWith("//")) throw new Error("only local files are allowed, save the picture in the project folder");
  let file: string;
  let data: Buffer;
  const folder = realpathSync(root);
  try {
    file = realpathSync(resolve(folder, path));
  } catch {
    throw new Error(`${path} does not exist in the project folder`);
  }
  const inside = relative(folder, file);
  if (inside === "" || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) throw new Error(`${path} is outside the project folder`);
  try {
    data = readFileSync(file);
  } catch (error) {
    throw new Error(`cannot read ${path}: ${(error as NodeJS.ErrnoException).code}`);
  }
  const png = data.length > 24 && data.readUInt32BE(0) === 0x89504e47;
  const size = png ? { width: data.readUInt32BE(16), height: data.readUInt32BE(20) } : jpegSize(data);
  if (!size?.width || !size.height) throw new Error(`${path} is not a PNG or JPEG picture`);
  if ("rotated" in size) throw new Error(`${path} is stored sideways with a rotation flag, save an upright copy`);
  return { ...size, src: `data:image/${png ? "png" : "jpeg"};base64,${data.toString("base64")}` };
}

/** Reads the size from the frame header of a JPEG file, and whether EXIF data says to rotate it. */
function jpegSize(data: Buffer): { width: number; height: number; rotated?: true } | undefined {
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) return undefined;
  let rotated = false;
  let at = 2;
  while (at + 9 < data.length && data[at] === 0xff) {
    const marker = data[at + 1] ?? 0;
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) return { height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7), ...(rotated && { rotated }) };
    if (marker === 0xff) at += 1;
    else {
      const end = at + 2 + data.readUInt16BE(at + 2);
      if (marker === 0xe1 && data.toString("latin1", at + 4, at + 10) === "Exif\0\0") rotated ||= isRotated(data.subarray(at + 10, end));
      at = end;
    }
  }
  return undefined;
}

/** Looks for the EXIF orientation tag. 1 means upright. */
function isRotated(tiff: Buffer): boolean {
  if (tiff.length < 8) return false;
  const little = tiff.toString("latin1", 0, 2) === "II";
  const u16 = (at: number) => (at + 2 > tiff.length ? 0 : little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const start = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  for (let i = 0; i < u16(start); i++) {
    const entry = start + 2 + i * 12;
    if (u16(entry) === 0x0112) return u16(entry + 8) > 1;
  }
  return false;
}
