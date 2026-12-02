"""Pin source volumes and resolve EPUB spine members without using local paths in the index."""

from dataclasses import dataclass
from html.entities import html5
from io import BytesIO
import hashlib
from pathlib import PurePosixPath
import re
from urllib.parse import unquote
from xml.etree import ElementTree as XML
from zipfile import ZipFile


@dataclass(frozen=True)
class Edition:
    volume: int
    title: str
    translator: str
    first: int
    last: int
    sha256: str


EDITIONS = (
    Edition(1, "The Golden Days", "David Hawkes", 1, 26,
            "30936c264855f9591c890da3aa40e678236e5fcc503d3f49a4e5bcd010ac1b2b"),
    Edition(2, "The Crab-Flower Club", "David Hawkes", 27, 53,
            "a06abfad66667b75325233d9a887b60c78689f0a655d25a99bd5b9659d972654"),
    Edition(3, "The Warning", "David Hawkes", 54, 80,
            "feec8b58c054a62c59ee962c864b31dc52f0a36eda609f9b2e9a4ddc28423d41"),
    Edition(4, "The Debt of Tears", "John Minford", 81, 98,
            "06364849c4284eebcd2301c807ffa655760c9cbf9186ae61d715eafeb2f6aff7"),
    Edition(5, "The Dreamer Wakes", "John Minford", 99, 120,
            "570aaaa752dd5330bb45b16de25fbc4310eec636a8e023f7b7be98ad6a107143"),
)


def open_editions(paths):
    """Hash the exact bytes subsequently read. File order and names do not identify a volume."""
    by_digest = {edition.sha256: edition for edition in EDITIONS}
    sources = {}
    for path in sorted(paths):
        epub = path.read_bytes()
        edition = by_digest.get(hashlib.sha256(epub).hexdigest())
        if not edition:
            raise ValueError(f"Not a pinned Stone Atlas EPUB: {path.name}")
        if edition.volume in sources:
            raise ValueError(f"Duplicate source for Volume {edition.volume}")
        sources[edition.volume] = (edition, ZipFile(BytesIO(epub)))
    if set(sources) not in ({1}, {edition.volume for edition in EDITIONS}):
        raise ValueError("Supply Volume I alone for a legacy build, or all five pinned EPUBs.")
    return dict(sorted(sources.items()))


def spine_paths(book):
    container = XML.fromstring(book.read("META-INF/container.xml"))
    package_path = PurePosixPath(container.find(".//{*}rootfile").attrib["full-path"])
    package = XML.fromstring(book.read(str(package_path)))
    items = {item.attrib["id"]: unquote(item.attrib["href"])
             for item in package.findall("{*}manifest/{*}item")}
    for ref in package.findall("{*}spine/{*}itemref"):
        yield str(package_path.parent / items[ref.attrib["idref"]])


XML_ENTITIES = {"amp", "lt", "gt", "apos", "quot"}


def epub_xml(book, path, entities):
    """Some XHTML files have HTML entities but no declarations; record the same fixes for the browser."""
    def normalize(match):
        name = match[1]
        if name in XML_ENTITIES or f"{name};" not in html5:
            return match[0]
        replacement = "".join(f"&#{ord(char)};" for char in html5[f"{name};"])
        entities[name] = replacement
        return replacement

    return XML.fromstring(re.sub(r"&([A-Za-z][A-Za-z0-9]+);", normalize, book.read(path).decode("utf-8-sig")))


def passage_locators(body):
    """Address paragraphs and standalone verse blocks by ID or descendant ordinal."""
    for ordinal, node in enumerate(body.iter()):
        tag = node.tag.rsplit("}", 1)[-1]
        if tag == "p" or (tag == "blockquote" and node.find(".//{*}p") is None):
            yield node, node.get("id") or f"e:{ordinal}"
