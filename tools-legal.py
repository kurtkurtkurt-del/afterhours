#!/usr/bin/env python3
"""afterhours — the operator's identity in the legal pages, filled in once.

impressum/, datenschutz/, agb/ and privacy/ are written out in full; the
only thing they leave open is who runs afterhours. That is four tokens,
the same four in every page and every language:

    [Vor- und Nachname]       first and last name
    [Straße und Hausnummer]   street and house number
    [PLZ und Ort]             postcode and town
    [E-Mail-Adresse]          the contact address

Until they are filled the pages carry a banner ("Muster — Platzhalter",
marked data-legal-template) and "· Entwurf / draft / taslak" after their
date. This tool puts the four values in, takes the banner and the draft
mark away, and can set the date:

  python3 tools-legal.py --check
        list what is still open, file by file; exit 1 while anything is

  python3 tools-legal.py --name "…" --street "…" --city "…" --email "…"
        fill every page; add --date 24.12.2026 to set "Stand:" as well,
        --dry to see what would change without writing

All or nothing: every file is worked out in memory first, and nothing is
written if a value is empty, if a token or any other [square bracket]
would be left on a page, or if a banner would stay. The values go into
public pages; run it when the pages are meant to go live, not before, and
never commit a half-filled state. Afterwards: python3 tools-site-check.py.

The tokens are not in lang/src/*.json today. If one ever is, it is filled
there too and the tool reminds you to run tools-lang.py.
"""
import argparse
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent

TOKENS = {
    "name": "[Vor- und Nachname]",
    "street": "[Straße und Hausnummer]",
    "city": "[PLZ und Ort]",
    "email": "[E-Mail-Adresse]",
}
PAGES = ["impressum/index.html", "datenschutz/index.html", "agb/index.html", "privacy/index.html"]
WORDS = sorted(p.relative_to(ROOT).as_posix() for p in (ROOT / "lang" / "src").glob("*.json"))
BUILT = ["lang/en.js", "lang/de.js", "lang/tr.js"]

BANNER = re.compile(r'[ \t]*<p class="legal-warning" data-legal-template>.*?</p>\n')
DATE_LINE = re.compile(r'(<p class="legal-date">)(.*?)(</p>)')
DRAFT = re.compile(r"\s*·\s*(?:Entwurf|draft|taslak)\s*$")
DAY = re.compile(r"\d{2}\.\d{2}\.\d{4}")
MAIN = re.compile(r"<main\b.*?</main>", re.S)
TAG = re.compile(r"<[^>]*>")
BRACKET = re.compile(r"\[[^\[\]\n]{1,80}\]")


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def open_points(rel, text):
    """What a reader would still see as unfinished in this file."""
    found = []
    for token in TOKENS.values():
        n = text.count(token)
        if n:
            found.append(f"{token} × {n}")
    if rel in PAGES:
        main = MAIN.search(text)
        visible = TAG.sub("", main.group(0) if main else text)
        for other in sorted(set(BRACKET.findall(visible)) - set(TOKENS.values())):
            found.append(f"another bracket: {other}")
        n = len(BANNER.findall(text))
        if n:
            found.append(f"template banner × {n}")
        n = sum(1 for _, body, _ in DATE_LINE.findall(text) if DRAFT.search(body))
        if n:
            found.append(f"draft mark after the date × {n}")
    return found


def check():
    dirty = 0
    for rel in PAGES + WORDS + BUILT:
        found = open_points(rel, read(rel))
        if found:
            dirty += 1
            print(rel)
            for line in found:
                print("  ·", line)
    if dirty:
        print(f"{dirty} file(s) still open — fill them with:")
        print('  python3 tools-legal.py --name "…" --street "…" --city "…" --email "…"')
        return 1
    print(f"clean: {len(PAGES)} pages, no token, no banner, no draft mark")
    return 0


def fill(values, day, dry):
    problems = []
    for key, value in values.items():
        if not value:
            problems.append(f"--{key} is empty")
        elif "[" in value or "]" in value or "\n" in value:
            problems.append(f"--{key} holds a bracket or a line break")
        elif value == TOKENS[key][1:-1]:
            problems.append(f"--{key} is the placeholder itself")
    if values["email"] and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", values["email"]):
        problems.append("--email does not look like an address")
    if day and not DAY.fullmatch(day):
        problems.append("--date wants DD.MM.YYYY")
    if problems:
        return refuse(problems)

    def stamp(match):
        body = DRAFT.sub("", match.group(2))
        if day:
            body = DAY.sub(day, body)
        return match.group(1) + body + match.group(3)

    out = {}
    seen = {key: 0 for key in TOKENS}
    for rel in PAGES + WORDS:
        text = before = read(rel)
        for key, token in TOKENS.items():
            seen[key] += text.count(token)
            safe = html.escape(values[key], quote=True)
            if rel in WORDS:                      # inside a JSON string
                safe = json.dumps(safe, ensure_ascii=False)[1:-1]
            text = text.replace(token, safe)
        if rel in PAGES:
            text = BANNER.sub("", text)
            text = DATE_LINE.sub(stamp, text)
        for line in open_points(rel, text):
            problems.append(f"{rel}: would still hold {line}")
        if text != before:
            out[rel] = text

    for key, n in seen.items():
        if not n:
            problems.append(f"{TOKENS[key]} is in no file: already filled? "
                            "(git checkout the pages to start over)")
    if problems:
        return refuse(problems)

    for rel, text in out.items():
        if not dry:
            (ROOT / rel).write_text(text, encoding="utf-8")
        print(("would write " if dry else "wrote ") + rel)
    print(", ".join(f"{TOKENS[k]} × {n}" for k, n in seen.items()))
    if any(rel in WORDS for rel in out):
        print("lang/src changed: run python3 tools-lang.py")
    if not dry:
        print("now: python3 tools-legal.py --check && python3 tools-site-check.py")
    return 0


def refuse(problems):
    print(f"nothing written — {len(problems)} problem(s):")
    for p in problems:
        print("  ·", p)
    return 1


def main():
    ap = argparse.ArgumentParser(description="fill the operator's identity into the legal pages")
    ap.add_argument("--check", action="store_true", help="list what is still open, write nothing")
    ap.add_argument("--name", help="for " + TOKENS["name"])
    ap.add_argument("--street", help="for " + TOKENS["street"])
    ap.add_argument("--city", help="for " + TOKENS["city"])
    ap.add_argument("--email", help="for " + TOKENS["email"])
    ap.add_argument("--date", help='set "Stand:" to this day, DD.MM.YYYY')
    ap.add_argument("--dry", action="store_true", help="work it all out, write nothing")
    args = ap.parse_args()

    given = {key: getattr(args, key) for key in TOKENS}
    if args.check:
        if any(v is not None for v in given.values()):
            ap.error("--check takes no values")
        return check()
    missing = [f"--{key}" for key, v in given.items() if v is None]
    if missing:
        ap.error("all four values are needed; missing " + ", ".join(missing) + " (or --check)")
    return fill({key: v.strip() for key, v in given.items()}, args.date, args.dry)


if __name__ == "__main__":
    sys.exit(main())
