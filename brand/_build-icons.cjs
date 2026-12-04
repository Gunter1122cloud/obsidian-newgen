/** Rebuild the desktop and website icons from the canonical NewGen SVGs. */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const sharp = require(path.join(ROOT, "website", "node_modules", "sharp"));
const mark = path.join(__dirname, "newgen-icon.svg");
const logo = path.join(__dirname, "newgen-logo.svg");
const transparent = { r: 0, g: 0, b: 0, alpha: 0 };

async function square(size) {
  return sharp(mark).resize(size, size, { fit: "contain", background: transparent }).png().toBuffer();
}

async function ico(sizes) {
  const images = await Promise.all(sizes.map(square));
  const header = Buffer.alloc(6 + sizes.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  for (let i = 0; i < sizes.length; i++) {
    const row = 6 + 16 * i;
    header[row] = sizes[i] === 256 ? 0 : sizes[i];
    header[row + 1] = header[row];
    header.writeUInt16LE(1, row + 4);
    header.writeUInt16LE(32, row + 6);
    header.writeUInt32LE(images[i].length, row + 8);
    header.writeUInt32LE(offset, row + 12);
    offset += images[i].length;
  }
  return Buffer.concat([header, ...images]);
}

async function main() {
  const web = path.join(ROOT, "website", "public");
  fs.writeFileSync(path.join(ROOT, "build", "icon.ico"), await ico([16, 24, 32, 48, 64, 128, 256]));
  fs.writeFileSync(path.join(web, "favicon.ico"), await ico([16, 32, 48]));
  for (const size of [32, 48, 192]) {
    fs.writeFileSync(path.join(web, `favicon-${size}x${size}.png`), await square(size));
  }
  fs.writeFileSync(path.join(web, "apple-touch-icon.png"), await square(180));
  fs.writeFileSync(path.join(ROOT, "src", "renderer", "public", "favicon.png"), await square(32));
  await sharp(logo)
    .resize(336)
    .png()
    .toFile(path.join(ROOT, "src", "renderer", "src", "assets", "brand", "newgen-logo.png"));
  fs.copyFileSync(logo, path.join(web, "assets", "newgen-logo.svg"));
  for (const old of [
    "brand/yark-icon.png",
    "brand/yark-logo.png",
    "src/renderer/src/assets/brand/yark-logo.png",
  ]) {
    fs.rmSync(path.join(ROOT, old), { force: true });
  }
  console.log("NewGen icon and logo assets rebuilt");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
