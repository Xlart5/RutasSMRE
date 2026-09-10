const fs = require('fs');

const input = process.argv[2];
const outputPrefix = process.argv[3];
if (!input || !outputPrefix) {
  throw new Error('Uso: node extraer_imagenes_pdf.js archivo.pdf prefijo_salida');
}

const buffer = fs.readFileSync(input);
const text = buffer.toString('latin1');
let offset = 0;
let found = 0;

while (true) {
  const imageAt = text.indexOf('/Subtype /Image', offset);
  if (imageAt < 0) break;
  const objectStart = text.lastIndexOf('obj', imageAt);
  const streamStart = text.indexOf('stream', imageAt);
  const streamEnd = streamStart < 0 ? -1 : text.indexOf('endstream', streamStart);
  if (streamStart < 0 || streamEnd < 0) break;

  const header = text.slice(objectStart, streamStart);
  const lengthMatch = header.match(/\/Length\s+(\d+)/);
  const filter = header.match(/\/Filter\s+\/?([A-Za-z0-9]+)/);
  const width = header.match(/\/Width\s+(\d+)/);
  const height = header.match(/\/Height\s+(\d+)/);
  const dataStart = streamStart + 6 + (buffer[streamStart + 6] === 13 && buffer[streamStart + 7] === 10 ? 2 : buffer[streamStart + 6] === 10 ? 1 : 0);
  const length = lengthMatch ? Number(lengthMatch[1]) : streamEnd - dataStart;
  const dataEnd = Math.min(dataStart + length, streamEnd);
  const imageData = buffer.subarray(dataStart, dataEnd);
  const type = filter && filter[1] === 'DCTDecode' ? 'jpg' : 'bin';
  const output = `${outputPrefix}_${found + 1}.${type}`;
  fs.writeFileSync(output, imageData);
  console.log(`${output} filter=${filter ? filter[1] : 'none'} width=${width ? width[1] : '?'} height=${height ? height[1] : '?'} bytes=${imageData.length}`);
  found += 1;
  offset = streamEnd + 9;
}

console.log(`TOTAL=${found}`);
