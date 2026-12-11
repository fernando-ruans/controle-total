from pathlib import Path
import sys
from PIL import Image

if len(sys.argv) < 2:
    raise SystemExit("Uso: python scripts/make-brand-assets.py CAMINHO_DA_LOGO.png")

SOURCE = Path(sys.argv[1])
OUT = Path("public/brand")
OUT.mkdir(parents=True, exist_ok=True)

source = Image.open(SOURCE).convert("RGBA")
full_crop = source.crop((43, 9, 1498, 984))
full = full_crop.copy()
full.thumbnail((480, 480), Image.Resampling.LANCZOS)
full.save(OUT / "logo.png", optimize=True)

icon = source.crop((470, 20, 1110, 560))
icon.thumbnail((160, 160), Image.Resampling.LANCZOS)
icon.save(OUT / "logo-icon.png", optimize=True)

reverse = Image.new("RGBA", full.size)
src = full.load()
dst = reverse.load()
cream = (255, 253, 247)
for y in range(full.height):
    for x in range(full.width):
        r, g, b, a = src[x, y]
        if a == 0:
            dst[x, y] = (0, 0, 0, 0)
        elif r > 175 and g < 175 and b < 125:
            dst[x, y] = (r, g, b, a)
        else:
            dst[x, y] = (*cream, a)
reverse.save(OUT / "logo-reverse.png", optimize=True)

favicon = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
icon.thumbnail((112, 112), Image.Resampling.LANCZOS)
favicon.alpha_composite(icon, ((128 - icon.width) // 2, (128 - icon.height) // 2))
favicon.save("public/favicon.png", optimize=True)
