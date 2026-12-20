// Build the orbital close-up maps from NASA Blue Marble C1, GEBCO and
// Terra MODIS reflectance. Run in web/ with Node and sharp installed.
// node scripts/make_orbital_maps.mjs /path/to/inputs
// Download the first three filenames below from the NASA Blue Marble
// Next Generation archive at https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/
//   bmng-base/june/world.200406.3x21600x21600.C1.jpg
//   topography/gebco_08_rev_elev_C1_grey_geo.jpg
//   bathymetry/gebco_08_rev_bath_C1_grey_geo.jpg
// Save the following NASA GIBS response as modis-hd-2024-07-03.jpg
// https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=MODIS_Terra_CorrectedReflectance_TrueColor&STYLES=&SRS=EPSG:4326&BBOX=0,22,28,50&WIDTH=4096&HEIGHT=4096&FORMAT=image/jpeg&TIME=2024-07-03
import sharp from "sharp";
import { join } from "node:path";

const source = process.argv[2];
const target = "public/textures";
// The source C1 represents 0–90°E and 0–90°N. The opening region is
// 0–28°E, 22–50°N, identical to the EPSG:4326 bounds of the MODIS layer.
function region(file, scale) {
  return sharp(join(source, file), { limitInputPixels: 21600 ** 2 })
    .extract({ left: 0, top: 40 * scale, width: 28 * scale, height: 28 * scale });
}

const size = 4096;
const day = await region("world.200406.3x21600x21600.C1.jpg", 240)
  .resize(size).removeAlpha().raw().toBuffer();
const elevation = await region("gebco_08_rev_elev_C1_grey_geo.jpg", 120)
  .resize(size).greyscale().raw().toBuffer();
const bath = await region("gebco_08_rev_bath_C1_grey_geo.jpg", 120)
  .resize(size).greyscale().raw().toBuffer();
const modis = await sharp(join(source, "modis-hd-2024-07-03.jpg"))
  .resize(size).removeAlpha().raw().toBuffer();
const packed = Buffer.alloc(day.length);
const clamp = x => Math.min(1, Math.max(0, x));
for (let i = 0; i < size * size; i++) {
  const offset = 3 * i;
  const r = day[offset], g = day[offset+1], b = day[offset+2];
  // GEBCO alone confuses shallow shelves with land. The reflectance
  // of blue water is much lower in red than the surrounding coast.
  const ocean = clamp((b - r + 4) / 14) * clamp((45 - r) / 24);
  const shelf = clamp((bath[i] - 195) / 60);
  // A soft, achromatic cloud mask. Suppress sea glint, exclude no-data
  // swaths, and raise the threshold above reflective desert terrain.
  const white = Math.min(modis[offset], modis[offset+1], modis[offset+2]);
  const floor = Math.max(95, 31 + Math.min(r, g, b) * .95);
  const cloud = clamp((white - floor) / (245 - floor));
  packed[offset] = elevation[i];
  packed[offset+1] = Math.round(211 * (1 - ocean) + (15 + 43 * shelf) * ocean);
  packed[offset+2] = Math.round(255 * cloud);
}
const raw = { width: size, height: size, channels: 3 };
for (const n of [1024, 2048, 4096]) {
  const dayInfo = await sharp(day, { raw }).resize(n)
    .webp({ quality: 90, smartSubsample: true }).toFile(join(target, `med_day_${n}.webp`));
  const mapInfo = await sharp(packed, { raw }).resize(n)
    .webp({ quality: 94, smartSubsample: true }).toFile(join(target, `med_relief_${n}.webp`));
  console.log(n, dayInfo.size, mapInfo.size);
}
