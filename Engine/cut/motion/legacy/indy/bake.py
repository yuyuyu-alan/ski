"""Bake a timing curve from Christian Merz's Figshare data.xlsx, version 1.

Usage and attribution are in CREDITS.txt. Python 3.10+, standard library only.
"""
from hashlib import sha256
import json
from math import exp, isfinite
from pathlib import Path
import sys
from xml.etree.ElementTree import fromstring
from zipfile import ZipFile

SOURCE_HASH = "a618cbb971bb9c143b28c1b2c8f84383d02bff16b2cf68fecfa0c6d47a783f22"
SIGMA, RADIUS, FADE = 4, 12, 12
STEPS = 80


def read_speed(path):
    if sha256(path.read_bytes()).hexdigest() != SOURCE_HASH:
        raise ValueError("Expected Christian Merz's original data.xlsx (see CREDITS.txt)")
    with ZipFile(path) as book:
        strings = fromstring(book.read("xl/sharedStrings.xml"))
        sheet = fromstring(book.read("xl/worksheets/sheet1.xml"))
    row = sheet.find(".//{*}row[@r='54']")
    cells = [c for c in row if c.find("{*}v") is not None]
    label = "".join(strings[int(cells[1].findtext("{*}v"))].itertext())
    if (label != "Crippler_indy_2 + Board" or len(cells) != 268
            or cells[3].get("r") != "D54" or cells[-1].get("r") != "JH54"):
        raise ValueError("Unexpected trial or frame range")
    speeds = [float(c.findtext("{*}v")) for c in cells[3:]]
    if not all(isfinite(v) and v > 0 for v in speeds):
        raise ValueError("Invalid scalar speed")
    return speeds


def filter_speed(speeds):
    weights = [exp(-0.5 * (k / SIGMA)**2) for k in range(RADIUS + 1)]
    last = len(speeds) - 1
    for i in range(last + 1):
        # Truncate and renormalize the Gaussian near either edge.
        indices = range(max(0, i - RADIUS), min(last, i + RADIUS) + 1)
        total = sum(speeds[j] * weights[abs(j-i)] for j in indices)
        mean = total / sum(weights[abs(j-i)] for j in indices)
        t = min(1, i / FADE, (last - i) / FADE)
        yield mean * t*t * (3 - 2*t)


def progress(speed):
    # Sample spacing cancels when the cumulative integral is normalized.
    area = [0.0]
    for a, b in zip(speed, speed[1:]):
        area.append(area[-1] + (a + b) / 2)
    result = [0]
    for k in range(1, STEPS):
        i, rem = divmod(k * (len(speed) - 1), STEPS)
        f = rem / STEPS
        # Complete the last partial trapezoid at the fractional sample.
        end = speed[i] + f * (speed[i+1] - speed[i])
        integral = area[i] + f * (speed[i] + end) / 2
        result.append(round(integral / area[-1], 7))
    result.append(1)
    if any(a >= b for a, b in zip(result, result[1:])):
        raise ValueError("Expected strictly increasing rotation progress")
    return result


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python3 bake.py /path/to/data.xlsx")
    curve = progress(list(filter_speed(read_speed(Path(sys.argv[1])))))
    output = Path(__file__).with_name("speed.json")
    output.write_text(json.dumps(curve, separators=(",", ":")) + "\n", encoding="utf-8")
