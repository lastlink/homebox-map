// Reads a label's QR code back with an independent decoder: the label's path of unit squares is drawn into an image
// (several pixels a module, white around it) and handed to jsQR.
import jsQR from 'jsqr'

export function decode(path: string, size: number, scale = 6): string | null {
  const px = (size + 8) * scale
  const rgba = new Uint8ClampedArray(px * px * 4).fill(255)
  for (const [, x, y] of path.matchAll(/M(\d+) (\d+)/g)) {
    for (let dy = 0; dy < scale; dy++) {
      for (let dx = 0; dx < scale; dx++) {
        const i = (((Number(y) + 4) * scale + dy) * px + (Number(x) + 4) * scale + dx) * 4
        rgba[i] = rgba[i + 1] = rgba[i + 2] = 0
      }
    }
  }
  return jsQR(rgba, px, px)?.data ?? null
}
