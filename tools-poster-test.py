#!/usr/bin/env python3
"""afterhours — does a host poster lose the camera's notes before it goes up.

The posters bucket is public. A phone photo carries an Exif block: the
place it was taken (GPS), the phone, the time. host/host.js draws the
picked file again on a canvas and uploads only the fresh jpeg made from
that (AH.cleanPoster). This checks it in a real browser:

  1. builds a 2000 x 3000 jpeg with an Exif block (camera name + a GPS
     position) and confirms the checker sees both in it;
  2. opens a throwaway page in a headless Chrome / Edge that loads
     host/host.js and runs AH.cleanPoster on that file;
  3. the jpeg that comes back must carry no Exif / XMP block, no GPS,
     not the camera name; it must be a jpeg, at most 1440 wide and
     at most 3 MB (the bucket's limit);
  4. a file the browser cannot draw is refused, not passed on.

No server, nothing leaves the machine. Needs Pillow and a Chromium-type
browser (AH_BROWSER=/path overrides the search).
Exit 0 clean, 1 with a list, 2 when no browser was found.
"""
import base64, io, os, pathlib, re, shutil, struct, subprocess, sys, tempfile

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent
CAMERA = b"AfterhoursTestCam"
LAT, LNG = (48, 12, 1764), (11, 36, 4428)  # 48°12'17.64" N, 11°36'44.28" E (hundredths of a second)


def exif_block():
    """APP1 'Exif' with IFD0 (Make + GPS pointer) and a GPS IFD, big-endian."""
    make = CAMERA + b"\0"
    ifd0_at, ifd0_n = 8, 2
    make_at = ifd0_at + 2 + 12 * ifd0_n + 4
    gps_at = make_at + len(make) + (len(make) % 2)
    gps_n = 4
    lat_at = gps_at + 2 + 12 * gps_n + 4
    lng_at = lat_at + 24
    t = b"MM\x00\x2a" + struct.pack(">I", ifd0_at)
    t += struct.pack(">H", ifd0_n)
    t += struct.pack(">HHII", 0x010F, 2, len(make), make_at)  # Make
    t += struct.pack(">HHII", 0x8825, 4, 1, gps_at)  # GPSInfo
    t += struct.pack(">I", 0)
    t += make + b"\0" * (len(make) % 2)
    t += struct.pack(">H", gps_n)
    t += struct.pack(">HHI", 1, 2, 2) + b"N\0\0\0"  # GPSLatitudeRef
    t += struct.pack(">HHII", 2, 5, 3, lat_at)  # GPSLatitude
    t += struct.pack(">HHI", 3, 2, 2) + b"E\0\0\0"  # GPSLongitudeRef
    t += struct.pack(">HHII", 4, 5, 3, lng_at)  # GPSLongitude
    t += struct.pack(">I", 0)
    for d, m, s in (LAT, LNG):
        t += struct.pack(">IIIIII", d, 1, m, 1, s, 100)
    body = b"Exif\0\0" + t
    return b"\xff\xe1" + struct.pack(">H", len(body) + 2) + body


def photo_with_gps():
    img = Image.linear_gradient("L").resize((2000, 3000)).convert("RGB")
    out = io.BytesIO()
    img.save(out, "JPEG", quality=85)
    raw = out.getvalue()
    return raw[:2] + exif_block() + raw[2:]  # right after SOI


def segments(jpeg):
    """(marker, payload) for every segment before the image data."""
    out, i = [], 2
    while i + 4 <= len(jpeg) and jpeg[i] == 0xFF:
        marker = jpeg[i + 1]
        if marker == 0xDA:  # start of scan: the pixels follow
            break
        n = struct.unpack(">H", jpeg[i + 2:i + 4])[0]
        out.append((marker, jpeg[i + 4:i + 2 + n]))
        i += 2 + n
    return out


def notes_in(jpeg):
    """Everything a camera note could hide in; empty = clean."""
    found = []
    if jpeg[:2] != b"\xff\xd8":
        found.append("not a jpeg")
        return found
    for marker, payload in segments(jpeg):
        if marker == 0xE1 and payload.startswith(b"Exif\0\0"):
            found.append("exif block")
        elif marker == 0xE1:
            found.append("app1 block (xmp)")
    if CAMERA in jpeg:
        found.append("camera name")
    img = Image.open(io.BytesIO(jpeg))
    exif = img.getexif()
    if len(exif):
        found.append("exif tags: " + ", ".join(hex(k) for k in exif))
    if exif.get_ifd(0x8825):
        found.append("gps: " + str(dict(exif.get_ifd(0x8825))))
    return found


