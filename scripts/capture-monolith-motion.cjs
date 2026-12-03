const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { crc32 } = require("node:zlib");

// Store real Electron PNG captures in an animated PNG, without a video encoder or new dependency.
function chunk(type, data) {
  const name = Buffer.from(type, "ascii");
  const result = Buffer.alloc(data.length + 12);
  result.writeUInt32BE(data.length, 0);
  name.copy(result, 4);
  data.copy(result, 8);
  result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4);
  return result;
}

function readFrame(png) {
  const blocks = [];
  for (let offset = 8; offset + 12 <= png.length; ) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("ascii", offset + 4, offset + 8);
    blocks.push({ type, data: png.subarray(offset + 8, offset + 8 + length) });
    offset += length + 12;
    if (type === "IEND") break;
  }
  const header = blocks.find((block) => block.type === "IHDR").data;
  assert.ok([2, 6].includes(header[9]), "Expected a truecolor Electron screenshot");
  return { header, image: blocks.filter((block) => block.type === "IDAT").map((block) => block.data) };
}

async function captureMonolithMotion(page, outDir) {
  const scene = page.locator("[data-newgen-atmosphere]");
  await scene.waitFor({ state: "visible" });
  const fog = scene.locator(":scope > div");
  const readMotion = () =>
    fog.evaluate((element) => {
      const style = getComputedStyle(element);
      return { animation: style.animationName, transform: style.transform };
    });
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal((await readMotion()).animation, "none", "Reduced motion must keep the same scene static");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const start = await readMotion();
  assert.notEqual(start.animation, "none", "Normal motion should animate the single fog layer");
  const frames = [];
  for (let index = 0; index < 12; index += 1) {
    frames.push(readFrame(await page.screenshot({ fullPage: false })));
    if (index < 11) await page.waitForTimeout(750);
  }
  const end = await readMotion();
  assert.notEqual(start.transform, end.transform, "Fog must actually move during the recording");

  const header = frames[0].header;
  const control = Buffer.alloc(8);
  control.writeUInt32BE(frames.length, 0);
  const blocks = [Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header), chunk("acTL", control)];
  let sequence = 0;
  for (const [index, frame] of frames.entries()) {
    assert.ok(header.equals(frame.header), "Electron viewport must remain unchanged");
    const timing = Buffer.alloc(26);
    timing.writeUInt32BE(sequence++, 0);
    header.copy(timing, 4, 0, 8);
    timing.writeUInt16BE(750, 20);
    timing.writeUInt16BE(1000, 22);
    blocks.push(chunk("fcTL", timing));
    for (const data of frame.image) {
      if (index === 0) {
        blocks.push(chunk("IDAT", data));
      } else {
        const frameData = Buffer.alloc(data.length + 4);
        frameData.writeUInt32BE(sequence++, 0);
        data.copy(frameData, 4);
        blocks.push(chunk("fdAT", frameData));
      }
    }
  }
  blocks.push(chunk("IEND", Buffer.alloc(0)));
  fs.writeFileSync(path.join(outDir, "monolith-motion-9s.png"), Buffer.concat(blocks));
}

module.exports = { captureMonolithMotion };
