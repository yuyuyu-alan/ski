"""Convert Jinglun Yu's S1C2 Xsens trial into board-relative motion at 120 Hz.

Run with Python 3.10+ and the original workbook path. See CREDITS.txt for
source, attribution, and how the two event frames were picked.
"""
from hashlib import sha256
from math import dist, exp, hypot, isfinite
from pathlib import Path
from xml.etree.ElementTree import iterparse
from zipfile import ZipFile
import json
import sys

SOURCE_HASH = "7d82bbc46e846d907eb341de9f3259d53fff8208a8b31c066e085a062ea6bad1"
SOURCE_HZ, HZ = 240, 120
STRIDE = SOURCE_HZ // HZ
RADIUS = 18
EVENTS = {"takeoff": (3318, -1.5, .30), "landing": (3590, -.35, 1.5)}
# In MVN, each segment position identifies the proximal end of that
# segment. For instance, the Upper Arm origin gives the shoulder joint.
JOINTS = (0, 6, 12, 8, 13, 9, 14, 10, 20, 16)
NAMES = ("pelvis", "head", "leftShoulder", "rightShoulder", "leftElbow",
         "rightElbow", "leftWrist", "rightWrist", "leftKnee", "rightKnee")


def frames(workbook, sheet, first, last, width):
    """Read dense numeric rows of this particular checksum-pinned workbook."""
    rows = {}
    with workbook.open(f"xl/worksheets/sheet{sheet}.xml") as stream:
        for _, row in iterparse(stream):
            if not row.tag.endswith("}row"):
                continue
            frame = int(row.attrib["r"]) - 2
            if frame > last:
                break
            if frame >= first:
                values = [float(c.findtext("{*}v")) for c in row]
                if len(values) != 1 + width * 24 or values[0] != frame:
                    raise ValueError(f"Unexpected data in sheet {sheet}, frame {frame}")
                rows[frame] = [values[i:i+width] for i in range(1, len(values), width)]
            row.clear()
    return rows


def cross(a, b):
    x, y, z = a
    u, v, w = b
    return y*w-z*v, z*u-x*w, x*v-y*u


def unit(v):
    length = hypot(*v)
    if length < 1e-6:
        raise ValueError("Degenerate board axis")
    return tuple(x/length for x in v)


def foot_up(q):
    # Rotate each boot's local +Z normal into the MVN world frame.
    w, x, y, z = unit(q)
    return 2*(x*z + w*y), 2*(y*z - w*x), 1-2*(x*x + y*y)


def board_pose(positions, orientations):
    # Goofy stance. +X runs from the left ankle towards the right ankle.
    left, right = positions[21], positions[17]
    origin = [(a+b)*.5 for a, b in zip(left, right)]
    x = unit([b-a for a, b in zip(left, right)])
    normals = zip(foot_up(orientations[17]), foot_up(orientations[21]))
    z = unit(cross(x, [a+b for a, b in normals]))
    y = cross(z, x)
    return [sum((p-o)*d for p, o, d in zip(positions[j], origin, axis))
            for j in JOINTS for axis in (x, y, z)]


def bake(path):
    digest = sha256()
    with path.open("rb") as stream:
        while chunk := stream.read(1024*1024):
            digest.update(chunk)
    if digest.hexdigest() != SOURCE_HASH:
        raise ValueError("Expected the original S1C2.xlsx linked in CREDITS.txt")

    first = min(i + round(t*SOURCE_HZ) for i, t, _ in EVENTS.values()) - RADIUS
    last = max(i + round(t*SOURCE_HZ) for i, _, t in EVENTS.values()) + RADIUS
    with ZipFile(path) as workbook:
        orientations = frames(workbook, 3, first, last, 4)
        positions = frames(workbook, 5, first, last, 3)
    poses = {i: board_pose(positions[i], orientations[i]) for i in range(first, last+1)}

    # Symmetric Gaussian smoothing in board space avoids shifting the timing
    # and keeps the halfpipe's 360-degree spin out of the game animation.
    offsets = range(-RADIUS, RADIUS+1)
    weights = [exp(-.5*(k/5.5)**2) for k in offsets]
    total = sum(weights)

    def sample(i):
        columns = zip(*(poses[i+k] for k in offsets))
        return [round(sum(a*b for a, b in zip(values, weights))/total, 5)
                for values in columns]

    result = {"hz": HZ, "sourceHz": SOURCE_HZ, "joints": NAMES}
    for name, (event, start, end) in EVENTS.items():
        indices = range(event + round(start*SOURCE_HZ), event + round(end*SOURCE_HZ)+1, STRIDE)
        rows = [sample(i) for i in indices]
        if not all(isfinite(v) for row in rows for v in row):
            raise ValueError("Non-finite motion channel")
        print(f"{name}: {len(rows)} poses, event {event}/{SOURCE_HZ} s, "
              f"mean stance {sum(dist(positions[i][17], positions[i][21]) for i in indices)/len(indices):.3f} m")
        result[name] = {"eventFrame": event, "start": start, "rows": rows}
    return result


if __name__ == "__main__":
    data = bake(Path(sys.argv[1]))
    output = Path(__file__).with_name("sample.json")
    output.write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8")
