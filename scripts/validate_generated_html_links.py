#!/usr/bin/env python3
import sys
import tempfile
import urllib.parse
from html.parser import HTMLParser
from pathlib import Path


class LinkParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.ids = set()

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if "id" in values:
            self.ids.add(values["id"])
        if "name" in values:
            self.ids.add(values["name"])
        if tag == "a" and "href" in values:
            self.links.append(values["href"])


def validate(root: Path) -> list[str]:
    root = root.resolve()
    errors = []
    files = sorted(root.rglob("*.html"))
    if not files:
        return [f"{root}: no generated HTML files found"]

    cache = {}
    for source in files:
        parser = LinkParser()
        try:
            parser.feed(source.read_text(encoding="utf-8"))
        except Exception as exc:
            errors.append(f"{source.relative_to(root)}: unable to read HTML: {exc}")
            continue

        for href in parser.links:
            if href.startswith(("http://", "https://", "mailto:", "tel:", "javascript:", "data:")):
                continue
            if href.startswith("//"):
                continue
            decoded = urllib.parse.unquote(href)
            path_part, _, fragment = decoded.partition("#")
            path_part = path_part.split("?", 1)[0]
            target = source if not path_part else (source.parent / path_part).resolve()
            try:
                target.relative_to(root)
            except ValueError:
                errors.append(f"{source.relative_to(root)}: link leaves output tree: {href}")
                continue
            if not target.is_file():
                errors.append(f"{source.relative_to(root)}: missing target '{path_part}'")
                continue
            if fragment and target.suffix.lower() == ".html":
                if target not in cache:
                    target_parser = LinkParser()
                    target_parser.feed(target.read_text(encoding="utf-8"))
                    cache[target] = target_parser.ids
                if fragment not in cache[target]:
                    errors.append(
                        f"{source.relative_to(root)}: missing fragment '#{fragment}' in "
                        f"{target.relative_to(root)}"
                    )
    return errors


def run_tests() -> None:
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        (root / "nested").mkdir()
        (root / "nested" / "target.html").write_text('<html><body><h2 id="valid-anchor">Target</h2></body></html>')
        (root / "nested" / "source.html").write_text(
            '<html><body><a href="target.html#valid-anchor">nested</a>'
            '<a href="target.html#removed-anchor">removed</a>'
            '<a href="https://example.com/page">external</a></body></html>'
        )
        errors = validate(root)
        assert any("removed-anchor" in error for error in errors), errors
        assert not any("example.com" in error for error in errors), errors
    print("Generated HTML link self-test passed.")


def main() -> int:
    if "--test" in sys.argv:
        run_tests()
        return 0
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("packages/sdk/docs")
    errors = validate(root)
    if errors:
        print("\n".join(errors))
        return 1
    print(f"All local links and fragments in {root} resolved successfully.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
