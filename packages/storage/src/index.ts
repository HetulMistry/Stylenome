import { randomUUID } from "node:crypto";
import { lstat, mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { sha256 } from "@stylenome/utils";

/**
 * Replaces a file in one step. A crash or a power cut leaves the old file or
 * the new one, never a part of either.
 */
export async function writeFileAtomic(
  target: string,
  data: string | Uint8Array,
) {
  const temporary = join(dirname(target), `.${randomUUID()}.tmp`);
  try {
    const file = await open(temporary, "wx", 0o600);
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
    for (let attempt = 1; ; attempt++) {
      try {
        return await rename(temporary, target);
      } catch (error) {
        // On Windows a reader or a virus scanner can hold the target briefly.
        const { code = "" } = error as NodeJS.ErrnoException;
        if (attempt === 6 || !["EPERM", "EACCES", "EBUSY"].includes(code))
          throw error;
        await setTimeout(attempt * 25);
      }
    }
  } finally {
    await rm(temporary, { force: true });
  }
}

export interface StoredArtifact {
  key: string;
  bytes: number;
  sha256: string;
}
export interface StorageProvider {
  put(key: string, bytes: Uint8Array): Promise<StoredArtifact>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  metadata(key: string): Promise<StoredArtifact>;
}

const maxBytes = 16 * 1024 * 1024;
const keyPattern =
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:json|css|png)$/;

export class LocalStorage implements StorageProvider {
  constructor(private readonly root: string) {}

  private target(key: string): string {
    if (!keyPattern.test(key)) throw new Error("Invalid artifact key.");
    return resolve(this.root, key);
  }

  async put(key: string, bytes: Uint8Array): Promise<StoredArtifact> {
    const target = this.target(key);
    if (bytes.length > maxBytes)
      throw new Error("Artifact exceeds the storage limit.");
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    await writeFileAtomic(target, bytes);
    return { key, bytes: bytes.length, sha256: sha256(bytes) };
  }

  async get(key: string): Promise<Buffer> {
    const target = this.target(key);
    const stat = await lstat(target);
    if (!stat.isFile() || stat.size > maxBytes)
      throw new Error("Invalid artifact file.");
    return readFile(target);
  }

  async delete(key: string): Promise<void> {
    await rm(this.target(key), { force: true });
  }

  async exists(key: string): Promise<boolean> {
    try {
      return (await lstat(this.target(key))).isFile();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
  }

  async metadata(key: string): Promise<StoredArtifact> {
    const bytes = await this.get(key);
    return { key, bytes: bytes.length, sha256: sha256(bytes) };
  }
}
