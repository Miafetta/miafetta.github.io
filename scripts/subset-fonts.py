"""Build the site's WOFF2 files from the official upstream font releases."""

import argparse
import re
from collections import Counter
from itertools import batched, groupby
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "src"
ASSETS = SOURCE / "assets" / "fonts"
STYLES = SOURCE / "styles" / "fonts.css"
FALLBACK_STYLES = SOURCE / "styles" / "fonts-fallback.css"

FACES = [
    ("Inter", "inter", "100 900", "normal", "InterVariable.ttf", "latin"),
    ("Inter", "inter", "100 900", "italic", "InterVariable-Italic.ttf", "latin"),
    ("Miafetta Sans SC", "miafetta-sans-sc", "250 900", "normal", "SourceHanSansSC-VF.ttf", "ui"),
    ("JetBrains Mono", "jetbrains-mono", "100 800", "normal", "JetBrainsMono[wght].ttf", "latin"),
    ("JetBrains Mono", "jetbrains-mono", "100 800", "italic", "JetBrainsMono-Italic[wght].ttf", "latin"),
    ("Maple Mono NF CN", "maple-mono-nf-cn", "400", "normal", "MapleMono-NF-CN-Regular.ttf", "code"),
    ("Maple Mono NF CN", "maple-mono-nf-cn", "700", "normal", "MapleMono-NF-CN-Bold.ttf", "code"),
    ("Maple Mono NF CN", "maple-mono-nf-cn", "400", "italic", "MapleMono-NF-CN-Italic.ttf", "code"),
]


def unicode_ranges(points):
    ranges = []
    for _, run in groupby(enumerate(sorted(points)), lambda item: item[1] - item[0]):
        start, *rest = [point for _, point in run]
        ranges.append(f"U+{start:X}-{rest[-1]:X}" if rest else f"U+{start:X}")
    return ",".join(ranges)


def is_private_use(point):
    return 0xE000 <= point <= 0xF8FF or 0xF0000 <= point <= 0x10FFFD


def character_groups(coverage):
    latin = set(range(0x20, 0x100))
    # Keep common Western punctuation with the Latin faces.
    latin.update(range(0x2000, 0x2070))
    latin.update(range(0x20A0, 0x20D0))
    latin_ext = set(range(0x100, 0x250)) | set(range(0x300, 0x370)) | set(range(0x1E00, 0x1F00))
    if coverage == "latin":
        yield "latin", latin
        yield "latin-ext", latin_ext
        return

    western = latin | latin_ext
    posts = [path.read_text(encoding="utf-8") for path in sorted((SOURCE / "content").rglob("*.md"))]
    ui_chars = set()
    if coverage == "code":
        # Code uses a much smaller CJK set than the surrounding article text.
        code = re.compile(r"(?ms)^[ \t]*(`{3,}|~{3,}).*?^[ \t]*\1[ \t]*$|`+[^`\n]+`+")
        posts = [
            "".join(match.group() for match in code.finditer(post))
            for post in posts
        ]
    else:
        for path in sorted(SOURCE.rglob("*")):
            if path.suffix in {".astro", ".svelte", ".ts"} and (
                path.parent.name != "languages" or path.stem in {"en", "zh_CN"}
            ):
                ui_chars.update(map(ord, path.read_text(encoding="utf-8")))
        for post in posts:
            normalized = post.replace("\r\n", "\n")
            if normalized.startswith("---\n"):
                ui_chars.update(map(ord, normalized.split("---\n", 2)[1]))
        ui_chars = {point for point in ui_chars if point >= 0x100} - western
        yield "ui", ui_chars

    article = Counter(point for post in posts for point in map(ord, post)
                      if point >= 0x100 and not is_private_use(point))
    uncovered = western | ui_chars
    remaining = [point for point, _ in article.most_common() if point not in uncovered]
    for index, points in enumerate(batched(remaining, 350), 1):
        yield f"posts-{index}", set(points)
    uncovered.update(remaining)

    # Keep common Chinese input available even when a character is absent from the posts.
    gb2312 = set()
    for lead in range(0xB0, 0xF8):
        for trail in range(0xA1, 0xFF):
            character = bytes((lead, trail)).decode("gb2312", errors="ignore")
            if character:
                gb2312.add(ord(character))
    for index, points in enumerate(batched(sorted(gb2312 - uncovered), 750), 1):
        yield f"cjk-{index}", set(points)


