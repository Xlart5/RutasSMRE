const fs = require('fs');
const zlib = require('zlib');
const { PNG } = require('C:\\Users\\braya\\AppData\\Local\\Temp\\opencode\\pptxgenjs\\node_modules\\pngjs');

const compressed = fs.readFileSync('F:\\proyecto dra grado\\unifranz_pdf_image_1.bin');
const rgb = zlib.inflateSync(compressed);
const width = 250;
const height = 246;
const png = new PNG({ width, height });

for (let i = 0; i < width * height; i += 1) {
  png.data[i * 4] = rgb[i * 3];
  png.data[i * 4 + 1] = rgb[i * 3 + 1];
  png.data[i * 4 + 2] = rgb[i * 3 + 2];
  png.data[i * 4 + 3] = 255;
}

png.pack().pipe(fs.createWriteStream('F:\\proyecto dra grado\\Logo_UNIFRANZ.png'));
