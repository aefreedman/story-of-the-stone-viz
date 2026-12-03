"""Build the atlas from the five pinned Stone EPUBs without embedding their narrative prose."""

import argparse
from collections import Counter, defaultdict
import csv
from itertools import combinations
import json
from pathlib import Path
import re
from urllib.parse import urlsplit
from xml.etree import ElementTree as XML

from editions import epub_xml, open_editions, passage_locators, spine_paths


ROOT = Path(__file__).resolve().parent
DEFAULT_LIBRARY = Path(r"F:\Calibre\Calibre Portable\Calibre Library\Cao Xueqin")
DEFAULT_EDITION = DEFAULT_LIBRARY / "The Story of the Stone_ The Golden D (49)"
PROSE_CLASSES = {
    "EB01BodyTextLineSpace", "EB02BodyTextFullOut", "EB03BodyTextIndented",
    "EB29BodyTextIndentLineSpace",
}
NAME_PUNCTUATION = str.maketrans({"’": "'", "‘": "'", "‑": "-", "‐": "-"})
# Checked against this edition: people and similarly capitalized objects/phrases.
NON_PERSON = re.compile(r"\b(?:Crimson (?:Pearl|Joys)|Golden Days|Sunset (?:Glow|Studio)|playing Patience)\b")
# Errors in the chapter openings, checked against the EPUB’s contents and narrative.
TITLE_CORRECTIONS = {
    6: ("Jia Bao-ju", "Jia Bao-yu"),
    11: ("Jia Rut", "Jia Rui"),
    16: ("Jia Yuan-chm", "Jia Yuan-chun"),
    18: ("A. brief", "A brief"),
}


