// Repository-native geometric icon: crossed shinai, inside the maskable safe area.
import {deflateSync} from 'node:zlib';
import {writeFile} from 'node:fs/promises';
function crc32(bytes) {let c = 0xffffffff; for (const b of bytes) {c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));} return (c ^ 0xffffffff) >>> 0;}
function chunk(type, bytes) {const tag = Buffer.from(type); const size = Buffer.alloc(4); size.writeUInt32BE(bytes.length); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([tag, bytes]))); return Buffer.concat([size, tag, bytes, crc]);}
function icon(size) {
  const rows = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + .5) / size, v = (y + .5) / size;
    const a = Math.abs(u - v) < .035 && u > .26 && u < .74;
    const b = Math.abs(u + v - 1) < .035 && u > .26 && u < .74;
    const guard = v > .58 && v < .62 && (u > .26 && u < .43 || u > .57 && u < .74);
    const color = a || b || guard ? [243, 229, 192] : [36, 70, 92];
    const offset = y * (size * 3 + 1) + 1 + x * 3;
    rows.set(color, offset);
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(size); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
for (const [name, size] of [['icon-192',192],['icon-512',512],['maskable-512',512],['apple-touch-icon',180]]) await writeFile(`web/public/icons/${name}.png`, icon(size));
