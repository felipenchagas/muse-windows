'use strict';
// Rewraps the Opus audio that Chromium's MediaRecorder writes in WebM into an Ogg Opus file,
// which is what WhatsApp expects for voice messages. The audio itself is not re-encoded.

// ---- WebM (EBML) reading ----
const IDS = { EBML: 0x1A45DFA3, Segment: 0x18538067, Tracks: 0x1654AE6B, TrackEntry: 0xAE, CodecID: 0x86, CodecPrivate: 0x63A2,
  Cluster: 0x1F43B675, SimpleBlock: 0xA3, BlockGroup: 0xA0, Block: 0xA1 };
const MASTERS = new Set([IDS.Segment, IDS.Tracks, IDS.TrackEntry, IDS.Cluster, IDS.BlockGroup]);

function readId(buf, pos) {
  const first = buf[pos]; let length = 1;
  while (length <= 4 && !(first & (0x80 >> (length - 1)))) length++;
  if (length > 4 || pos + length > buf.length) return null;
  let value = 0; for (let i = 0; i < length; i++) value = value * 256 + buf[pos + i];
  return { value, length };
}
function readSize(buf, pos) {
  const first = buf[pos]; let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  if (length > 8 || pos + length > buf.length) return null;
  let value = first & (0xFF >> length), unknown = value === (0xFF >> length);
  for (let i = 1; i < length; i++) { value = value * 256 + buf[pos + i]; if (buf[pos + i] !== 0xFF) unknown = false; }
  return { value: unknown ? -1 : value, length };
}
function demuxOpus(webm) {
  const packets = []; let head = null, codec = '';
  const walk = (start, end) => {
    let pos = start;
    while (pos < end) {
      const id = readId(webm, pos); if (!id) return;
      const size = readSize(webm, pos + id.length); if (!size) return;
      const body = pos + id.length + size.length;
      // Live recordings leave Segment and Cluster sizes "unknown": they run to the end.
      const bodyEnd = size.value < 0 ? end : Math.min(end, body + size.value);
      if (MASTERS.has(id.value)) walk(body, bodyEnd);
      else if (id.value === IDS.CodecID) codec = webm.toString('ascii', body, bodyEnd);
      else if (id.value === IDS.CodecPrivate) head = webm.subarray(body, bodyEnd);
      else if (id.value === IDS.SimpleBlock || id.value === IDS.Block) {
        const track = readSize(webm, body); if (!track) return;
        const flags = webm[body + track.length + 2];
        if ((flags & 0x06) === 0) packets.push(webm.subarray(body + track.length + 3, bodyEnd));
        else throw new Error('Gravação com formato não suportado.');
      }
      pos = bodyEnd;
    }
  };
  if (webm.readUInt32BE(0) !== IDS.EBML) throw new Error('A gravação não está em WebM.');
  walk(0, webm.length);
  if (codec && codec !== 'A_OPUS') throw new Error('A gravação não usa Opus.');
  if (!packets.length) throw new Error('A gravação está vazia.');
  return { head, packets };
}

// Samples (48 kHz) in one Opus packet, from its TOC byte (RFC 6716 §3.1).
function packetSamples(packet) {
  const toc = packet[0], config = toc >> 3;
  const ms = config < 12 ? [10, 20, 40, 60][config % 4] : config < 16 ? [10, 20][config % 2] : [2.5, 5, 10, 20][config % 4];
  const count = (toc & 3) === 0 ? 1 : (toc & 3) === 3 ? (packet[1] & 0x3F) : 2;
  return Math.round(count * ms * 48);
}

// ---- Ogg writing ----
const CRC = new Uint32Array(256).map((_, n) => { let c = n << 24; for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04C11DB7 : c << 1; return c >>> 0; });
function crc32(buf) { let crc = 0; for (const byte of buf) crc = ((crc << 8) ^ CRC[((crc >>> 24) ^ byte) & 0xFF]) >>> 0; return crc; }
function page(packets, { granule, serial, sequence, first, last }) {
  const lacing = [];
  for (const p of packets) { let n = p.length; while (n >= 255) { lacing.push(255); n -= 255; } lacing.push(n); }
  const header = Buffer.alloc(27 + lacing.length);
  header.write('OggS', 0, 'ascii'); header[4] = 0; header[5] = (first ? 2 : 0) | (last ? 4 : 0);
  header.writeBigInt64LE(BigInt(granule), 6); header.writeUInt32LE(serial, 14); header.writeUInt32LE(sequence, 18);
  header[26] = lacing.length; Buffer.from(lacing).copy(header, 27);
  const out = Buffer.concat([header, ...packets]);
  out.writeUInt32LE(crc32(out), 22);
  return out;
}
function opusHead(channels = 1) {
  const head = Buffer.alloc(19); head.write('OpusHead', 0, 'ascii'); head[8] = 1; head[9] = channels;
  head.writeUInt16LE(312, 10); head.writeUInt32LE(48000, 12); head.writeInt16LE(0, 16); head[18] = 0; return head;
}

function webmToOgg(webm) {
  const { head, packets } = demuxOpus(Buffer.from(webm));
  return muxOpus(head, packets);
}
function muxOpus(head, packets) {
  const serial = (Math.random() * 0xFFFFFFFF) >>> 0, vendor = Buffer.from('Revive Messenger');
  const tags = Buffer.concat([Buffer.from('OpusTags'), Buffer.from(Uint32Array.of(vendor.length).buffer), vendor, Buffer.alloc(4)]);
  const pages = [page([head?.toString('ascii', 0, 8) === 'OpusHead' ? head : opusHead()], { granule: 0, serial, sequence: 0, first: true }),
    page([tags], { granule: 0, serial, sequence: 1 })];
  let granule = 0, sequence = 2, batch = [], segments = 0;
  packets.forEach((packet, index) => {
    const needed = Math.floor(packet.length / 255) + 1;
    if (batch.length && segments + needed > 255) { pages.push(page(batch, { granule, serial, sequence: sequence++ })); batch = []; segments = 0; }
    batch.push(packet); segments += needed; granule += packetSamples(packet);
    if (index === packets.length - 1) pages.push(page(batch, { granule, serial, sequence: sequence++, last: true }));
  });
  return { ogg: Buffer.concat(pages), seconds: granule / 48000 };
}
module.exports = { muxOpus, webmToOgg, packetSamples, crc32 };
