import { inflateSync } from 'fflate';

import type { ZipEntry } from './central-directory';
import { CorruptZipError, UnsupportedZipError } from './errors';

const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;

/**
 * Decompress one entry's raw bytes.
 *
 * `compressed` must be exactly the entry's `compressedSize` bytes, taken from
 * the local header's data section. Sizes come from the central directory, so
 * we always know the exact output length up front.
 */
export function inflateEntry(entry: ZipEntry, compressed: Uint8Array): Uint8Array {
  if (entry.compressionMethod === METHOD_STORED) {
    if (compressed.length !== entry.uncompressedSize) {
      throw new CorruptZipError(
        `stored entry "${entry.name}" is ${compressed.length} bytes but the central directory declares ${entry.uncompressedSize}`,
      );
    }
    return compressed;
  }

  if (entry.compressionMethod === METHOD_DEFLATE) {
    // fflate throws on a zero-length raw deflate stream; an empty file has
    // nothing to inflate anyway.
    if (entry.uncompressedSize === 0) {
      return new Uint8Array(0);
    }

    // Pre-sizing `out` from the central directory lets fflate skip its output
    // growth heuristic (and the reallocation/copies that come with it).
    const out = new Uint8Array(entry.uncompressedSize);
    let result: Uint8Array;
    try {
      result = inflateSync(compressed, { out });
    } catch (cause) {
      throw new CorruptZipError(
        `failed to inflate "${entry.name}": ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    }

    // fflate truncates rather than throwing if the stream is longer than `out`,
    // and a short stream leaves trailing zeros — so re-check the length.
    if (result.length !== entry.uncompressedSize) {
      throw new CorruptZipError(
        `inflated "${entry.name}" to ${result.length} bytes but the central directory declares ${entry.uncompressedSize}`,
      );
    }
    return result;
  }

  throw new UnsupportedZipError('method', String(entry.compressionMethod));
}

/**
 * CRC-32/ISO-HDLC (the zip variant): reflected, polynomial 0xEDB88320,
 * init/xor-out 0xFFFFFFFF. fflate keeps its own copy internal, so we carry a
 * small table-driven implementation (1 KB of table, built once on first use).
 */
let crcTable: Int32Array | null = null;

function getCrcTable(): Int32Array {
  if (crcTable !== null) return crcTable;
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  crcTable = table;
  return table;
}

/** Compute the CRC-32 of `bytes` as an unsigned 32-bit number. */
export function crc32(bytes: Uint8Array): number {
  const table = getCrcTable();
  let c = -1; // 0xFFFFFFFF as a signed int32
  for (let i = 0; i < bytes.length; i++) {
    c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ -1) >>> 0;
}

/** True when `bytes` matches the CRC recorded in the central directory. */
export function verifyCrc32(bytes: Uint8Array, expected: number): boolean {
  return crc32(bytes) === expected >>> 0;
}