def browser():
    if os.environ.get("AH_BROWSER"):
        return os.environ["AH_BROWSER"]
    for p in (
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ):
        if os.path.exists(p):
            return p
    for name in ("google-chrome", "chromium", "chromium-browser", "microsoft-edge"):
        if shutil.which(name):
            return shutil.which(name)
    return None


PAGE = """<!doctype html><meta charset="utf-8"><body><pre id="out">waiting</pre><pre id="bad">waiting</pre>
<script src="%(host)s"></script>
<script>
const out = document.getElementById("out"), bad = document.getElementById("bad");
AH.cleanPoster(new File([new Uint8Array([255, 216, 1, 2, 3])], "broken.jpg", { type: "image/jpeg" }))
  .then(() => { bad.textContent = "taken"; }, () => { bad.textContent = "refused"; });
const bytes = Uint8Array.from(atob("%(b64)s"), (c) => c.charCodeAt(0));
const file = new File([bytes], "home.jpg", { type: "image/jpeg" });
AH.cleanPoster(file)
  .then((blob) => new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result); r.readAsDataURL(blob); }))
  .then((url) => { out.textContent = "ok " + url.split(",")[1]; })
  .catch((e) => { out.textContent = "error " + e; });
</script>"""


def main():
    problems = []
    original = photo_with_gps()
    seen = notes_in(original)
    print(f"  original: {len(original)} bytes, the checker finds: {', '.join(seen)}")
    if "exif block" not in seen or not any(s.startswith("gps") for s in seen):
        print("✗ the made-up photo does not carry its gps block, so the check would prove nothing")
        return 1

    exe = browser()
    if not exe:
        print("✗ no headless chrome / edge found (set AH_BROWSER)")
        return 2
    with tempfile.TemporaryDirectory() as tmp:
        page = pathlib.Path(tmp) / "poster.html"
        page.write_text(PAGE % {"host": (ROOT / "host" / "host.js").as_uri(), "b64": base64.b64encode(original).decode()})
        run = subprocess.run(
            [exe, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
             "--user-data-dir=" + str(pathlib.Path(tmp) / "profile"), "--allow-file-access-from-files",
             "--virtual-time-budget=15000", "--dump-dom", page.as_uri()],
            capture_output=True, text=True, timeout=120,
        )
    m = re.search(r'<pre id="out">(.*?)</pre>', run.stdout, re.S)
    said = m.group(1).strip() if m else ""
    if not said.startswith("ok "):
        print("✗ the browser did not hand back a poster: " + (said or run.stderr[-400:]))
        return 1
    b = re.search(r'<pre id="bad">(.*?)</pre>', run.stdout, re.S)
    if not b or b.group(1).strip() != "refused":
        problems.append("a file the browser cannot draw was not refused: " + (b.group(1).strip() if b else "no answer"))
    clean = base64.b64decode(said[3:])
    img = Image.open(io.BytesIO(clean))
    print(f"  redrawn: {len(clean)} bytes, {img.format} {img.size[0]} x {img.size[1]}")
    for s in notes_in(clean):
        problems.append("the redrawn poster still carries: " + s)
    if img.format != "JPEG":
        problems.append("the redrawn poster is not a jpeg: " + str(img.format))
    if img.size[0] > 1440:
        problems.append(f"the redrawn poster is {img.size[0]} wide, more than 1440")
    if len(clean) > 3 * 1024 * 1024:
        problems.append(f"the redrawn poster is {len(clean)} bytes, more than 3 MB")
    if problems:
        print("✗ " + str(len(problems)) + " problem(s):")
        for p in problems:
            print("  - " + p)
        return 1
    print("✓ poster redraw: no exif, no gps, no camera name; jpeg, ≤ 1440 wide, ≤ 3 MB; a broken file is refused")
    return 0


if __name__ == "__main__":
    sys.exit(main())
