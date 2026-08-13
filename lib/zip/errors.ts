/**
 * Error types for the zip access layer.
 *
 * Every class sets `name` to match the class name so that both `instanceof`
 * checks and generic error rendering (`${err.name}: ${err.message}`) work.
 */

/** The specific unsupported-archive condition we hit. */
export type UnsupportedZipKind = 'zip64' | 'encrypted' | 'method' | 'multidisk';

const UNSUPPORTED_MESSAGES: Readonly<Record<UnsupportedZipKind, string>> = {
  zip64: 'ZIP64 archives are not supported',
  encrypted: 'Encrypted zip entries are not supported',
  method: 'Unsupported zip compression method (only stored and deflate are supported)',
  multidisk: 'Multi-disk (spanned) zip archives are not supported',
};

/**
 * The archive is a valid zip, but uses a feature this reader deliberately
 * does not implement. `kind` lets callers branch; `detail` carries the
 * offending value (e.g. the compression method number).
 */
export class UnsupportedZipError extends Error {
  constructor(
    readonly kind: UnsupportedZipKind,
    readonly detail?: string,
  ) {
    super(
      detail === undefined
        ? UNSUPPORTED_MESSAGES[kind]
        : `${UNSUPPORTED_MESSAGES[kind]}: ${detail}`,
    );
    this.name = 'UnsupportedZipError';
  }
}

/**
 * The bytes we read do not form a well-formed zip: a missing or invalid
 * signature, a truncated record, a CRC mismatch, or implausible sizes.
 */
export class CorruptZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CorruptZipError';
  }
}

/** A requested path is not present in the archive's central directory. */
export class MissingEntryError extends Error {
  constructor(readonly path: string) {
    super(`Entry not found in archive: ${path}`);
    this.name = 'MissingEntryError';
  }
}

/**
 * The underlying `File` handle can no longer be read — typically because the
 * user moved, renamed, or deleted the file after dropping it (the browser
 * surfaces this as a `NotReadableError` from `Blob.arrayBuffer()`).
 */
export class ArchiveUnavailableError extends Error {
  constructor(message = 'The archive file is no longer readable. Please drop the file again.') {
    super(message);
    this.name = 'ArchiveUnavailableError';
  }
}
