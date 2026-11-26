/**
 * Un .xlsx es un ZIP. Su peso comprimido se limita (MAX_IMPORT_BYTES), pero un archivo manipulado puede pesar poco y
 * descomprimirse en gigabytes, y ExcelJS lo descomprime todo en memoria (B-5 de AUDITORIA.md, «zip bomb»). Esto lee SOLO el
 * índice del ZIP (el «directorio central», al final del archivo) y suma lo que ocupará cada archivo descomprimido, sin
 * descomprimir nada.
 */

/** Tope de lo que puede ocupar un Excel descomprimido: una plantilla con miles de filas ocupa pocos MB. */
export const MAX_UNCOMPRESSED_BYTES = 60 * 1024 * 1024;
/** Tope de archivos dentro del ZIP (un libro de Excel normal tiene unas decenas). */
export const MAX_ZIP_ENTRIES = 5_000;

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const END_RECORD_SIZE = 22;
const MAX_COMMENT = 0xffff;
const ZIP64_MARK = 0xffffffff;

/**
 * Lo que ocuparía el ZIP descomprimido, según su índice. null = el índice no es válido, o usa el formato ZIP64 (solo para
 * archivos enormes, que un Excel de esta app nunca necesita): en ambos casos se rechaza.
 */
export function zipUncompressedSize(buffer: Buffer): { bytes: number; entries: number } | null {
  const end = findEndOfDirectory(buffer);
  if (end < 0) return null;
  const entries = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  let bytes = 0;
  for (let i = 0; i < entries; i++) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== DIRECTORY_ENTRY) return null;
    const size = buffer.readUInt32LE(offset + 24);
    if (size === ZIP64_MARK) return null;
    bytes += size;
    offset += 46 + buffer.readUInt16LE(offset + 28) + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
  }
  return { bytes, entries };
}

/** Busca el registro final del ZIP desde el final (puede llevar un comentario de hasta 64 KB detrás). */
function findEndOfDirectory(buffer: Buffer): number {
  const lowest = Math.max(0, buffer.length - END_RECORD_SIZE - MAX_COMMENT);
  for (let i = buffer.length - END_RECORD_SIZE; i >= lowest; i--) {
    if (buffer.readUInt32LE(i) === END_OF_DIRECTORY) return i;
  }
  return -1;
}