def write_face(source, family, slug, weight, style, coverage, groups):
    with TTFont(source, lazy=True) as font:
        cmap = font.getBestCmap()
        if family == "JetBrains Mono" or coverage == "code":
            chars, advance = ("Mi0. ", 0.6) if coverage == "latin" else ("中文码", 1.2)
            em = font["head"].unitsPerEm
            widths = font["hmtx"].metrics
            assert all(widths[cmap[ord(char)]][0] / em == advance for char in chars)
        if coverage == "code" and (weight, style) == ("400", "normal"):
            # A single Powerline glyph should not pull in the entire Nerd Fonts set.
            nerd = {point for point in cmap if is_private_use(point)}
            powerline = nerd.intersection(range(0xE0A0, 0xE0D8))
            groups = [*groups, ("nerd-powerline", powerline)]
            groups.extend((f"nerd-{index}", set(points))
                          for index, points in enumerate(batched(sorted(nerd - powerline), 768), 1))

    for group, points in groups:
        if group.startswith("cjk-") and coverage == "code" and (weight, style) != ("400", "normal"):
            continue
        covered = points.intersection(cmap)
        if not covered:
            continue
        filename = f"{slug}-{weight.replace(' ', '-')}-{style}-{group}.woff2"
        with TTFont(source, lazy=True, recalcTimestamp=False) as font:
            options = subset.Options()
            options.hinting = False
            options.layout_features = ["*"]
            options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14, 16, 17]
            options.drop_tables.append("meta")
            if source.name == "SourceHanSansSC-VF.ttf":
                # Adobe reserves "Source" for the unmodified font.
                options.name_languages = ["*"]
                options.name_IDs.extend([7, 8, 9, 10, 11])
                ps_names = {3, 6, 25} | {face.postscriptNameID for face in font["fvar"].instances}
                for name in font["name"].names:
                    if name.nameID in {1, 4, 16, 21}:
                        name.string = family
                    if name.nameID in ps_names:
                        name.string = name.toUnicode().replace("SourceHanSansSCVF", "MiafettaSansSC")
            subsetter = subset.Subsetter(options=options)
            subsetter.populate(unicodes=covered)
            subsetter.subset(font)
            font.flavor = "woff2"
            font.save(ASSETS / filename)
        yield filename, (
            "@font-face {\n"
            f'    font-family: "{family}";\n'
            f"    font-style: {style};\n"
            f"    font-weight: {weight};\n"
            "    font-display: swap;\n"
            f'    src: url("../assets/fonts/{filename}") format("woff2");\n'
            f"    unicode-range: {unicode_ranges(covered)};\n"
            "}\n"
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("font_directory", type=Path)
    args = parser.parse_args()
    for _, _, _, _, source, _ in FACES:
        if not (args.font_directory / source).is_file():
            parser.error(f"missing {source}")
    ASSETS.mkdir(parents=True, exist_ok=True)
    previous = set()
    for style_file in (STYLES, FALLBACK_STYLES):
        if style_file.exists():
            previous.update(re.findall(r"\.\./assets/fonts/([\w-]+\.woff2)", style_file.read_text(encoding="utf-8")))
    header = "/* Generated by scripts/subset-fonts.py. See public/licenses for font notices. */\n"
    core_rules = [header]
    fallback_rules = [header]
    generated = set()
    groups = {coverage: list(character_groups(coverage)) for coverage in ("latin", "ui", "code")}
    for family, slug, weight, style, source, coverage in FACES:
        face = args.font_directory / source
        for filename, rule in write_face(face, family, slug, weight, style, coverage, groups[coverage]):
            generated.add(filename)
            if "-cjk-" in filename or "-nerd-" in filename:
                fallback_rules.append(rule)
            else:
                core_rules.append(rule)
    STYLES.write_text("\n".join(core_rules), encoding="utf-8", newline="\n")
    FALLBACK_STYLES.write_text("\n".join(fallback_rules), encoding="utf-8", newline="\n")
    for filename in previous - generated:
        (ASSETS / filename).unlink(missing_ok=True)


if __name__ == "__main__":
    main()
