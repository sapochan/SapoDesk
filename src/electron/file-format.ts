import { extension, mimeByExtension } from '../shared/composer'

export function verifiedExtension(bytes: Buffer): string | undefined {
  const ascii = (start: number, end: number) => bytes.toString('ascii', start, end)
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png'
  if (/^GIF8[79]a$/.test(ascii(0, 6))) return 'gif'
  if (ascii(0, 2) === 'BM') return 'bmp'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'wav'
  if (ascii(4, 8) === 'ftyp') {
    if (/^avif|^avis/.test(ascii(8, 12))) return 'avif'
    if (/^(?:isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash)/.test(ascii(8, 12))) return 'mp4'
  }
  if (bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) && bytes.subarray(0, 128).includes('webm')) return 'webm'
  if (ascii(0, 5) === '%PDF-') return 'pdf'
  if (ascii(0, 4) === 'OggS') {
    if (bytes.subarray(0, 128).includes('OpusHead')) return 'opus'
    if (bytes.subarray(0, 128).includes('theora')) return 'ogv'
    return 'ogg'
  }
}

export function fileFormat(name: string, bytes: Uint8Array): { format: string; mime: string; outgoing?: string } {
  const original = extension(name)
  const detected = verifiedExtension(Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, 128)))
  const format = detected === 'jpg' && original === 'jpeg' ? 'jpeg'
    : detected === 'opus' && original === 'ogg' ? 'ogg' : detected ?? original
  const mime = Object.hasOwn(mimeByExtension, format) ? mimeByExtension[format] : 'application/octet-stream'
  const outgoing = format && format !== original ? (original ? name.slice(0, -original.length - 1) : name) + '.' + format : undefined
  return { format, mime, outgoing }
}
