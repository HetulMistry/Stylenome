import { randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { resolve } from "node:path";
import { sha256 } from "@stylenome/utils";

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
    const temporary = resolve(this.root, `.${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, bytes, { flag: "wx", mode: 0o600 });
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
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
