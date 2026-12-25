"""Build the web version's data file and card art from the desktop app's sources.

Run from anywhere: python tools/build-web.py [--data-only]
Needs ImageMagick (`magick`) for the art.
"""
from __future__ import annotations

import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.deck import load_deck  # noqa: E402
from app.spreads import SPREADS  # noqa: E402

SIZES = {"small": (400, 78), "large": (800, 82)}  # width in px, WebP quality


def web_data() -> str:
    data = {
        "cards": [asdict(card) for card in load_deck(ROOT / "data")],
        "spreads": [
            {
                "name": spread.name,
                "label": spread.selector_label,
                "positions": spread.positions,
                "layout": spread.layout,
                "description": spread.description,
            }
            for spread in SPREADS
        ],
    }
    return json.dumps(data, ensure_ascii=False, indent=1) + "\n"


def convert(source: Path, target: Path, width: int, quality: int) -> None:
    subprocess.run(
        ["magick", str(source), "-strip", "-resize", f"{width}x", "-quality", str(quality), str(target)],
        check=True,
    )


def main() -> None:
    web = ROOT / "web"
    web.mkdir(exist_ok=True)
    (web / "data.json").write_text(web_data(), encoding="utf-8")
    if "--data-only" in sys.argv:
        return
    deck = ROOT / "assets" / "deck"
    sources = [deck / "card-back.png", *sorted((deck / "faces").glob("*.png"))]
    with ThreadPoolExecutor(8) as pool:
        jobs = []
        for name, (width, quality) in SIZES.items():
            folder = web / "cards" / name
            folder.mkdir(parents=True, exist_ok=True)
            jobs += [
                pool.submit(convert, source, folder / f"{source.stem}.webp", width, quality)
                for source in sources
            ]
        for job in jobs:
            job.result()
    for size in (192, 512):
        subprocess.run(
            ["magick", str(deck / "card-back.png"), "-strip", "-gravity", "center",
             "-crop", "1024x1024+0+0", "+repage", "-resize", f"{size}x{size}",
             str(web / f"icon-{size}.png")],
            check=True,
        )


if __name__ == "__main__":
    main()
