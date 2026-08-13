import {
  readBlobRange,
  readCentralDirectory,
  type ZipEntry,
} from './central-directory';
import { CorruptZipError, MissingEntryError } from './errors';
import { inflateEntry, verifyCrc32 } from './inflate';

export interface ArchiveOpenOptions {
  maxEntries?: number;
  maxUncompressedBytes?: number;
  verifyCrcUnder?: number; // default 256 * 1024
}

const LOCAL_HEADER_SIG = 0x04034b50;
const LOCAL_HEADER_SIZE = 30;
const DEFAULT_VERIFY_CRC_UNDER = 256 * 1024;

/**
 * Only entries smaller than this stay in memory after a read. Our corpus has at
 * most ~337 entries per archive, so the worst case is a few MB of small JSON /
 * text held for the session, while the handful of multi-MB entries (trajectory
 * blobs) are re-read on demand — the trajectory layer owns their caching and
 * knows when to drop them.
 */
const CACHE_CEILING_BYTES = 256 * 1024;

const TEXT_DECODER = new TextDecoder('utf-8');

export interface ArchiveWorkerInit {
  file: File;
  entries: readonly ZipEntry[];
}

/**
 * Random-access reader over a `logs_artifact` zip, backed by the dropped
 * `File`. Nothing is inflated until a path is actually requested, and each read
 * touches only the entry's local header plus its compressed bytes.
 */
export class ArtifactArchive {
  readonly fileName: string;
  readonly fileSize: number;
  readonly totalUncompressedBytes: number;

  private readonly file: File;
  private readonly entryList: readonly ZipEntry[];
  private readonly byPath: Map<string, ZipEntry>;
  private readonly cache = new Map<string, Uint8Array>();
  private readonly inFlight = new Map<string, Promise<Uint8Array>>();
  private readonly verifyCrcUnder: number;
  private sortedNames: readonly string[] | null = null;

  private constructor(file: File, entries: readonly ZipEntry[], verifyCrcUnder: number) {
    this.file = file;
    this.fileName = file.name;
    this.fileSize = file.size;
    this.entryList = entries;
    this.verifyCrcUnder = verifyCrcUnder;

    const byPath = new Map<string, ZipEntry>();
    let total = 0;
    for (const entry of entries) {
      // First record wins on duplicate names, matching central-directory order.
      if (!byPath.has(entry.name)) byPath.set(entry.name, entry);
      total += entry.uncompressedSize;
    }
    this.byPath = byPath;
    this.totalUncompressedBytes = total;
  }

  static async open(file: File, opts: ArchiveOpenOptions = {}): Promise<ArtifactArchive> {
    const cd = await readCentralDirectory(file, {
      maxEntries: opts.maxEntries,
      maxUncompressedBytes: opts.maxUncompressedBytes,
    });
    return new ArtifactArchive(
      file,
      cd.entries,
      opts.verifyCrcUnder ?? DEFAULT_VERIFY_CRC_UNDER,
    );
  }

  entries(): readonly ZipEntry[] {
    return this.entryList;
  }

  /** Sorted entry names, computed once and reused. */
  names(): readonly string[] {
    if (this.sortedNames === null) {
      this.sortedNames = this.entryList.map((e) => e.name).sort();
    }
    return this.sortedNames;
  }

  has(path: string): boolean {
    return this.byPath.has(path);
  }

  entry(path: string): ZipEntry | undefined {
    return this.byPath.get(path);
  }

  find(predicate: (e: ZipEntry) => boolean): readonly ZipEntry[] {
    return this.entryList.filter(predicate);
  }

  under(prefix: string): readonly ZipEntry[] {
    return this.entryList.filter((e) => e.name.startsWith(prefix));
  }