def read_json(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8"))


def load_roster():
    roster = read_json("roster.json")
    chinese = read_json("chinese-names.json")
    characters = {}
    base_aliases = {}
    for key, name, group, description, *other_names in roster["characters"]:
        if key in characters or group not in roster["groups"]:
            raise ValueError(f"Invalid character ID or group: {key}")
        names = [name, *other_names]
        characters[key] = dict(name=name, chinese=chinese[key], group=group,
                               description=description, aliases=names)
        for alias in names:
            normalized = alias.translate(NAME_PUNCTUATION)
            if normalized in base_aliases:
                raise ValueError(f"Alias must be unique: {alias}")
            base_aliases[normalized] = key
    if characters.keys() != chinese.keys():
        raise ValueError("Chinese names and roster must have the same IDs")
    later_aliases = load_later_cast(characters, roster["groups"])
    collections = roster["collections"]
    for key, (_, people) in collections.items():
        if key in roster["groups"] or len(people) != len(set(people)) or not set(people) <= characters.keys():
            raise ValueError(f"Invalid category: {key}")
    return roster["groups"], collections, characters, base_aliases, later_aliases


def load_later_cast(characters, groups):
    names = []
    seen = set()
    for item in read_json("later-cast.json"):
        key, name, group, description = (item[field] for field in ("id", "name", "group", "description"))
        if key in seen or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", key) or group not in groups:
            raise ValueError(f"Invalid later cast ID or group: {key}")
        if not name.strip() or not description.strip():
            raise ValueError(f"Later cast entry lacks a name or description: {key}")
        seen.add(key)
        person = characters.get(key)
        if person and (person["name"] != name or person["group"] != group):
            raise ValueError(f"Later alias extension changed a reviewed name or group: {key}")
        aliases = person["aliases"] if person else []
        for alias, first, last in item["matches"]:
            if not alias.strip() or not 1 <= first <= last <= 120:
                raise ValueError(f"Invalid chapter scope for cast alias: {key}, {alias}")
            names.append((alias.translate(NAME_PUNCTUATION), key, first, last))
            if alias not in aliases:
                aliases.append(alias)
        if not person:
            characters[key] = dict(name=name, chinese=item["chinese"], group=group,
                                   description=description, aliases=aliases)
    return names


def name_matchers(base_aliases, later_aliases):
    """Add chapter-scoped aliases to the base roster."""
    selectors = {}
    cache = {}
    for chapter in range(1, 121):
        aliases = dict(base_aliases)
        for name, person, first, last in later_aliases:
            if first <= chapter <= last:
                if name in aliases and aliases[name] != person:
                    raise ValueError(f"Ambiguous alias in chapter {chapter}: {name}")
                aliases[name] = person
        key = tuple(aliases.items())
        if key not in cache:
            # Prefer the longest whole name (e.g. Zhou Rui’s wife, not Zhou Rui).
            alternatives = "|".join(re.escape(alias) for alias in sorted(aliases, key=len, reverse=True))
            cache[key] = (aliases, re.compile(rf"(?<![\w-])(?:{alternatives})(?![\w-])"))
        selectors[chapter] = cache[key]
    return selectors


def load_family(characters, groups):
    family = read_json("family.json")
    for key, (name, chinese, group, description) in family.pop("people").items():
        if group not in groups:
            raise ValueError(f"Invalid genealogy entry: {key}")
        if key in characters:
            if characters[key]["name"] != name or characters[key]["group"] != group:
                raise ValueError(f"Promoted genealogy entry changed name or group: {key}")
        else:
            characters[key] = dict(name=name, chinese=[chinese] if chinese else [], group=group,
                                   description=description, aliases=[], referenceOnly=True)
    families = family["families"]
    for key, (parents, children, kind) in families.items():
        people = parents + children
        expected_parents = {"parent": 1, "adoption": 1, "marriage": 2, "concubinage": 2}
        if len(parents) != expected_parents[kind] or len(set(people)) != len(people):
            raise ValueError(f"Invalid family structure: {key}")
        if any(person not in characters for person in people):
            raise ValueError(f"Unknown person in family: {key}")
    for key, (_, root, family_ids, _) in family["branches"].items():
        remaining = set(family_ids)
        seen = set()

        def visit(person):
            if person in seen:
                raise ValueError(f"Repeated or cyclic descent for {person} in branch {key}")
            seen.add(person)
            for family_id in family_ids:
                parents, children, _ = families[family_id]
                if person in parents and family_id in remaining:
                    remaining.remove(family_id)
                    for child in children:
                        visit(child)

        visit(root)
        if root not in characters or remaining:
            raise ValueError(f"Disconnected genealogy branch: {key}")
    return family


def chapter_paths(book):
    for path in spine_paths(book):
        if match := re.search(r"/chapter(\d{3})\.xhtml$", path):
            yield int(match[1]), path


def paragraph_text(element, line_break=" "):
    """Flatten character markup while dropping note superscripts and preserving breaks."""
    parts = [element.text or ""]
    for child in element:
        tag = child.tag.rsplit("}", 1)[-1]
        if tag == "br":
            parts.append(line_break)
        elif tag != "sup":
            parts.append(paragraph_text(child, line_break))
        parts.append(child.tail or "")
    return "".join(parts)


def chapter_title(body, number):
    title = body.find("{*}p[@class='EB11SmallItalicHead']")
    if title is None:
        raise ValueError(f"Missing title for chapter {number}")
    lines = paragraph_text(title, line_break="\n").splitlines()
    # The first half wraps to two lines except in Chapters 5 and 12.
    split = 1 if number in {5, 12} else 2
    if len(lines) != (2 if number == 12 else split + 2):
        raise ValueError(f"Unexpected title line breaks for chapter {number}")
    halves = [" ".join(" ".join(part).split()) for part in (lines[:split], lines[split:])]
    if number in TITLE_CORRECTIONS:
        before, after = TITLE_CORRECTIONS[number]
        if not any(before in half for half in halves):
            raise ValueError(f"Chapter {number} no longer contains the expected heading typo: {before}")
        halves = [half.replace(before, after) for half in halves]
    return halves, title.attrib["id"]


def edition_errata(book, chapters):
    rows = []
    for number, (before, after) in TITLE_CORRECTIONS.items():
        chapter = chapters[number]
        location = f"{chapter['path']}#{chapter['titleAnchor']}"
        rows.append([f"Chapter heading · Ch. {number}", location, before, after,
                     "The atlas uses the corrected title. EPUB excerpts keep the original spelling."])
    for row in read_json("errata.json"):
        _, location, before, _, _ = row
        filename, anchor = location.split("#", 1)
        document = XML.fromstring(book.read(filename))
        element = document.find(f".//*[@id='{anchor}']")
        if element is None or before not in " ".join(paragraph_text(element).split()):
            raise ValueError(f"Erratum source text not found at {location}: {before}")
        rows.append(row)
    return [[*row, 1] for row in rows]


def later_errata(volume, book, chapters, corrections, entities):
    rows = []
    members = {}
    seen = set()
    volume_chapters = [(number, chapter) for number, chapter in chapters.items() if chapter["volume"] == volume]
    following_titles = {number: next_chapter["titleAnchor"]
                        for (number, chapter), (_, next_chapter) in zip(volume_chapters, volume_chapters[1:])
                        if chapter["path"] == next_chapter["path"]}
    for number, anchor, before, after, note in corrections:
        chapter = chapters.get(number)
        if not chapter or chapter["volume"] != volume:
            continue
        path = chapter["path"]
        if path not in members:
            body = epub_xml(book, path, entities).find("{*}body")
            nodes = list(body.iter())
            members[path] = (nodes, {node.get("id") or f"e:{i}": i for i, node in enumerate(nodes)})
        nodes, positions = members[path]
        start = positions[chapter["titleAnchor"]]
        end = positions[following_titles[number]] if number in following_titles else len(nodes)
        position = positions.get(anchor, -1)
        if not start <= position < end or before not in plain_text(nodes[position]):
            raise ValueError(f"Erratum source text not found in Volume {volume}, ch. {number}#{anchor}: {before}")
        key = (path, anchor, before)
        if key in seen or not before.strip() or not after.strip() or before == after or not note.strip():
            raise ValueError(f"Invalid or duplicate erratum: Volume {volume}, ch. {number}#{anchor}")
        seen.add(key)
        section = "Chapter heading" if anchor == chapter["titleAnchor"] else "Chapter text"
        rows.append([f"{section} · Ch. {number}", f"{path}#{anchor}", before, after, note, volume])
    return rows


def volume_one_chapters(book):
    for number, path in chapter_paths(book):
        root = XML.fromstring(book.read(path))
        heading = root.find(".//{*}h2")
        if heading is None or " ".join(heading.itertext()).strip() != f"Chapter {number}":
            raise ValueError(f"Unexpected chapter heading in {path}")
        body = root.find("{*}body")
        title, title_anchor = chapter_title(body, number)
        source_ids = list(dict(passage_locators(body)).values())
        prose = ((element.attrib["id"], element) for element in body.findall("{*}p")
                 if element.get("class") in PROSE_CLASSES)
        yield number, path, title, title_anchor, source_ids, prose


def plain_text(node):
    return " ".join(paragraph_text(node).split())


def later_chapters(edition, book, entities):
    for path in spine_paths(book):
        member = path.rsplit("/", 1)[-1]
        pattern = {2: r"text\d+\.html", 3: r"chapter\d+\.html",
                   4: r"chapter\d{3}\.html", 5: r"chapter\d{3}\.html"}[edition.volume]
        if not re.fullmatch(pattern, member):
            continue
        root = epub_xml(book, path, entities)
        body = root.find("{*}body")
        locators = dict(passage_locators(body))
        locators_in_member = list(locators.values())
        if len(set(locators_in_member)) != len(locators):
            raise ValueError(f"Duplicate passage locators in Volume {edition.volume}: {path}")
        if edition.volume == 2:
            for number, title, title_node, chapter_locators, paragraphs in crab_flower_chapters(body, locators):
                yield number, path, title, locators[title_node], chapter_locators, (
                    (locators[node], node) for node in paragraphs)
            continue

        heading, title_node = list(body)[:2]
        number = re.fullmatch(r"Chapter (\d+)", plain_text(heading), re.IGNORECASE)
        if not number or heading.tag.rsplit("}", 1)[-1] != "h2":
            raise ValueError(f"Cannot identify chapter in {path}")
        number = int(number[1])
        if edition.volume == 3:
            title = plain_text(title_node).split(" And ")
            paragraphs = warning_prose(body, number)
        else:
            italic = title_node.find("{*}em")
            if italic is None or sum(node.tag.endswith("}br") for node in italic) != 1:
                raise ValueError(f"Unexpected title break in chapter {number}")
            title = [" ".join(part.split()) for part in paragraph_text(italic, "\0").split("\0")]
            paragraphs = minford_prose(body, edition.volume)
        if len(title) != 2 or not all(title):
            raise ValueError(f"Unexpected title structure in chapter {number}")
        yield number, path, title, locators[title_node], locators_in_member, ((locators[node], node) for node in paragraphs)


def crab_flower_chapters(body, locators):
    children = list(body)
    starts = []
    for offset, node in enumerate(children):
        if node.tag.rsplit("}", 1)[-1] != "p":
            continue
        if node.get("height") != "4em" or node.get("align") != "center":
            continue
        heading = plain_text(node)
        if match := re.fullmatch(r"Chapter (\d+)", heading, re.IGNORECASE):
            starts.append((offset, int(match[1])))
        elif heading == "Appendix I" and starts:
            starts.append((offset, None))
            break
    for (offset, number), (stop, _) in zip(starts, [*starts[1:], (len(children), None)]):
        if number is None:
            break
        title_node = children[offset + 1]
        lines = [plain_text(node) for node in title_node.findall("{*}i")]
        if len(lines) != (4 if number == 27 else 2):
            raise ValueError(f"Unexpected title structure in chapter {number}")
        title = lines if len(lines) == 2 else [" ".join(lines[:2]), " ".join(lines[2:])]
        # The typographic prose is left aligned. A few chapter 50 verse lines and
        # labels use the same alignment; the verified edition fixes their locators.
        verse = {"e:936", "e:950", "e:1265", "e:1293", "e:1321"} if number == 50 else set()
        content = children[offset + 2:stop]
        chapter_locators = [locators[node] for section in content for node in section.iter() if node in locators]
        paragraphs = (node for node in content if node.tag.endswith("}p")
                      and node.get("align") == "left" and locators[node] not in verse)
        yield number, title, title_node, chapter_locators, paragraphs


# Verse breaks and labels occasionally use a prose style in this EPUB.
WARNING_DISPLAYS = {
    64: {"27", "29", "30", "33", "34"},
    70: {"24"},
    76: {"69.1", "90"},
    78: {str(number) for number in (6, 12, 18, 19, 21, 23, *range(29, 33),
                                     *range(34, 38), *range(39, 43), *range(46, 50))},
}


def warning_prose(body, chapter):
    displayed = WARNING_DISPLAYS.get(chapter, set())
    for position, node in enumerate(body, 1):
        if node.tag.endswith("}p"):
            paragraphs = [(str(position), node)]
        elif node.tag.endswith("}div") and node.get("class") == "indent":
            paragraphs = [(f"{position}.{child}", paragraph) for child, paragraph in enumerate(node, 1)
                          if paragraph.tag.endswith("}p")]
        else:
            continue
        for position_key, paragraph in paragraphs:
            if position_key in displayed or paragraph.get("class") not in {None, "noindent"}:
                continue
            if chapter == 76 and re.fullmatch(r"\S+:", plain_text(paragraph)):
                continue
            yield paragraph


def minford_prose(body, volume):
    headings = {"sto0000844", "sto0000851", "sto0001534", "sto0001542", "sto0001546"} if volume == 4 else set()
    classes = PROSE_CLASSES | {"BodyTextIndentedLineSpace"}
    for node in body:
        if node.tag.endswith("}p"):
            paragraphs = [node]
        elif node.tag.endswith("}div") and node.get("class") == "section":
            paragraphs = node.findall("{*}p")
        elif node.tag.endswith("}div") and node.get("class") == "dialog":
            yield from node.findall("{*}div[@class='speechgroup']/{*}div[@class='speech']/{*}p[@class='EB26SmallTextHangingIndent']")
            continue
        else:
            continue
        yield from (paragraph for paragraph in paragraphs if paragraph.get("class") in classes
                    and paragraph.get("id") not in headings)


def load_poems():
    by_chapter = defaultdict(list)
    ids = set()
    for poem in read_json("poems.json"):
        key = poem["id"]
        chapter = poem["chapter"]
        lines = poem["lines"]
        anchors = poem["anchors"]
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", key) or key in ids or not 1 <= chapter <= 120:
            raise ValueError(f"Invalid poem ID or chapter: {key}")
        if not isinstance(lines, list) or not all(isinstance(line, str) for line in lines) or not any(line.strip() for line in lines):
            raise ValueError(f"Missing Chinese verse: {key}")
        if not isinstance(anchors, list) or not anchors or not all(isinstance(anchor, str) for anchor in anchors):
            raise ValueError(f"Missing or invalid EPUB anchors: {key}")
        if len(anchors) != len(set(anchors)):
            raise ValueError(f"Repeated EPUB anchors: {key}")
        if not all(poem[field].strip() for field in ("label", "englishLabel", "edition")):
            raise ValueError(f"Missing title or edition: {key}")
        source = urlsplit(poem["url"])
        if source.scheme != "https" or not source.hostname:
            raise ValueError(f"Missing HTTPS source: {key}")
        ids.add(key)
        by_chapter[chapter].append(poem)
    return by_chapter


def load_chinese_passages(prose_positions):
    aligned = {}
    sources = read_json("chinese-passages.json")
    for key, source in sources.items():
        chapter = int(key)
        revision = source["revision"]
        if not 1 <= chapter <= 120 or type(revision) is not int or revision < 1:
            raise ValueError(f"Invalid Chinese chapter or Wikisource revision: {key}")
        if chapter not in prose_positions:
            continue
        positions = prose_positions[chapter]
        seen = set()
        passages = []
        for start, end, *parts in source["passages"]:
            label = f"{chapter}#{start}–{end}"
            if start not in positions or end not in positions or positions[end] < positions[start]:
                raise ValueError(f"Invalid English range for Chinese passage: {label}")
            if (start, end) in seen or not parts:
                raise ValueError(f"Duplicate or empty Chinese passage: {label}")
            if isinstance(parts[0], list):
                segments, *difference = parts
            else:
                segments, difference = [parts[:3]], parts[3:]
            if not segments or len(difference) > 1 or any(not isinstance(note, str) or not note.strip() for note in difference):
                raise ValueError(f"Empty excerpt or invalid edition note: {label}")
            excerpts = []
            for segment in segments:
                if not isinstance(segment, list) or len(segment) not in (3, 5):
                    raise ValueError(f"Invalid Chinese excerpt fields: {label}")
                before, quoted, after, *location = segment
                if not all(isinstance(part, str) for part in (before, quoted, after)) or not quoted.strip():
                    raise ValueError(f"Invalid Chinese excerpt text: {label}")
                number, pinned = location or (chapter, revision)
                if type(number) is not int or not 1 <= number <= 120 or type(pinned) is not int or pinned < 1:
                    raise ValueError(f"Invalid Chinese source location: {label}")
                if str(number) in sources and sources[str(number)]["revision"] != pinned:
                    raise ValueError(f"Conflicting Chinese source revision: {label}")
                excerpt = [before, quoted, after, number, pinned]
                if excerpt in excerpts:
                    raise ValueError(f"Repeated Chinese excerpt: {label}")
                excerpts.append(excerpt)
            passages.append([start, end, excerpts, *difference])
            seen.add((start, end))
        aligned[chapter] = {"revision": revision, "passages": passages}
    return aligned


def make_index(epubs, require_complete=False):
    groups, collections, characters, base_aliases, later_aliases = load_roster()
    matchers = name_matchers(base_aliases, later_aliases)
    family = load_family(characters, groups)
    poems_by_chapter = load_poems()
    poems = []
    mentions = []
    pair_rows = []
    chapters = {}
    volumes = {}
    entities = {}
    errata = []
    corrections = read_json("errata-later.json")
    if any(not 27 <= row[0] <= 120 for row in corrections):
        raise ValueError("Later errata must cite a chapter in Volumes II–V")
    for volume, (edition, book) in open_editions(epubs).items():
        volumes[volume] = dict(title=edition.title, translator=edition.translator, sha256=edition.sha256,
                               firstChapter=edition.first, lastChapter=edition.last)
        indexed = []
        entries = volume_one_chapters(book) if volume == 1 else later_chapters(edition, book, entities)
        for number, path, title, title_anchor, source_ids, prose in entries:
            if number in chapters:
                raise ValueError(f"Duplicate chapter {number} in Volume {volume}")
            indexed.append(number)
            source_order = {locator: index for index, locator in enumerate(source_ids)}
            chapter_poems = poems_by_chapter.get(number, [])
            for poem in chapter_poems:
                anchors = poem["anchors"]
                if not set(anchors) <= source_order.keys():
                    raise ValueError(f"Verse anchor not found in chapter {number}: {poem['id']}")
                if anchors != sorted(anchors, key=source_order.__getitem__):
                    raise ValueError(f"Verse anchors out of EPUB order: {poem['id']}")
            poems.extend(sorted(chapter_poems, key=lambda poem: source_order[poem["anchors"][0]]))
            paragraphs = []
            pairs = Counter()
            seen = set()
            aliases, matcher = matchers[number]
            for locator, element in prose:
                text = " ".join(paragraph_text(element).split())
                if not text:
                    continue
                if locator in seen or locator not in source_order:
                    raise ValueError(f"Duplicate or unknown prose locator: Volume {volume}, chapter {number}#{locator}")
                seen.add(locator)
                paragraph_number = len(paragraphs) + 1
                spans = []
                blocked = [phrase.span() for phrase in NON_PERSON.finditer(text)]
                for match in matcher.finditer(text.translate(NAME_PUNCTUATION)):
                    start, end = match.span()
                    if any(start < stop and end > begin for begin, stop in blocked):
                        continue
                    key = aliases[match.group()]
                    surface = text[start:end]
                    spans.append([key, start, end, surface])
                    person = characters[key]
                    chinese_name = person["chinese"][0] if person["chinese"] else ""
                    mentions.append([number, paragraph_number, locator, key, person["name"],
                                     chinese_name, groups[person["group"]][0], surface, start, end])
                paragraphs.append([locator, spans])
                pairs.update(combinations(sorted({span[0] for span in spans}), 2))
            if not paragraphs:
                raise ValueError(f"No prose in Volume {volume}, chapter {number}")
            chapters[number] = dict(volume=volume, path=path, title=title, titleAnchor=title_anchor,
                                    titleCorrected=number in TITLE_CORRECTIONS, paragraphs=paragraphs)
            pair_rows.extend([number, a, b, count] for (a, b), count in sorted(pairs.items()))
        if volume == 1:
            errata.extend(edition_errata(book, chapters))
        else:
            errata.extend(later_errata(volume, book, chapters, corrections, entities))
        book.close()
        if indexed != list(range(edition.first, edition.last + 1)):
            raise ValueError(f"Unexpected chapter order or coverage in Volume {volume}: {indexed}")

    notes = read_json("reading-notes.json")
    if any(not 1 <= note[0] <= 26 for note in notes):
        raise ValueError("Volume I reading notes cite another volume")
    for volume in volumes:
        if volume == 1:
            continue
        filename = f"catalogue/volume-{volume}.json"
        if not (ROOT / filename).exists():
            continue
        entries = read_json(filename)
        if any(chapters.get(note[0], {}).get("volume") != volume for note in entries):
            raise ValueError(f"Reading notes in {filename} cite another volume")
        notes.extend(entries)
    covered = {note[0] for note in notes}
    if not set(range(1, 27)) <= covered or not covered <= chapters.keys():
        raise ValueError("Reading notes lack Volume I entries or cite an unknown chapter")
    if require_complete and covered != chapters.keys():
        raise ValueError(f"Missing catalogue chapters: {sorted(chapters.keys() - covered)}")
    prose_positions = {number: {paragraph[0]: position for position, paragraph in enumerate(chapter["paragraphs"])}
                       for number, chapter in chapters.items()}
    def check_note_range(number, start, end):
        positions = prose_positions.get(number, {})
        if start not in positions or end not in positions or positions[end] < positions[start]:
            raise ValueError(f"Invalid reading note range: {number}#{start}–{end}")

    note_keys = set()
    for number, locator, kind, actor, target, summary, *citation in notes:
        if len(citation) > 2:
            raise ValueError(f"Unexpected reading note citation fields: {number}#{locator}")
        check_note_range(number, locator, citation[0] if citation else locator)
        if len(citation) == 2:
            for ref_chapter, ref_start, *ref_end in citation[1]:
                if len(ref_end) > 1:
                    raise ValueError(f"Unexpected supporting citation fields: {number}#{locator}")
                check_note_range(ref_chapter, ref_start, ref_end[0] if ref_end else ref_start)
        if kind == "scene":
            if not isinstance(actor, list) or not actor or target or len(set(actor)) != len(actor):
                raise ValueError(f"Invalid scene participants: {number}#{locator}")
            people = actor
            key = (number, locator, kind, tuple(sorted(people)))
        else:
            if kind not in {"about", "action", "speech"} or actor == target:
                raise ValueError(f"Invalid directed reading note: {number}#{locator}")
            people = [actor, target]
            key = (number, locator, kind, actor, target)
        if key in note_keys or not summary.strip():
            raise ValueError(f"Invalid or duplicate reading note: {number}#{locator}")
        for person in people:
            if person not in characters or characters[person].get("referenceOnly"):
                raise ValueError(f"Untracked participant in reading note: {number}#{locator}: {person}")
        note_keys.add(key)

    data = dict(groups=groups, collections=collections, characters=characters, chapters=chapters,
                notes=notes, family=family, poems=poems, errata=errata, volumes=volumes, entities=entities,
                chinesePassages=load_chinese_passages(prose_positions))
    return data, mentions, pair_rows


def write_csv(path, columns, rows):
    with path.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(columns)
        writer.writerows(rows)


def note_csv_rows(notes):
    for chapter, start, kind, actor, target, summary, *citation in notes:
        end = citation[0] if citation else ""
        references = json.dumps(citation[1], separators=(",", ":")) if len(citation) == 2 else ""
        if kind == "scene":
            yield [chapter, start, kind, "", "", summary, end, " / ".join(actor), references]
        else:
            yield [chapter, start, kind, actor, target, summary, end, "", references]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", nargs="*", type=Path,
                        help="EPUB files or folders containing the five pinned editions")
    parser.add_argument("--output", type=Path, default=ROOT, help="Directory for the generated atlas and data")
    parser.add_argument("--require-complete", action="store_true", help="Reject a build with uncatalogued chapters")
    args = parser.parse_args()
    epubs = []
    for source in args.sources or [DEFAULT_LIBRARY]:
        if source.is_dir():
            epubs.extend(source.rglob("*.epub"))
        elif source.is_file():
            epubs.append(source)
        else:
            parser.error(f"Source not found: {source}")
    if not epubs:
        parser.error("No EPUB files found")

    data, mentions, pairs = make_index(epubs, require_complete=args.require_complete)
    output = args.output / "data"
    output.mkdir(parents=True, exist_ok=True)
    write_csv(output / "mentions.csv",
              ["chapter", "prose_paragraph", "epub_anchor", "character_id", "hawkes_name",
               "chinese_name", "group", "matched_text", "start", "end"], mentions)
    write_csv(output / "pairs.csv", ["chapter", "character_a", "character_b", "shared_paragraphs"], pairs)
    volumes = data["volumes"]
    chapters = data["chapters"]
    paragraphs_by_volume = Counter()
    for chapter in chapters.values():
        paragraphs_by_volume[chapter["volume"]] += len(chapter["paragraphs"])
    matches_by_volume = Counter(chapters[mention[0]]["volume"] for mention in mentions)
    notes_by_volume = Counter(chapters[note[0]]["volume"] for note in data["notes"])
    write_csv(output / "volumes.csv",
              ["volume", "title", "translator", "first_chapter", "last_chapter", "prose_paragraphs", "name_matches", "reading_notes"],
              ([number, volume["title"], volume["translator"], volume["firstChapter"], volume["lastChapter"],
                paragraphs_by_volume[number], matches_by_volume[number], notes_by_volume[number]]
               for number, volume in volumes.items()))
    write_csv(output / "characters.csv",
              ["character_id", "hawkes_name", "chinese_names", "group", "description", "matched_aliases", "reference_only", "categories"],
              ([key, person["name"], " / ".join(person["chinese"]), data["groups"][person["group"]][0],
                person["description"], " / ".join(person["aliases"]), person.get("referenceOnly", False),
                " / ".join(label for label, people in data["collections"].values() if key in people)]
               for key, person in data["characters"].items()))
    write_csv(output / "chapters.csv", ["chapter", "title_part_one", "title_part_two", "epub_document", "volume"],
              ([number, *chapter["title"], chapter["path"], chapter["volume"]]
               for number, chapter in data["chapters"].items()))
    write_csv(output / "family.csv", ["family_id", "relationship", "parent_or_partner_ids", "child_ids"],
              ([key, kind, " / ".join(parents), " / ".join(children)]
               for key, (parents, children, kind) in data["family"]["families"].items()))
    write_csv(output / "reading-notes.csv",
              ["chapter", "epub_anchor", "type", "actor_id", "target_id", "summary", "epub_end_anchor",
               "scene_character_ids", "supporting_citations"], note_csv_rows(data["notes"]))
    write_csv(output / "errata.csv", ["section", "epub_location", "epub_reading", "atlas_reading", "handling", "volume"], data["errata"])
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    (output / "index.json").write_text(payload + "\n", encoding="utf-8", newline="\n")
    template = (ROOT / "explorer.template.html").read_text(encoding="utf-8")
    script_files = ("sources.js", "volume.js", "comparisons.js", "timeline-overview.js", "explorer.js")
    script = '"use strict";\n\n' + "\n".join((ROOT / name).read_text(encoding="utf-8") for name in script_files)
    styles = (ROOT / "explorer.css").read_text(encoding="utf-8")
    html = template.replace("/* EXPLORER_STYLES */", styles).replace("/* EXPLORER_SCRIPT */", script)
    html = html.replace("<!-- CORPUS_DATA -->", payload.replace("<", "\\u003c"))
    (args.output / "index.html").write_text(html, encoding="utf-8", newline="\n")
    paragraphs = sum(len(chapter["paragraphs"]) for chapter in data["chapters"].values())
    print(f"Built index.html: {len(data['chapters'])} chapters, {paragraphs:,} prose paragraphs, "
          f"{len({row[3] for row in mentions})} named characters, {len(mentions):,} alias matches.")


if __name__ == "__main__":
    main()
