"""Build the Earth texture set from the NASA originals (public domain).
Download these into <nasa_dir> first (base https://assets.science.nasa.gov/content/dam/science/esd/eo/):
  day.jpg   images/bmng/bmng-base/june/world.200406.3x21600x10800.jpg       (Blue Marble NG, June 2004)
  night.jpg images/imagerecords/144000/144898/BlackMarble_2016_3km.jpg       (Black Marble 2016)
  elev.jpg  images/bmng/topography/gebco_08_rev_elev_21600x10800.jpg         (GEBCO elevation)
  bath.jpg  images/bmng/bathymetry/gebco_08_rev_bath_21600x10800.jpg         (GEBCO bathymetry, used as ocean mask)
Clouds come from the B channel of the previous three.js packed map (also NASA Blue Marble).
Usage: python -I make_textures.py <nasa_dir> <old_packed_4096.jpg> <out_dir>
Outputs, for N in 2048, 4096 and 8192:
  earth_day_N.webp    Blue Marble Next Generation, June 2004 (no baked relief shading)
  earth_night_N.webp  Black Marble 2016 (VIIRS city lights)
  earth_relief_N.webp R = elevation (GEBCO), G = roughness (low on oceans), B = clouds
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None
src, old_packed, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
out.mkdir(parents=True, exist_ok=True)


def load(name, size, mode="RGB"):
    im = Image.open(src / name)
    # JPEG DCT scaling: decode at half or quarter size directly, far lighter on memory.
    im.draft(mode, (size * 2, size))
    return im.convert(mode).resize((size, size // 2), Image.LANCZOS)


clouds_old = Image.open(old_packed).split()[2]

for n in (2048, 4096, 8192):
    day = load("day.jpg", n)
    # Light sharpening to keep coastlines crisp after the down-scale.
    day = day.filter(ImageFilter.UnsharpMask(radius=1.2, percent=40, threshold=2))
    day.save(out / f"earth_day_{n}.webp", quality=88, method=6)

    night = load("night.jpg", n)
    night.save(out / f"earth_night_{n}.webp", quality=86, method=6)

    elev = np.asarray(load("elev.jpg", n, "L"), dtype=np.float32) / 255.0
    # A touch of blur so JPEG blocks of the source do not show up as fake relief.
    elev_im = Image.fromarray((elev * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8 * n / 4096))
    bath = np.asarray(load("bath.jpg", n, "L"), dtype=np.float32)
    ocean = (bath < 245).astype(np.float32)
    ocean_im = Image.fromarray((ocean * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.0 * n / 4096))
    ocean = np.asarray(ocean_im, dtype=np.float32) / 255.0
    rough = 0.82 * (1 - ocean) + 0.08 * ocean
    clouds = clouds_old.resize((n, n // 2), Image.LANCZOS)
    packed = Image.merge("RGB", (elev_im, Image.fromarray((rough * 255).astype(np.uint8)), clouds))
    packed.save(out / f"earth_relief_{n}.webp", quality=92, method=6)
    print("done", n)
