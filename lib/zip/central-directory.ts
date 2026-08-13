import { CorruptZipError, UnsupportedZipError, ArchiveUnavailableError } from './errors';

/** One record from the zip central directory. Sizes/CRC here are authoritative. */
export interface ZipEntry {
  readonly name: string; // authoritative, from the central directory
  readonly compressionMethod: number;
  readonly compressedSize: number;
  readonly uncompressedSize: number;
  readonly crc32: number;
  readonly localHeaderOffset: number;
  readonly lastModified: number; // ms epoch from DOS date/time
  readonly isDirectory: boolean; // name.endsWith('/')
}

export interface CentralDirectory {
  readonly entries: readonly ZipEntry[];
  readonly totalUncompressedBytes: number;
}

export interface ReadCentralDirectoryOptions {
  maxEntries?: number; // default 50_000
  maxUncompressedBytes?: number; // default 512 * 1024 * 1024
}

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const ZIP64_LOCATOR_SIG = 0x07064b50; // "PK\x06\x07"
const EOCD_SIZE = 22;
const CD_RECORD_SIZE = 46;
const ZIP64_LOCATOR_SIZE = 20;
/** 65535 max comment + 22 byte EOCD, plus the spec'd slack. */
const MAX_EOCD_SEARCH = 65557 + EOCD_SIZE;

const DEFAULT_MAX_ENTRIES = 50_000;
const DEFAULT_MAX_UNCOMPRESSED_BYTES = 512 * 1024 * 1024;

const FLAG_ENCRYPTED = 0x0001;

/** Entry names are decoded as UTF-8; see the note at the decode site. */
const NAME_DECODER = new TextDecoder('utf-8');

/**
 * Read `[start, end)` from a blob. `File`-backed blobs are lazy, so this only
 * touches the bytes requested. A rejection here means the OS-level file is gone
 * (moved/deleted mid-session), which we surface as ArchiveUnavailableError.
 *
 * Shared with archive.ts so both layers report the same failure mode.
 */
export async function readBlobRange(blob: Blob, start: number, end: number): Promise<Uint8Array> {
  try {
    const buffer = await blob.slice(start, end).arrayBuffer();
    return new Uint8Array(buffer);
  } catch {
    throw new ArchiveUnavailableError(
      `Could not read bytes ${start}-${end} of the archive; it may have been moved or deleted. Please drop the file again.`,
    );
  }
}

function u16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function u32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

/**
 * Decode a DOS date/time pair into a ms epoch value.
 *
 * DOS packs the timestamp into two little-endian u16s, in *local* time with no
 * zone information (per APPNOTE), and with 2-second resolution:
 *   time: bits 0-4 = second/2, 5-10 = minute, 11-15 = hour
 *   date: bits 0-4 = day, 5-8 = month (1-12), 9-15 = year - 1980
 * We therefore build a local-time Date, matching what every other zip tool
 * shows the user. A zeroed timestamp (common for synthesized archives) would
 * produce an invalid date, so day/month are clamped to 1.
 */
function dosDateTimeToEpochMs(dosTime: number, dosDate: number): number {
  const seconds = (dosTime & 0x1f) * 2;
  const minutes = (dosTime >> 5) & 0x3f;
  const hours = (dosTime >> 11) & 0x1f;
  const day = dosDate & 0x1f;
  const month = (dosDate >> 5) & 0x0f;
  const year = 1980 + ((dosDate >> 9) & 0x7f);
  return new Date(
    year,
    Math.max(1, month) - 1,
    Math.max(1, day),
    hours,
    minutes,
    seconds,
  ).getTime();
}

interface EocdLocation {
  /** The tail bytes we read, which always contain the EOCD record. */
  readonly tail: Uint8Array;
  /** Index of the EOCD signature within `tail`. */
  readonly eocdIndex: number;
}

/**
 * Locate the end-of-central-directory record.
 *
 * Fast path: with no archive comment (true for 100% of our corpus) the EOCD is
 * the last 22 bytes. We read the last 42 bytes so the same slice also covers
 * the 20-byte ZIP64 locator that would sit immediately before it.
 *
 * Fallback: the comment is up to 64 KB, so the EOCD can be anywhere in the last
 * ~64 KB. We scan BACKWARDS (the signature can legally appear inside file data
 * or inside the comment itself, so the *last* plausible match wins) and accept
 * a candidate only when its declared commentLen exactly equals the number of
 * bytes that follow it — which pins the record to the true end of the file.
 */
