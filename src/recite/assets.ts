/**
 * The bundled model and reference as files the SDK and ORT read: a `ModelStorage` over expo-file-system, and `pathOf`.
 *
 * They live in the cache directory, which neither iOS nor Android backs up. If the OS clears it, the next engine load
 * installs them again from the app bundle. A launch checks only that each file is there at its size, with the mark its
 * install left; a file damaged in place is caught when the engine fails to load it (see `forget`).
 */
import type { NativeModelStorage } from "@tilawa/core/react-native";
import { Asset } from "expo-asset";
import { Directory, File, Paths } from "expo-file-system";

/** A file the app ships, by its storage key. `module` is its Metro asset. */
export type Bundled = { key: string; module: number; bytes: number; sha256: string };

const root = new Directory(Paths.cache, "tilawa", "assets");
/** One empty file per sha256 that was checked after install, so a launch doesn't hash 30 MB again. */
const verified = new Directory(Paths.cache, "tilawa", "verified");
const fileOf = (key: string) => new File(root, ...key.split("/"));

function keysIn(dir: Directory, prefix = ""): string[] {
  if (!dir.exists) return [];
  return dir.list().flatMap((e) => (e instanceof Directory ? keysIn(e, `${prefix}${e.name}/`) : [`${prefix}${e.name}`]));
}

export const storage = (): NativeModelStorage => ({
  async get(key) {
    const f = fileOf(key);
    return f.exists ? f.bytes() : null;
  },
  // With `size` matching the tier and `pathOf`, the SDK opens the model by path without reading it into JS.
  async size(key) {
    const f = fileOf(key);
    return f.exists ? f.size : null;
  },
  async put(key, bytes) {
    const f = fileOf(key);
    f.parentDirectory.create({ intermediates: true, idempotent: true });
    await f.write(bytes);
  },
  async delete(key) {
    const f = fileOf(key);
    if (f.exists) f.delete();
  },
  keys: async () => keysIn(root),
});

/** An installed file's text, read at once. */
export const readText = (key: string) => fileOf(key).textSync();

/** onnxruntime-react-native strips `file://` itself, but not percent-escapes (the model key holds an `@`). */
export const pathOf = (key: string) => decodeURI(fileOf(key).uri);

/**
 * Installs a bundled file unless this version is already in place and verified. The copy is checked against its
 * sha256 before it takes the file's name, so storage never holds an unverified file under a key.
 */
export async function install(b: Bundled) {
  const dest = fileOf(b.key);
  const mark = new File(verified, b.sha256);
  if (dest.exists && dest.size === b.bytes && mark.exists) return;
  const [asset] = await Asset.loadAsync(b.module);
  if (!asset.localUri) throw new Error(`Bundled ${b.key} has no local file`);
  dest.parentDirectory.create({ intermediates: true, idempotent: true });
  const part = new File(dest.parentDirectory, `${dest.name}.part`);
  if (part.exists) part.delete();
  const src = new File(asset.localUri);
  // Android release builds unpack a bundled file into the cache first: move that copy instead of keeping it twice.
  if (src.uri.startsWith(Paths.cache.uri)) await src.move(part);
  else await src.copy(part);
  if ((await part.digest("SHA-256")).toLowerCase() !== b.sha256) {
    part.delete();
    throw new Error(`Bundled ${b.key} failed its sha256 check`);
  }
  if (dest.exists) dest.delete();
  await part.move(dest);
  verified.create({ intermediates: true, idempotent: true });
  if (!mark.exists) mark.create();
}

/**
 * Deletes every installed file and mark that isn't one of `keep`: an app update that ships a new model (v2 to v3 changed
 * the model's id, so its key) or reference leaves the old files behind otherwise, 30 MB of them.
 */
export function prune(keep: readonly Bundled[]) {
  const keys = new Set(keep.map((b) => b.key));
  const marks = new Set(keep.map((b) => b.sha256));
  for (const key of keysIn(root)) if (!keys.has(key)) fileOf(key).delete();
  if (verified.exists) for (const m of verified.list()) if (!marks.has(m.name)) m.delete();
}

/** Drops an installed file and its mark, so the next `install` copies it from the bundle and hashes it in full. */
export function forget(b: Bundled) {
  for (const f of [fileOf(b.key), new File(verified, b.sha256)]) if (f.exists) f.delete();
}
