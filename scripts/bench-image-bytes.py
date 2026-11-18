"""Representative local image benchmark. Requires Pillow; does not access Supabase."""
from io import BytesIO
from pathlib import Path
from statistics import median
from time import perf_counter
import json

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
CASES = [
    ("cover", ROOT / "public/assets/backgrounds/ordem-paranormal-mural.webp", (1600, 900), (460, 259)),
    ("token", ROOT / "public/assets/branding/mesa-logo.png", (512, 512), (320, 320)),
]


def encode(image, fmt, quality=None):
    output = BytesIO()
    options = {"quality": quality} if quality else {}
    image.save(output, format=fmt, **options)
    return output.getvalue()


def decode_ms(data):
    times = []
    for _ in range(9):
        started = perf_counter()
        with Image.open(BytesIO(data)) as image:
            image.load()
        times.append((perf_counter() - started) * 1000)
    return round(median(times), 2)


results = []
for name, path, full_size, thumb_size in CASES:
    with Image.open(path) as source:
        full = ImageOps.fit(source.convert("RGBA" if name == "token" else "RGB"), full_size, Image.Resampling.LANCZOS)
    old = encode(full, "PNG" if name == "token" else "WEBP", None if name == "token" else 90)
    newer = encode(full, "WEBP", 90)
    thumb = encode(ImageOps.fit(full, thumb_size, Image.Resampling.LANCZOS), "WEBP", 78)
    results.append({
        "profile": name,
        "sourceBytes": path.stat().st_size,
        "oldFullBytes": len(old),
        "newFullBytes": len(newer),
        "thumbnailBytes": len(thumb),
        "oldDecodeMs": decode_ms(old),
        "thumbnailDecodeMs": decode_ms(thumb),
    })
print(json.dumps(results, ensure_ascii=False, indent=2))
