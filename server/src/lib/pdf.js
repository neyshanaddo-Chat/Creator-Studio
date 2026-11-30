/**
 * Minimal single-page PDF writer that places one JPEG (DCTDecode, no re-encoding) on a page
 * of the given size in points. Used for print-ready exports of designs rendered in the browser.
 */
export function jpegSize(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('Not a JPEG');
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC) carry the frame size.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7), components: buf[i + 9] };
    }
    i += 2 + len;
  }
  throw new Error('JPEG size not found');
}

export function jpegToPdf(jpeg, { widthPt, heightPt, title = 'Export' } = {}) {
  const { width, height, components } = jpegSize(jpeg);
  const W = +(widthPt ?? width * 0.75).toFixed(2);
  const H = +(heightPt ?? height * 0.75).toFixed(2);
  const colour = components === 1 ? '/DeviceGray' : components === 4 ? '/DeviceCMYK' : '/DeviceRGB';
  const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
  const safeTitle = String(title).replace(/[()\\\r\n]/g, '').slice(0, 120);
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
    null, // image stream
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    `<< /Title (${safeTitle}) /Producer (Creative Studio) >>`,
  ];
  const chunks = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'binary')];
  const offsets = [];
  let pos = chunks[0].length;
  objs.forEach((body, idx) => {
    offsets.push(pos);
    let part;
    if (body === null) {
      part = Buffer.concat([
        Buffer.from(`${idx + 1} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace ${colour} /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, 'binary'),
        jpeg, Buffer.from('\nendstream\nendobj\n', 'binary'),
      ]);
    } else part = Buffer.from(`${idx + 1} 0 obj\n${body}\nendobj\n`, 'binary');
    chunks.push(part);
    pos += part.length;
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
    + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${objs.length} 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'binary'));
  return Buffer.concat(chunks);
}