  async bytes(path: string): Promise<Uint8Array> {
    const entry = this.byPath.get(path);
    if (entry === undefined) throw new MissingEntryError(path);

    const cached = this.cache.get(path);
    if (cached !== undefined) return cached;

    // In-flight dedupe: concurrent callers for the same path share one read
    // rather than each slicing and inflating the same bytes.
    const pending = this.inFlight.get(path);
    if (pending !== undefined) return pending;

    const read = this.readEntry(entry)
      .then((decoded) => {
        if (decoded.length < CACHE_CEILING_BYTES) this.cache.set(path, decoded);
        return decoded;
      })
      .finally(() => {
        this.inFlight.delete(path);
      });

    this.inFlight.set(path, read);
    return read;
  }

  async text(path: string): Promise<string> {
    return TEXT_DECODER.decode(await this.bytes(path));
  }

  async json<T>(path: string): Promise<T> {
    return parseJson<T>(path, await this.text(path));
  }

  async bytesOrNull(path: string): Promise<Uint8Array | null> {
    if (!this.byPath.has(path)) return null;
    return this.bytes(path);
  }

  async textOrNull(path: string): Promise<string | null> {
    const bytes = await this.bytesOrNull(path);
    return bytes === null ? null : TEXT_DECODER.decode(bytes);
  }

  /** Missing entry -> null. Present but malformed JSON -> throws. */
  async jsonOrNull<T>(path: string): Promise<T | null> {
    const text = await this.textOrNull(path);
    return text === null ? null : parseJson<T>(path, text);
  }

  /**
   * `File` is structured-cloneable and stays disk-backed, so posting this to a
   * worker copies a handle, not the archive's megabytes. The entries ride along
   * so the worker never re-reads the central directory.
   */
  toWorkerInit(): ArchiveWorkerInit {
    return { file: this.file, entries: this.entryList };
  }

  static fromWorkerInit(init: ArchiveWorkerInit): ArtifactArchive {
    return new ArtifactArchive(init.file, init.entries, DEFAULT_VERIFY_CRC_UNDER);
  }

  private async readEntry(entry: ZipEntry): Promise<Uint8Array> {
    const header = await readBlobRange(
      this.file,
      entry.localHeaderOffset,
      entry.localHeaderOffset + LOCAL_HEADER_SIZE,
    );
    if (header.length < LOCAL_HEADER_SIZE) {
      throw new CorruptZipError(`local header for "${entry.name}" is truncated`);
    }
    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    if (view.getUint32(0, true) !== LOCAL_HEADER_SIG) {
      throw new CorruptZipError(
        `invalid local header signature for "${entry.name}" at offset ${entry.localHeaderOffset}`,
      );
    }

    // We read ONLY nameLen/extraLen from the local header, purely to compute
    // where the data starts. Sizes and CRC come from the central directory,
    // which is authoritative: when a writer streams an entry it may leave the
    // local header's csize/usize/crc zeroed and emit a data descriptor after
    // the data instead. Ignoring those fields makes us immune to that for free.
    const nameLen = view.getUint16(26, true);
    const extraLen = view.getUint16(28, true);
    const dataStart = entry.localHeaderOffset + LOCAL_HEADER_SIZE + nameLen + extraLen;

    const compressed = await readBlobRange(this.file, dataStart, dataStart + entry.compressedSize);
    if (compressed.length !== entry.compressedSize) {
      throw new CorruptZipError(
        `compressed data for "${entry.name}" is truncated (${compressed.length} of ${entry.compressedSize} bytes)`,
      );
    }

    const decoded = inflateEntry(entry, compressed);

    // CRC verification is O(n); only worth it for entries small enough that the
    // check is free relative to the read itself.
    if (entry.uncompressedSize < this.verifyCrcUnder && !verifyCrc32(decoded, entry.crc32)) {
      throw new CorruptZipError(`CRC mismatch for "${entry.name}"; the archive may be damaged`);
    }

    return decoded;
  }
}

function parseJson<T>(path: string, text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch (cause) {
    throw new Error(
      `Failed to parse JSON at "${path}": ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
}
