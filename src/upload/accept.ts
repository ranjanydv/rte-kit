// No imports: this entry must stay free of TipTap, ProseMirror, React and the editor (PLAN §8).
export const DEFAULT_ACCEPT: readonly string[] = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];

// 16-byte ftyp header, then 4 bytes per compatible brand; the read size is the cap of 64 brands.
const HEADER = 16;
const READ = HEADER + 64 * 4;

const ascii = (b: Uint8Array, at: number, s: string): boolean => {
  if (at + s.length > b.length) return false;
  for (let i = 0; i < s.length; i++) if (b[at + i] !== s.charCodeAt(i)) return false;
  return true;
};

// AVIF is the only ISO-BMFF image accepted, so HEIC/HEIF (mif1, msf1 and heic-family brands alone) and mp4 fall through.
function isAvif(b: Uint8Array): boolean {
  if (!ascii(b, 4, 'ftyp')) return false;
  const size = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0);
  const end = Math.min(size, b.length);
  if (end < 12) return false;
  const brand = (at: number) => ascii(b, at, 'avif') || ascii(b, at, 'avis');
  if (brand(8)) return true;
  // Whole brands only, inside the declared box and the bytes that exist.
  for (let at = HEADER; at + 4 <= end; at += 4) if (brand(at)) return true;
  return false;
}

function sniff(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && ascii(b, 1, 'PNG') && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) return 'image/webp';
  if (ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a')) return 'image/gif';
  return isAvif(b) ? 'image/avif' : null;
}

/** The file's MIME must be in `accept`; an empty MIME (some Android and Windows sources) is sniffed from its first bytes. */
export async function accepted(file: File, accept: readonly string[]): Promise<boolean> {
  if (file.type) return accept.includes(file.type);
  const type = sniff(new Uint8Array(await file.slice(0, READ).arrayBuffer()));
  return type !== null && accept.includes(type);
}