async function locateEocd(blob: Blob): Promise<EocdLocation> {
  const size = blob.size;

  const fastLen = Math.min(size, EOCD_SIZE + ZIP64_LOCATOR_SIZE);
  const fastTail = await readBlobRange(blob, size - fastLen, size);
  const fastIndex = fastTail.length - EOCD_SIZE;
  if (
    fastIndex >= 0 &&
    u32(fastTail, fastIndex) === EOCD_SIG &&
    u16(fastTail, fastIndex + 20) === 0
  ) {
    return { tail: fastTail, eocdIndex: fastIndex };
  }

  const tailLen = Math.min(size, MAX_EOCD_SEARCH);
  const tail = await readBlobRange(blob, size - tailLen, size);
  for (let i = tail.length - EOCD_SIZE; i >= 0; i--) {
    if (
      tail[i] === 0x50 &&
      tail[i + 1] === 0x4b &&
      tail[i + 2] === 0x05 &&
      tail[i + 3] === 0x06 &&
      u16(tail, i + 20) === tail.length - (i + EOCD_SIZE)
    ) {
      return { tail, eocdIndex: i };
    }
  }

  throw new CorruptZipError('not a zip archive or end-of-central-directory record not found');
}

export async function readCentralDirectory(
  blob: Blob,
  opts: ReadCentralDirectoryOptions = {},
): Promise<CentralDirectory> {
  const maxEntries = opts.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxUncompressedBytes = opts.maxUncompressedBytes ?? DEFAULT_MAX_UNCOMPRESSED_BYTES;

  if (blob.size < EOCD_SIZE) {
    throw new CorruptZipError('not a zip archive or end-of-central-directory record not found');
  }

  const { tail, eocdIndex } = await locateEocd(blob);

  const diskNum = u16(tail, eocdIndex + 4);
  const cdStartDisk = u16(tail, eocdIndex + 6);
  const totalEntries = u16(tail, eocdIndex + 10);
  const cdSize = u32(tail, eocdIndex + 12);
  const cdOffset = u32(tail, eocdIndex + 16);

  // ZIP64 first: any saturated field, or a ZIP64 locator directly before the
  // EOCD, means the real values live in a ZIP64 record we do not parse.
  const hasZip64Locator =
    eocdIndex >= ZIP64_LOCATOR_SIZE &&
    u32(tail, eocdIndex - ZIP64_LOCATOR_SIZE) === ZIP64_LOCATOR_SIG;
  if (
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff ||
    hasZip64Locator
  ) {
    throw new UnsupportedZipError('zip64');
  }

  if (diskNum !== 0 || cdStartDisk !== 0) {
    throw new UnsupportedZipError('multidisk', `disk ${diskNum}, cd on disk ${cdStartDisk}`);
  }

  if (totalEntries > maxEntries) {
    throw new CorruptZipError(
      `archive declares ${totalEntries} entries, above the ${maxEntries} limit; this looks like a zip bomb`,
    );
  }

  if (cdOffset + cdSize > blob.size) {
    throw new CorruptZipError(
      `central directory (offset ${cdOffset}, size ${cdSize}) extends past the end of the file`,
    );
  }

  // One slice for the whole central directory (<= ~31 KB for our corpus).
  const cd = await readBlobRange(blob, cdOffset, cdOffset + cdSize);

  const entries: ZipEntry[] = [];
  let totalUncompressedBytes = 0;
  let off = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (off + CD_RECORD_SIZE > cd.length) {
      throw new CorruptZipError(`central directory truncated at record ${i}`);
    }
    if (u32(cd, off) !== CD_SIG) {
      throw new CorruptZipError(`invalid central directory signature at record ${i}`);
    }

    const flags = u16(cd, off + 8);
    if ((flags & FLAG_ENCRYPTED) !== 0) {
      throw new UnsupportedZipError('encrypted', `record ${i}`);
    }

    const compressionMethod = u16(cd, off + 10);
    const dosTime = u16(cd, off + 12);
    const dosDate = u16(cd, off + 14);
    const crc32 = u32(cd, off + 16);
    const compressedSize = u32(cd, off + 20);
    const uncompressedSize = u32(cd, off + 24);
    const nameLen = u16(cd, off + 28);
    const extraLen = u16(cd, off + 30);
    const commentLen = u16(cd, off + 32);
    const localHeaderOffset = u32(cd, off + 42);

    const nameStart = off + CD_RECORD_SIZE;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > cd.length) {
      throw new CorruptZipError(`central directory name truncated at record ${i}`);
    }

    // Flag bit 11 (0x0800) declares UTF-8 names; when it is clear the spec
    // nominally means CP437. We decode as UTF-8 either way: it is a strict
    // superset of ASCII, and every name in this corpus is pure ASCII (the UTF-8
    // flag is never set), so this is lossless here and still the better guess
    // for archives produced elsewhere.
    const name = NAME_DECODER.decode(cd.subarray(nameStart, nameEnd));

    totalUncompressedBytes += uncompressedSize;
    if (totalUncompressedBytes > maxUncompressedBytes) {
      throw new CorruptZipError(
        `archive expands to more than ${maxUncompressedBytes} bytes; this looks like a zip bomb`,
      );
    }

    entries.push({
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      crc32,
      localHeaderOffset,
      lastModified: dosDateTimeToEpochMs(dosTime, dosDate),
      isDirectory: name.endsWith('/'),
    });

    off = nameEnd + extraLen + commentLen;
  }

  return { entries, totalUncompressedBytes };
}
