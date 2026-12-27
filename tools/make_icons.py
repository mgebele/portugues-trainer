"""Erzeugt die App-Symbole (dunkle Flaeche, weisses P)."""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

out = Path(__file__).resolve().parent.parent / "app" / "icons"
out.mkdir(exist_ok=True)
for size in (192, 512):
    image = Image.new("RGB", (size, size), "#101114")
    font = ImageFont.load_default(size=int(size * 0.6))
    ImageDraw.Draw(image).text((size / 2, size / 2), "P", font=font, fill="#ffffff", anchor="mm")
    image.save(out / f"icon-{size}.png")
