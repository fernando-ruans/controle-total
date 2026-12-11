from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parent.parent
logo = Image.open(root / "public/brand/logo-reverse.png").convert("RGBA")
logo.thumbnail((520, 520), Image.Resampling.LANCZOS)

canvas = Image.new("RGBA", (1600, 560), (14, 79, 101, 255))
draw = ImageDraw.Draw(canvas)
draw.rectangle((28, 28, 1572, 532), outline=(126, 162, 171, 150), width=2)
canvas.alpha_composite(logo, ((1600 - logo.width) // 2, (560 - logo.height) // 2))

out = root / "docs" / "readme-hero.png"
out.parent.mkdir(parents=True, exist_ok=True)
canvas.convert("RGB").save(out, optimize=True, quality=92)
