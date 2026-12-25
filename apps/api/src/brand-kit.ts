import { crc32 } from "node:zlib";
import { semanticTokens, type SiteDna } from "@stylenome/dna";

// ZIP32, stored entries. Names are generated ASCII and PNGs are already compressed.
// Fixed DOS date (1980-01-01) keeps identical scans byte-for-byte reproducible.
export function zip(files: Map<string, Buffer>) {
  const local: Buffer[] = [],
    directory: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const path = Buffer.from(name);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(33, 12);
    header.writeUInt32LE(crc32(data), 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(path.length, 26);
    local.push(header, path, data);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    header.copy(entry, 6, 4);
    entry.writeUInt32LE(offset, 42);
    directory.push(entry, path);
    offset += header.length + path.length + data.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, central, end]);
}

export const brandFile = /^brand-[a-f0-9]{24}\.png$/;
export async function brandKit(
  dna: SiteDna,
  read: (file: string) => Promise<Buffer | null>,
  preview: Buffer | null = null,
) {
  const tokens = semanticTokens(dna);
  const files = new Map<string, Buffer>([
    ["tokens.json", Buffer.from(tokens.json)],
    ["tokens.css", Buffer.from(tokens.css)],
  ]);
  if (preview) files.set("preview.jpg", preview);
  const assets = [];
  for (const asset of dna.brand?.assets ?? []) {
    const name = asset.file;
    let file = null;
    if (name && brandFile.test(name)) {
      const path = "assets/" + name;
      if (!files.has(path)) {
        const data = await read(name);
        if (data) files.set(path, data);
      }
      if (files.has(path)) file = path;
    }
    assets.push({
      ...asset,
      file,
      pageUrl: new URL(asset.page, dna.sourceUrl).href,
    });
  }
  files.set(
    "manifest.json",
    Buffer.from(
      JSON.stringify(
        {
          version: 1,
          sourceUrl: dna.sourceUrl,
          capturedAt: dna.capturedAt,
          format: dna.brand
            ? "Rendered PNG crops. A null file means source only."
            : "Older scan. Rescan to collect individual brand images.",
          ...(preview && { preview: "preview.jpg" }),
          assets,
        },
        null,
        2,
      ) + "\n",
    ),
  );
  return zip(files);
}
