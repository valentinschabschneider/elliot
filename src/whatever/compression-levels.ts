import { Resolution } from 'compress-pdf';

export interface Compression {
  resolution: Resolution;
  imageQuality: number;
}

// The image quality is what Ghostscript uses for the resolution by default
const compressionLevels: Record<number, Compression> = {
  1: { resolution: 'default', imageQuality: 300 },
  2: { resolution: 'prepress', imageQuality: 300 },
  3: { resolution: 'printer', imageQuality: 300 },
  4: { resolution: 'ebook', imageQuality: 150 },
  5: { resolution: 'screen', imageQuality: 72 },
};

/** Returns nothing if the PDF should not be compressed. */
export function getCompression(level: number): Compression | undefined {
  return level > 0
    ? (compressionLevels[level] ?? compressionLevels[1])
    : undefined;
}
