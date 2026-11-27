const data = JSON.parse(document.querySelector("#corpus").textContent);
const { chapters, characters, groups, collections, notes, family, poems } = data;
const chapterNumbers = Object.keys(chapters).map(Number);
const branchPeople = Object.fromEntries(Object.entries(family.branches).map(([key, [, root, units]]) => [
  key, new Set([root, ...units.flatMap((unit) => family.families[unit].slice(0, 2).flat())]),
]));
const $ = (id) => document.getElementById(id);
const state = {
  chapter: 3,
  compare: null,
  wholeVolume: false,
  echoBase: 1,
  echoCompare: null,
  setPeople: ["bao-yu", "dai-yu", "bao-chai", ""],
  setMask: 7,
  focus: "dai-yu",
  partner: "",
  view: "timeline",
  branch: "rong",
  poem: poems[0]?.id,
  errataOpen: new Set(),
  volumeCell: null,
  showPairHistory: false,
  showAllRows: false,
  showAllEvidence: false,
  evidenceChapter: null,
  passage: null,
  book: null,
  bookDocuments: new Map(),
  passages: new Map(),
};
const tagStorageKey = "stone-atlas-tags-v1";
let personalTags = {};
try {
  const saved = JSON.parse(localStorage.getItem(tagStorageKey) || "{}");
  personalTags = Object.fromEntries(Object.entries(saved).filter(([key, tags]) =>
    Object.hasOwn(characters, key) && Array.isArray(tags) && tags.every((tag) => typeof tag === "string")));
} catch { /* Local storage is optional. */ }

const noteTypes = { about: "Spoken about", action: "Action", speech: "Speech" };

function element(tag, className = "", text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, className, onClick) {
  const control = element("button", className, text);
  control.type = "button";
  control.addEventListener("click", onClick);
  return control;
}

function chinese(text, className = "han") {
  const node = element("span", className, text);
  node.lang = "zh-Hant";
  return node;
}

function fullName(key) {
  const person = characters[key];
  return person.chinese.length ? `${person.name} · ${person.chinese[0]}` : person.name;
}

function chapterLabel(number) {
  return `Chapter ${number}`;
}

function chapterOption(number) {
  return new Option(`${chapterLabel(number)} — ${chapters[number].title.join(" / ")}`, number);
}

function titleLines(number) {
  const lines = element("span", "title-lines");
  lines.append(...chapters[number].title.map((line) => element("span", "", line)));
  return lines;
}

function setChapter(number, compare = false) {
  state.wholeVolume = false;
  if (compare) state.compare = number === state.chapter ? null : number;
  else {
    if (number === state.compare) state.compare = state.chapter;
    state.chapter = number;
  }
  resetEvidence();
  render();
}

function renderChapterHeadings() {
  const scope = chapterViewport() && !wholeVolumeScope() ? chartScope() : [];
  const headings = scope.map((number) => {
    const heading = element("div", "chapter-heading");
    const indexLabel = element("div", "chapter-label");
    indexLabel.append(element("strong", "eyebrow", chapterLabel(number)));
    if (chapters[number].titleCorrected) {
      const link = button("Erratum", "text-button small", () => {
        $("tab-errata").click();
        const entry = $(`erratum-${chapters[number].titleAnchor}`);
        entry?.focus({ preventScroll: true });
        entry?.scrollIntoView({ block: "nearest" });
      });
      link.setAttribute("aria-label", `See the chapter ${number} title correction`);
      indexLabel.append(link);
    }
    heading.append(indexLabel, titleLines(number));
    return heading;
  });
  $("chapter-headings").replaceChildren(...headings);
}

function populateChapterDirectory() {
  const dialog = $("chapter-directory");
  for (const number of Object.keys(chapters).map(Number)) {
    const row = element("div", "directory-row");
    const main = button(chapterLabel(number), "directory-main", () => {
      dialog.close();
      setChapter(number);
    });
    main.append(titleLines(number));
    const compare = button("Compare", "small-button", () => {
      dialog.close();
      setChapter(number, true);
    });
    compare.setAttribute("aria-label", `Compare with ${chapterLabel(number)}`);
    row.append(main, compare);
    $("chapter-list").append(row);
  }
  $("browse-chapters").addEventListener("click", () => {
    [...$("chapter-list").children].forEach((row, index) => {
      const current = index + 1 === state.chapter;
      row.lastChild.disabled = current || state.view === "sets";
      row.firstChild.setAttribute("aria-current", current ? "true" : "false");
    });
    dialog.showModal();
  });
}

function selectedChapters() {
  return state.compare ? [state.chapter, state.compare] : [state.chapter];
}

function wholeVolumeScope() {
  return state.wholeVolume && chapterViewport();
}

function chartScope() {
  if (state.view === "echoes") return [...new Set(echoScope())];
  if (wholeVolumeScope()) return chapterNumbers;
  return state.view === "sets" ? [state.chapter] : selectedChapters();
}

function resetEvidence() {
  state.passage = null;
  state.showAllEvidence = false;
  state.evidenceChapter = null;
}

function pairKey(a, b) {
  return a < b ? `${a}/${b}` : `${b}/${a}`;
}

const index = {};
for (const [chapter, { paragraphs }] of Object.entries(chapters)) {
  const mentions = new Map();
  const pairs = new Map();
  paragraphs.forEach(([, spans], position) => {
    const people = [...new Set(spans.map(([key]) => key))];
    for (const [offset, key] of people.entries()) {
      if (!mentions.has(key)) mentions.set(key, []);
      mentions.get(key).push(position);
      for (const other of people.slice(offset + 1)) {
        const pair = pairKey(key, other);
        if (!pairs.has(pair)) pairs.set(pair, []);
        pairs.get(pair).push(position);
      }
    }
  });
  index[chapter] = { mentions, pairs };
}

function positions(chapter, first, second = "") {
  if (!first) return [];
  if (!second || first === second) return index[chapter].mentions.get(first) || [];
  return index[chapter].pairs.get(pairKey(first, second)) || [];
}

function totals() {
  const counts = new Map();
  for (const chapter of chartScope()) {
    for (const [key, marks] of index[chapter].mentions) {
      counts.set(key, (counts.get(key) || 0) + marks.length);
    }
  }
  return counts;
}

function renderSelectors(counts) {
  $("analysis-scope").value = state.wholeVolume ? "volume" : "chapters";
  $("chapter").replaceChildren(...chapterNumbers.map(chapterOption));
  $("chapter").value = state.chapter;
  $("compare").replaceChildren(new Option("No comparison", ""),
    ...chapterNumbers.filter((n) => n !== state.chapter).map(chapterOption));
  $("compare").value = state.compare || "";
  const keys = [...new Set([state.focus, state.partner, ...counts.keys()])].filter(Boolean)
    .sort((a, b) => characters[a].name.localeCompare(characters[b].name));
  $("focus").replaceChildren(...keys.map((key) => new Option(fullName(key), key)));
  $("focus").value = state.focus;
  $("partner").replaceChildren(new Option("No second character", ""),
    ...keys.filter((key) => key !== state.focus).map((key) => new Option(fullName(key), key)));
  $("partner").value = state.partner;
}

function matchesFilters(key) {
  const query = $("search").value.trim().toLowerCase();
  const category = $("group").value;
  const tag = $("tag-filter").value;
  const person = characters[key];
  return (!category || category === person.group || collections[category]?.[1].includes(key)) &&
    (!tag || personalTags[key]?.includes(tag)) &&
    [person.name, ...person.chinese, ...person.aliases].some((name) => name.toLowerCase().includes(query));
}

function chapterViewport() {
  return ["timeline", "matrix", "notes", "sets"].includes(state.view);
}

function rowsFor(counts) {
  const pinned = [state.focus, state.partner].filter(Boolean);
  const otherRows = [...counts.keys()].filter((key) => !pinned.includes(key) && matchesFilters(key));
  otherRows.sort((a, b) => counts.get(b) - counts.get(a) || characters[a].name.localeCompare(characters[b].name));
  return [...pinned, ...otherRows];
}

function setPair(focus, partner = "") {
  state.focus = focus;
  state.partner = partner === focus ? "" : partner;
  $("tag-input").value = "";
  resetEvidence();
  render();
}

function nameButton(key, action) {
  const person = characters[key];
  const control = button(person.name, "name-button", action);
  if (person.chinese.length) control.append(chinese(person.chinese[0]));
  control.style.setProperty("--person", groups[person.group][1]);
  control.dataset.character = key;
  return control;
}

function timelineStrips() {
  const byVolume = wholeVolumeScope();
  const strips = byVolume ? [chapterNumbers] : selectedChapters().map((chapter) => [chapter]);
  return strips.map((numbers) => {
    let length = 0;
    const segments = numbers.map((chapter) => {
      const start = length;
      length += chapters[chapter].paragraphs.length;
      return { chapter, start };
    });
    return { segments, length, label: byVolume ? `Chapters 1–${numbers.at(-1)}` : `Ch. ${numbers[0]}` };
  });
}

function volumeGuides(strip, header = false) {
  return strip.segments.map(({ chapter, start }) => {
    const guide = element("span", "chapter-guide", header ? chapter : undefined);
    guide.style.left = `${100 * start / strip.length}%`;
    if (header) {
      const length = chapters[chapter].paragraphs.length;
      guide.title = `${chapterLabel(chapter)} · ${length} prose paragraphs`;
      guide.style.width = `${100 * length / strip.length}%`;
    }
    return guide;
  });
}

function renderTimeline(rows) {
  const byVolume = wholeVolumeScope();
  const strips = timelineStrips();
  const chart = element("div", `timeline${strips.length > 1 ? " is-comparing" : ""}${state.partner ? " has-pair" : ""}${byVolume ? " is-volume" : ""}`);
  const header = element("div", "timeline-grid track-header");
  header.append(element("div", "eyebrow row-caption", "CHARACTER"));
  for (const strip of strips) {
    const head = element("div", "track-heading");
    head.append(element("strong", "", strip.label));
    const ruler = element("div", byVolume ? "chapter-ruler" : "ruler");
    if (byVolume) ruler.append(...volumeGuides(strip, true));
    else ruler.append(element("span", "", "Start"), element("span", "", "End"));
    head.append(ruler);
    header.append(head);
  }
  chart.append(header);
  for (const key of rows) {
    const isPinned = key === state.focus || key === state.partner;
    const row = element("div", `timeline-grid track-row${isPinned ? " pinned" : ""}`);
    const name = nameButton(key, () => setPair(key, state.partner));
    name.setAttribute("aria-pressed", String(key === state.focus));
    row.append(name);
    for (const strip of strips) {
      const track = element("div", "track-cell");
      const marks = element("div", "track");
      if (byVolume) marks.append(...volumeGuides(strip));
      let count = 0;
      for (const { chapter, start } of strip.segments) {
        const hits = positions(chapter, key);
        count += hits.length;
        const shared = new Set(isPinned && state.partner ? positions(chapter, state.focus, state.partner) : []);
        for (const position of hits) {
          const mark = button("", shared.has(position) ? "mark shared" : "mark", () => selectPassage(chapter, position));
          mark.title = `${characters[key].name} · Ch. ${chapter}, prose ¶${position + 1}${shared.has(position) ? " · both selected names" : ""}`;
          mark.setAttribute("aria-label", mark.title);
          mark.tabIndex = -1; // Evidence provides keyboard access to the passage list.
          mark.dataset.chapter = chapter;
          mark.dataset.position = position;
          mark.style.left = `${100 * (start + position + 0.5) / strip.length}%`;
          mark.style.setProperty("--mark", groups[characters[key].group][1]);
          marks.append(mark);
        }
      }
      const value = element("span", "track-count", count);
      value.setAttribute("aria-label", `${count} named paragraphs · ${strip.label}`);
      track.append(marks, value);
      row.append(track);
    }
    chart.append(row);
  }
  if (!byVolume) return chart;
  const frame = element("div", "volume-timeline-scroll");
  frame.setAttribute("role", "region");
  frame.setAttribute("aria-label", "Whole-volume paragraph timeline");
  frame.tabIndex = 0;
  frame.append(chart);
  return frame;
}

function renderMatrix(rows, chapterList) {
  const frame = element("div", "matrix-scroll");
  const matrix = element("table", "matrix");
  const chapter = chapterList[0];
  const matrixId = chapterList.length > 1 ? "volume" : chapter;
  const label = matrixId === "volume" ? `All ${chapterList.length} chapters` : `Ch. ${chapter}`;
  matrix.dataset.chapter = matrixId;
  matrix.setAttribute("aria-label", `${label}: paragraphs naming both characters`);
  const header = matrix.createTHead().insertRow();
  header.append(element("th", "matrix-corner", label));
  const cells = rows.map((a) => rows.map((b) => chapterList.reduce((sum, number) => sum + positions(number, a, b).length, 0)));
  const max = Math.max(1, ...cells.flatMap((row, i) => row.filter((_, j) => i !== j)));
  for (const key of rows) {
    const cell = element("th");
    cell.scope = "col";
    const person = characters[key];
    const language = $("matrix-language").value;
    const control = button(undefined, "matrix-label", () => setPair(key));
    if (language !== "chinese" || !person.chinese.length) control.append(element("span", "", person.name));
    if (language !== "english" && person.chinese.length) control.append(chinese(person.chinese[0]));
    control.setAttribute("aria-label", `Focus on ${fullName(key)}`);
    control.dataset.character = key;
    cell.append(control);
    header.append(cell);
  }
  const body = matrix.createTBody();
  rows.forEach((a, i) => {
    const row = body.insertRow();
    const caption = element("th");
    caption.scope = "row";
    caption.append(nameButton(a, () => setPair(a)));
    row.append(caption);
    rows.forEach((b, j) => {
      const count = cells[i][j];
      const diagonal = a === b;
      const active = (a === state.focus && b === (state.partner || a)) || (b === state.focus && a === state.partner);
      const cell = row.insertCell();
      const select = button(count || "·", `matrix-cell${diagonal ? " diagonal" : ""}${count ? " nonzero" : ""}`, () => {
        setPair(a, b);
        const activeCell = $("chart").querySelector(`.matrix[data-chapter="${matrixId}"] .matrix-cell[aria-pressed="true"]`);
        activeCell?.focus({ preventScroll: true });
        const firstChapter = chapterList.find((number) => positions(number, a, b).length);
        if (firstChapter) selectPassage(firstChapter, positions(firstChapter, a, b)[0]);
      });
      select.style.setProperty("--strength", count ? (0.16 + 0.6 * Math.sqrt(Math.min(count / max, 1))) : 0);
      select.title = diagonal ? `${characters[a].name}: ${count} named paragraphs` :
        `${characters[a].name} + ${characters[b].name}: ${count} shared paragraphs`;
      select.setAttribute("aria-label", select.title);
      select.setAttribute("aria-pressed", String(active));
      cell.append(select);
    });
  });
  frame.append(matrix);
  return frame;
}

function renderNotes(chapterList) {
  const panel = element("div", "notes");
  const query = $("notes-query").value.trim().toLowerCase();
  const kindFilter = $("notes-kind").value;
  for (const chapter of chapterList) {
    const section = element("section", "chapter-notes");
    const entries = notes.filter(([number, , kind, actor, target, summary]) => number === chapter &&
      (!kindFilter || kind === kindFilter) &&
      [fullName(actor), fullName(target), summary].some((text) => text.toLowerCase().includes(query)));
    if (chapterList.length > 1 && !entries.length) continue;
    section.append(element("h3", "", `${chapterLabel(chapter)} · ${entries.length} ${entries.length === 1 ? "entry" : "entries"}`));
    if (!entries.length) section.append(element("p", "empty", "No catalogue entries match this chapter and filter."));
    for (const [, locator, kind, actor, target, summary] of entries) {
      const note = element("article", "note");
      note.append(element("span", `note-badge ${kind}`, noteTypes[kind]));
      const people = element("h4");
      people.append(characterLink(actor, () => setPair(actor)), " → ", characterLink(target, () => setPair(target)));
      const position = chapters[chapter].paragraphs.findIndex(([anchor]) => anchor === locator);
      note.append(people, element("p", "muted", summary), button(`Read ¶${position + 1} ↗`, "text-button", () => selectPassage(chapter, position)));
      section.append(note);
    }
    panel.append(section);
  }
  if (!panel.childElementCount) panel.append(element("p", "empty", "No catalogue entries match these filters."));
  return panel;
}

function characterLink(key, action) {
  const person = characters[key];
  const link = button(person.name, "text-button character-link", action);
  if (person.chinese.length) link.append(" ", chinese(person.chinese[0]));
  link.dataset.character = key;
  return link;
}

function renderCast() {
  const list = element("div", "cast-directory");
  const people = Object.keys(characters).filter(matchesFilters)
    .sort((a, b) => characters[a].name.localeCompare(characters[b].name));
  if (!people.length) list.append(element("p", "empty", "No cast entries match these filters."));
  const selected = $("group").value;
  const [mainLabel, mainPeople] = collections.main;
  const buckets = selected && collections[selected]
    ? [[collections[selected][0], people]]
    : [
        [mainLabel, selected ? [] : people.filter((key) => mainPeople.includes(key))],
        ...Object.entries(groups).map(([group, [label]]) => [label,
          people.filter((key) => characters[key].group === group && (selected || !mainPeople.includes(key))),
        ]),
      ];
  for (const [label, members] of buckets) {
    if (!members.length) continue;
    const bucket = element("section", "cast-bucket");
    bucket.append(element("h3", "", `${label} · ${members.length}`));
    const grid = element("div", "cast-grid");
    for (const key of members) {
      const card = nameButton(key, () => {
        const scroll = window.scrollY;
        setPair(key);
        window.scrollTo(0, scroll);
        $("chart").querySelector(`[data-cast-person="${key}"]`)?.focus({ preventScroll: true });
      });
      card.dataset.castPerson = key;
      card.setAttribute("aria-pressed", String(key === state.focus));
      if (characters[key].referenceOnly) card.append(element("span", "cast-subtitle", "Genealogy reference"));
      grid.append(card);
    }
    bucket.append(grid);
    list.append(bucket);
  }
  return list;
}

function branchesFor(person) {
  return Object.keys(branchPeople).filter((key) => branchPeople[key].has(person));
}

function showFamily(branch, person = state.focus) {
  state.view = "family";
  state.branch = branch;
  setPair(person);
  revealTreeNode(person, { center: true, focus: true });
}

function revealTreeNode(person, { center = false, focus = false } = {}) {
  const tree = $("chart").querySelector(".family-scroll");
  const node = tree?.querySelector(`[data-tree-person="${person}"]`);
  if (!node) return;
  const bounds = tree.getBoundingClientRect();
  const card = node.getBoundingClientRect();
  if (center || card.left < bounds.left || card.right > bounds.right) {
    tree.scrollLeft += card.left - bounds.left - (tree.clientWidth - card.width) / 2;
  }
  if (focus) {
    if (card.top < 0 || card.bottom > innerHeight) window.scrollBy(0, card.top - (innerHeight - card.height) / 2);
    node.focus({ preventScroll: true });
  }
}

function familyLayout(root, unitIds) {
  const width = 158;
  const height = 44;
  const column = 222;
  const row = 57;
  const padding = 13;
  const nodes = [];
  const links = [];
  const available = new Set(unitIds);

  function lineage(person, generation, top) {
    const node = { person, x: padding + generation * column, y: top + row / 2 };
    nodes.push(node);
    const units = unitIds.filter((unit) => available.has(unit) && family.families[unit][0].includes(person));
    units.forEach((unit) => available.delete(unit));
    const hasPartner = units.some((unit) => family.families[unit][0].length > 1);
    let end = top + (hasPartner ? row : 0);
    const centers = [];

    for (const [offset, unit] of units.entries()) {
      const [parents, children, kind] = family.families[unit];
      const start = end;
      const partner = parents.find((parent) => parent !== person);
      const partnerLabel = kind === "marriage" ? "Spouse" : (person === parents[0] ? "Concubine" : "Partner");
      const partnerNode = partner ? { person: partner, x: node.x, label: partnerLabel } : null;
      if (partnerNode) nodes.push(partnerNode);
      const descendants = children.map((child) => {
        const placed = lineage(child, generation + 1, end);
        end = placed.end;
        return placed.node;
      });
      end = Math.max(end, start + row);
      const center = !partnerNode && descendants.length
        ? (descendants[0].y + descendants.at(-1).y) / 2 : start + row / 2;
      centers.push(center);
      if (partnerNode) partnerNode.y = center;
      links.push({ parent: node, partner: partnerNode, descendants, center, kind, gutter: node.x + width + 14 + offset * 9 });
    }
    if (!hasPartner && centers.length) node.y = (centers[0] + centers.at(-1)) / 2;
    return { node, end: Math.max(end, top + row) };
  }

  const { end } = lineage(root, 0, 0);
  return { nodes, links, width, height, totalHeight: end, totalWidth: Math.max(...nodes.map(({ x }) => x)) + width + padding };
}

function renderFamily() {
  const [label, root, unitIds] = family.branches[state.branch];
  const panel = element("div", "family-panel");
  const controls = element("div", "family-toolbar");
  const pickerLabel = element("label", "", "Branch");
  const picker = element("select");
  picker.append(...Object.entries(family.branches).map(([key, [branchLabel]]) => new Option(branchLabel, key)));
  picker.value = state.branch;
  picker.addEventListener("change", () => {
    state.branch = picker.value;
    renderChart();
    revealTreeNode(state.focus);
    $("chart").querySelector(".family-toolbar select").focus({ preventScroll: true });
  });
  pickerLabel.append(picker);
  controls.append(pickerLabel);
  if (branchPeople[state.branch].has(state.focus)) {
    controls.append(button(`Find ${characters[state.focus].name}`, "text-button small", () =>
      revealTreeNode(state.focus, { center: true, focus: true })));
  }
  panel.append(controls);
  const canvas = element("div", "family-scroll");
  canvas.setAttribute("role", "region");
  canvas.setAttribute("aria-label", `${label} family tree, ancestors on the left`);
  canvas.tabIndex = 0;
  const layout = familyLayout(root, unitIds);
  const tree = element("div", "family-diagram");
  tree.style.width = `${layout.totalWidth}px`;
  tree.style.height = `${layout.totalHeight}px`;
  const namespace = "http://www.w3.org/2000/svg";
  const lines = document.createElementNS(namespace, "svg");
  lines.classList.add("family-lines");
  lines.setAttribute("aria-hidden", "true");
  lines.setAttribute("viewBox", `0 0 ${layout.totalWidth} ${layout.totalHeight}`);

  function path(line, style) {
    const connector = document.createElementNS(namespace, "path");
    connector.setAttribute("d", line);
    connector.classList.add(style);
    lines.append(connector);
  }

  for (const { parent, partner, descendants, center, kind, gutter } of layout.links) {
    path(`M ${parent.x + layout.width} ${parent.y} H ${gutter} V ${center}`, kind);
    if (partner) path(`M ${partner.x + layout.width} ${partner.y} H ${gutter}`, kind);
    for (const child of descendants) {
      path(`M ${gutter} ${center} V ${child.y} H ${child.x}`, kind === "adoption" ? kind : "parent");
    }
  }
  tree.append(lines);
  for (const { person, x, y, label: relation } of layout.nodes) {
    const node = nameButton(person, () => {
      const left = canvas.scrollLeft;
      setPair(person);
      $("chart").querySelector(".family-scroll").scrollLeft = left;
      revealTreeNode(person, { focus: true });
    });
    node.classList.add("family-node");
    node.dataset.treePerson = person;
    node.setAttribute("aria-pressed", String(person === state.focus));
    if (relation) node.append(element("span", "family-relation", relation));
    node.style.left = `${x}px`;
    node.style.top = `${y - layout.height / 2}px`;
    node.style.width = `${layout.width}px`;
    node.style.height = `${layout.height}px`;
    tree.append(node);
  }
  canvas.append(tree);
  panel.append(canvas);
  return panel;
}

function populatePoemPicker() {
  const picker = $("poem-select");
  const language = $("poem-list-language").value;
  picker.replaceChildren(...poems.map((poem) => {
    let label = `Ch. ${poem.chapter} · ${poem.englishLabel}`;
    if (language === "both") label += ` — ${poem.label}`;
    if (language === "chinese") label = `第 ${poem.chapter} 回 · ${poem.label}`;
    const option = new Option(label, poem.id);
    option.lang = language === "chinese" ? "zh-Hant" : "en";
    return option;
  }));
  picker.value = state.poem || "";
}

function renderPoems() {
  const panel = element("div", "poem-view");
  const poem = poems.find(({ id }) => id === state.poem);
  if (!poem) {
    panel.append(element("p", "empty", "No poems are indexed yet."));
    return panel;
  }
  const texts = element("div", "poem-texts");
  const original = element("section", "poem-column");
  const translation = element("section", "poem-column");
  const verse = element("p", "poem-verse han", poem.lines.join("\n"));
  verse.lang = "zh-Hant";
  const source = element("a", "text-button small", `${poem.edition} · Source ↗`);
  source.href = poem.url;
  source.target = "_blank";
  source.rel = "noopener noreferrer";
  original.append(element("h2", "poem-language", "Chinese text"), verse, source);
  translation.append(element("h2", "poem-language", "David Hawkes translation"));
  const english = element("div", "poem-english");
  const status = element("p", "small muted", $("book-status").textContent);
  status.setAttribute("role", "status");
  if (state.book) {
    english.append(element("p", "small muted", "Loading verse…"));
    chapterPassages(poem.chapter).then((paragraphs) => {
      if (!english.isConnected) return;
      const stanzas = poem.anchors.map((anchor) => paragraphs.get(anchor));
      if (stanzas.some((stanza) => !stanza)) throw new Error("A verse anchor could not be found in this EPUB.");
      english.replaceChildren(...stanzas.map((stanza) => element("p", "poem-verse", stanza)));
    }).catch((error) => {
      if (english.isConnected) english.replaceChildren(element("p", "small muted", error.message));
    });
  } else {
    english.append(status, button("Open EPUB", "text-button small", () => $("epub-file").click()));
  }
  const locator = element("p", "small locator-code", `Ch. ${poem.chapter} · ${poem.anchors.join(" · ")}`);
  locator.title = chapters[poem.chapter].path;
  translation.append(english, locator);
  texts.append(original, translation);
  panel.append(texts);
  return panel;
}

function renderChart(counts = totals()) {
  clearCharacterTooltip();
  $("view-panel").setAttribute("aria-labelledby", `tab-${state.view}`);
  const byVolume = wholeVolumeScope();
  $("chapter-controls").hidden = !chapterViewport();
  $("active-chapter-headings").hidden = byVolume;
  for (const control of document.querySelectorAll(".pair-control")) control.hidden = ["notes", "sets"].includes(state.view);
  for (const control of document.querySelectorAll(".chapter-picker")) control.hidden = byVolume;
  if (state.view === "sets") $("compare-picker").hidden = true;
  const singlePane = ["poems", "errata"].includes(state.view);
  $("rail").hidden = singlePane;
  $("workspace").classList.toggle("single-pane", singlePane);
  $("workspace").classList.toggle("family-workspace", state.view === "family");
  $("dossier").hidden = state.view === "sets";
  $("evidence").hidden = !chapterViewport() && state.view !== "echoes";
  $("view-controls").hidden = ["notes", "family", "echoes", "sets"].includes(state.view) || singlePane;
  $("notes-controls").hidden = state.view !== "notes";
  $("matrix-options").hidden = state.view !== "matrix";
  $("volume-options").hidden = state.view !== "volume";
  $("poem-controls").hidden = state.view !== "poems" || !poems.length;
  for (const tab of document.querySelectorAll("[data-view]")) tab.setAttribute("aria-pressed", String(tab.dataset.view === state.view));
  const scope = chartScope();
  const chart = $("chart");
  const footer = $("chart-footer");
  footer.replaceChildren();
  if (state.view === "errata") {
    chart.replaceChildren(renderErrata());
    return;
  }
  if (state.view === "echoes") {
    chart.replaceChildren(renderEchoes());
    return;
  }
  if (state.view === "sets") {
    chart.replaceChildren(renderCombinations());
    return;
  }
  if (state.view === "volume") {
    chart.replaceChildren(renderVolume());
    footer.append(element("p", "small muted", "Zero means no tracked name matched, not that the character was absent."));
    return;
  }
  if (state.view === "poems") {
    chart.replaceChildren(renderPoems());
    footer.append(element("p", "small muted", "Selected poems and couplets. Chinese editions can differ from one another and from Hawkes’s text."));
    return;
  }
  if (state.view === "notes") {
    chart.replaceChildren(renderNotes(scope));
    footer.append(element("p", "small muted", "Repeated turns can share an entry. Entries are limited to exchanges that can be attributed to the tracked cast."));
    return;
  }
  if (state.view === "cast") {
    chart.replaceChildren(renderCast());
    return;
  }
  if (state.view === "family") {
    chart.replaceChildren(renderFamily());
    const legend = element("p", "family-legend small muted");
    legend.append("Partial genealogy · Ancestors on the left");
    const kinds = family.branches[state.branch][2].map((unit) => family.families[unit][2]);
    if (kinds.includes("adoption")) legend.append(element("span", "adoption-key", "Dashed line: adoption"));
    if (kinds.includes("concubinage")) legend.append(element("span", "concubinage-key", "Dotted line: concubinage"));
    footer.append(legend);
    return;
  }
  const rows = rowsFor(counts);
  const shown = (state.view === "timeline" && state.showAllRows) ? rows : rows.slice(0, 12);
  if (state.view === "timeline") chart.replaceChildren(renderTimeline(shown));
  else {
    const matrices = byVolume ? [scope] : scope.map((chapter) => [chapter]);
    chart.replaceChildren(...matrices.map((numbers) => renderMatrix(shown, numbers)));
    if (state.partner) chart.append(renderPairHistory());
  }
  if (state.view === "timeline") {
    if (state.partner) {
      const legend = element("span", "pair-key small", "Names both selected characters");
      legend.prepend(element("span", "pair-symbol"));
      footer.append(legend);
    } else footer.append(element("p", "small muted", "One tick per paragraph naming the character."));
    if (byVolume) footer.append(element("p", "small muted", "Chapter widths are proportional to their prose paragraph counts."));
    if (rows.length > 12) footer.append(button(state.showAllRows ? "Show top 12" : `Show all ${rows.length} rows`, "text-button", () => {
      state.showAllRows = !state.showAllRows;
      renderChart(counts);
    }));
    if (($("search").value || $("group").value || $("tag-filter").value) && rows.length === (state.partner ? 2 : 1)) {
      footer.append(element("p", "small muted", "No other characters match the filters in the selected chapters."));
    }
    const legend = element("div", "legend");
    for (const [key, [label, color]] of Object.entries(groups)) {
      const filter = button(label, "legend-item", () => {
        $("group").value = $("group").value === key ? "" : key;
        renderChart(counts);
        $("chart-footer").querySelector(`[data-group="${key}"]`)?.focus({ preventScroll: true });
      });
      filter.dataset.group = key;
      filter.style.setProperty("--person", color);
      filter.setAttribute("aria-pressed", String($("group").value === key));
      legend.append(filter);
    }
    footer.append(legend);
    updateActivePassages();
  } else {
    footer.append(element("p", "small muted", "Cells count paragraphs naming both characters. The diagonal counts paragraphs naming that one character."));
    if (rows.length > 12) footer.append(element("p", "small muted", "Showing 12 characters. Search or filter to see others."));
  }
}

function refreshTagFilter() {
  const filter = $("tag-filter");
  const previous = filter.value;
  const tags = [...new Set(Object.values(personalTags).flat())].sort((a, b) => a.localeCompare(b));
  filter.replaceChildren(new Option("All my tags", ""), ...tags.map((tag) => new Option(tag, tag)));
  filter.value = tags.includes(previous) ? previous : "";
}

function saveTags() {
  try {
    localStorage.setItem(tagStorageKey, JSON.stringify(personalTags));
    $("tag-status").textContent = "Saved in this browser. Tags don’t affect counts.";
  } catch {
    $("tag-status").textContent = "Browser storage is unavailable; tags last until you close this page.";
  }
  refreshTagFilter();
  renderDossier();
  renderChart();
}

function renderFamilyLinks(person) {
  const container = $("cast-family");
  container.replaceChildren();
  const branches = branchesFor(person);
  if (!branches.length) return;
  const details = element("details", "kin-details");
  details.open = ["family", "cast"].includes(state.view);
  details.append(element("summary", "", "Family connections"));
  const jumps = element("div", "kin-jumps");
  for (const key of branches) {
    jumps.append(button(`${family.branches[key][0]} ↗`, "text-button", () => showFamily(key)));
  }
  details.append(jumps);
  const ties = new Map();
  function add(label, relatives) {
    if (!relatives.length) return;
    if (!ties.has(label)) ties.set(label, new Set());
    for (const key of relatives) ties.get(label).add(key);
  }
  for (const [parents, children, kind] of Object.values(family.families)) {
    if (parents.includes(person)) {
      add(kind === "concubinage" ? (person === parents[0] ? "Concubine" : "Concubine of") : "Married to",
        parents.filter((key) => key !== person));
      add(kind === "adoption" ? "Adopted child" : "Children", children);
    }
    if (children.includes(person)) add(kind === "adoption" ? "Adoptive parent" : "Parents", parents);
  }
  for (const [label, keys] of ties) {
    const row = element("div", "kin-list");
    row.append(element("span", "kin-label", label));
    for (const key of keys) {
      row.append(characterLink(key, () => {
        if (state.view === "family") showFamily(branchPeople[state.branch].has(key) ? state.branch : branchesFor(key)[0], key);
        else setPair(key);
      }));
    }
    details.append(row);
  }
  container.append(details);
}

function renderDossier() {
  const { focus } = state;
  const person = characters[focus];
  const [label, color] = groups[person.group];
  $("cast-title").textContent = person.name;
  if (person.chinese.length) $("cast-title").append(" ", chinese(person.chinese[0]));
  $("cast-title").dataset.character = focus;
  const badge = element("span", "group-badge", label);
  badge.style.setProperty("--person", color);
  const details = $("cast-details");
  const badges = element("div", "group-badges");
  badges.append(badge);
  for (const [category, people] of Object.values(collections)) {
    if (people.includes(focus)) badges.append(element("span", "group-badge category-badge", category));
  }
  details.replaceChildren(badges, element("p", "bio", person.description));
  if (person.referenceOnly) details.append(element("p", "small muted", "Genealogy reference · not counted in the name index"));
  else {
    details.append(element("p", "small aliases", `Matched names: ${person.aliases.join(" · ")}`));
    if (["cast", "family"].includes(state.view)) details.append(button("Show on timeline ↗", "text-button timeline-jump", () => {
      state.view = "timeline";
      render();
      $("chart").querySelector(".pinned .name-button")?.focus({ preventScroll: true });
    }));
  }
  if (person.chinese.length > 1) {
    const alternatives = element("p", "small aliases", "Other Chinese forms: ");
    alternatives.append(chinese(person.chinese.slice(1).join(" · ")));
    details.append(alternatives);
  }
  renderFamilyLinks(focus);
  $("tag-list").replaceChildren(...(personalTags[focus] || []).map((tag) => {
    const remove = button(`${tag} ×`, "tag", () => {
      personalTags[focus] = personalTags[focus].filter((item) => item !== tag);
      saveTags();
    });
    remove.setAttribute("aria-label", `Remove tag ${tag}`);
    return remove;
  }));
}

function evidenceButton(chapter, position) {
  const [, spans] = chapters[chapter].paragraphs[position];
  const names = [...new Set(spans.map(([, , , surface]) => surface))];
  const control = button(`Ch. ${chapter} · ¶${position + 1}`, "locator", () => selectPassage(chapter, position));
  control.append(element("span", "locator-names", names.join(" · ")));
  control.dataset.chapter = chapter;
  control.dataset.position = position;
  return control;
}

function renderEvidence() {
  const container = $("evidence-list");
  if (state.view === "sets") {
    renderCombinationEvidence(container);
    return;
  }
  const scope = chartScope();
  const partner = state.view === "echoes" ? "" : state.partner;
  const byVolume = wholeVolumeScope();
  const hits = scope.map((chapter) => [chapter, positions(chapter, state.focus, partner)]);
  const count = hits.reduce((total, [, list]) => total + list.length, 0);
  const label = partner ? "Paragraphs naming both" : "Named paragraphs";
  container.replaceChildren(element("h3", "evidence-subtitle", `${label} · ${count}`));
  if (byVolume && count) {
    const label = element("label", "evidence-chapter-label small muted", "Passage chapter");
    const picker = element("select");
    picker.id = "evidence-chapter";
    picker.append(new Option("All chapters", ""), ...hits.filter(([, list]) => list.length).map(([chapter, list]) =>
      new Option(`${chapterLabel(chapter)} (${list.length})`, chapter)));
    picker.value = state.evidenceChapter || "";
    picker.addEventListener("change", () => {
      state.evidenceChapter = Number(picker.value) || null;
      state.showAllEvidence = false;
      renderEvidence();
      updateActivePassages();
      $(picker.id).focus({ preventScroll: true });
    });
    label.append(picker);
    container.append(label);
  }
  if (!count) container.append(element("p", "small muted", characters[state.focus].referenceOnly || characters[partner]?.referenceOnly
    ? "This genealogy reference is not included in the name index."
    : "No alias matches for this selection. This doesn’t rule out a shared scene or interaction."));
  const listed = byVolume && state.evidenceChapter ? hits.filter(([chapter]) => chapter === state.evidenceChapter) : hits;
  const isComparing = !byVolume && listed.length > 1;
  const limit = isComparing ? 4 : 8;
  const hasMore = isComparing ? listed.some(([, list]) => list.length > limit)
    : listed.reduce((sum, [, list]) => sum + list.length, 0) > limit;
  let remaining = limit;
  for (const [chapter, list] of listed) {
    if (isComparing) container.append(element("p", "eyebrow", `CHAPTER ${chapter} · ${list.length} MATCHES`));
    const shown = state.showAllEvidence ? list : list.slice(0, isComparing ? limit : remaining);
    remaining = Math.max(0, remaining - shown.length);
    container.append(...shown.map((position) => evidenceButton(chapter, position)));
  }
  if (hasMore) {
    container.append(button(state.showAllEvidence ? "Show fewer" : "Show all matching paragraphs", "text-button more-evidence", () => {
      state.showAllEvidence = !state.showAllEvidence;
      renderEvidence();
      updateActivePassages();
    }));
  }
  const related = notes.filter(([chapter, , , actor, target]) => scope.includes(chapter) &&
    (!byVolume || !state.evidenceChapter || chapter === state.evidenceChapter) &&
    (partner ? pairKey(actor, target) === pairKey(state.focus, partner) : [actor, target].includes(state.focus)));
  if (related.length && state.view !== "notes") {
    const excerpts = element("div", "evidence-notes");
    excerpts.append(element("h3", "evidence-subtitle", `Reading notes · ${related.length}`));
    for (const [chapter, locator, kind, , , summary] of related.slice(0, 8)) {
      const position = chapters[chapter].paragraphs.findIndex(([anchor]) => anchor === locator);
      const control = button(`Ch. ${chapter} · ${noteTypes[kind]}`, "locator", () => selectPassage(chapter, position));
      control.append(element("span", "locator-names", summary));
      excerpts.append(control);
    }
    if (related.length > 8) excerpts.append(button("Open reading notes", "text-button small", () => $("tab-notes").click()));
    container.append(excerpts);
  }
}

function selectPassage(chapter, position) {
  state.passage = { chapter, position };
  updateActivePassages();
  void renderPassage();
  const evidence = $("evidence-title");
  const bounds = evidence.getBoundingClientRect();
  const stacked = $("view-panel").getBoundingClientRect().right > bounds.left;
  if (stacked || bounds.top < 0 || bounds.bottom > innerHeight - 60) {
    evidence.scrollIntoView({ block: "start" });
  }
}

function updateActivePassages() {
  for (const control of document.querySelectorAll("[data-position][data-chapter]")) {
    const active = Number(control.dataset.chapter) === state.passage?.chapter && Number(control.dataset.position) === state.passage?.position;
    if (active) control.setAttribute("aria-current", "true");
    else control.removeAttribute("aria-current");
  }
}

function flattenParagraph(node) {
  if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) return node.nodeValue.replace(/\s+/gu, " ");
  if (node.localName === "br") return "\n";
  if (node.localName === "sup") return "";
  return Array.from(node.childNodes, flattenParagraph).join("");
}

function chapterPassages(chapter) {
  if (!state.passages.has(chapter)) {
    const promise = bookDocument(chapters[chapter].path).then((body) => {
      const paragraphs = new Map();
      for (const node of body.getElementsByTagNameNS("*", "p")) {
        if (node.id) paragraphs.set(node.id, flattenParagraph(node).split("\n").map((line) => line.replace(/ +/g, " ").trim()).join("\n").trim());
      }
      return paragraphs;
    });
    state.passages.set(chapter, promise);
  }
  return state.passages.get(chapter);
}

function passageText(text, spans) {
  const line = element("p", "passage-text");
  const points = Array.from(text);
  let cursor = 0;
  for (const [key, start, end, surface] of spans) {
    if (points.slice(start, end).join("") !== surface) return element("p", "passage-text", text);
    line.append(points.slice(cursor, start).join(""));
    const highlight = element("mark", key === state.focus || key === state.partner ? "selected-token" : "", surface);
    highlight.dataset.character = key;
    line.append(highlight);
    cursor = end;
  }
  line.append(points.slice(cursor).join(""));
  return line;
}

async function renderPassage() {
  const container = $("passage");
  container.replaceChildren();
  const selected = state.passage;
  if (!selected) {
    container.append(element("p", "small muted", "No passage selected."));
    return;
  }
  const { chapter, position } = selected;
  const [locator, spans] = chapters[chapter].paragraphs[position];
  const card = element("div", "passage-card");
  const bar = element("div", "passage-bar");
  bar.append(element("strong", "", `Ch. ${chapter} · ¶${position + 1}`));
  const controls = element("div", "passage-controls");
  const previous = button("←", "small-button", () => selectPassage(chapter, position - 1));
  previous.setAttribute("aria-label", "Previous prose paragraph");
  previous.disabled = position === 0;
  const next = button("→", "small-button", () => selectPassage(chapter, position + 1));
  next.setAttribute("aria-label", "Next prose paragraph");
  next.disabled = position === chapters[chapter].paragraphs.length - 1;
  controls.append(previous, next);
  bar.append(controls);
  const text = element("div");
  const location = element("p", "small locator-code", `${chapters[chapter].path.split("/").at(-1)}#${locator}`);
  location.title = `${chapters[chapter].path}#${locator}`;
  card.append(bar, text, location);
  container.append(card);
  if (!state.book) {
    const matches = [...new Set(spans.map(([, , , surface]) => surface))];
    if (matches.length) text.append(element("p", "small muted", `Matched here: ${matches.join(" · ")}`));
    return;
  }
  try {
    const paragraphs = await chapterPassages(chapter);
    if (state.passage !== selected || !text.isConnected) return;
    const paragraph = paragraphs.get(locator);
    if (!paragraph) throw new Error("This paragraph anchor could not be found.");
    text.append(passageText(paragraph.replace(/\s+/gu, " "), spans));
  } catch (error) {
    text.append(element("p", "small muted", error.message));
  }
}

function openZip(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder();
  // The central directory gives sizes even if entries have data descriptors.
  let end = view.byteLength - 22;
  const earliest = Math.max(0, end - 65535);
  while (end >= earliest && (view.getUint32(end, true) !== 0x06054b50 || end + 22 + view.getUint16(end + 20, true) !== view.byteLength)) end--;
  if (end < earliest) throw new Error("The EPUB archive directory was not found.");
  const entries = new Map();
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  for (let entry = 0; entry < count; entry++) {
    if (view.getUint32(offset, true) !== 0x02014b50) throw new Error("Unexpected EPUB archive directory entry.");
    const nameLength = view.getUint16(offset + 28, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    entries.set(name, {
      method: view.getUint16(offset + 10, true),
      size: view.getUint32(offset + 20, true),
      localOffset: view.getUint32(offset + 42, true),
    });
    offset += 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
  }
  async function readBytes(path) {
    const entry = entries.get(path);
    if (!entry) throw new Error(`File not found in the selected EPUB: ${path}`);
    const { method, size, localOffset } = entry;
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error("Unexpected EPUB file header.");
    const start = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
    const contents = bytes.subarray(start, start + size);
    if (method === 0) return contents;
    if (method !== 8) throw new Error("Unsupported EPUB compression method.");
    const stream = new Blob([contents]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return { readBytes, read: async (path) => decoder.decode(await readBytes(path)) };
}

function render() {
  const counts = totals();
  renderSelectors(counts);
  renderChapterHeadings();
  renderChart(counts);
  renderDossier();
  renderEvidence();
  updateActivePassages();
  void renderPassage();
}

function populateCategories() {
  for (const [label, options] of [["Cast categories", collections], ["Household or role", groups]]) {
    const optgroup = element("optgroup");
    optgroup.label = label;
    for (const [key, [name]] of Object.entries(options)) optgroup.append(new Option(name, key));
    $("group").append(optgroup);
  }
}

let tooltipAnchor = null;
let tooltipTimer;

function clearCharacterTooltip() {
  clearTimeout(tooltipTimer);
  tooltipAnchor?.removeAttribute("aria-describedby");
  tooltipAnchor = null;
  $("character-tooltip").hidden = true;
}

function positionCharacterTooltip() {
  if (!tooltipAnchor?.isConnected) return clearCharacterTooltip();
  const tooltip = $("character-tooltip");
  const box = tooltipAnchor.getBoundingClientRect();
  const clip = tooltipAnchor.closest(".family-scroll, .matrix-scroll")?.getBoundingClientRect();
  if (box.bottom < 0 || box.top > innerHeight || (clip &&
    (box.right < clip.left || box.left > clip.right || box.bottom < clip.top || box.top > clip.bottom))) {
    clearCharacterTooltip();
    return;
  }
  const top = box.bottom + tooltip.offsetHeight + 10 <= innerHeight
    ? box.bottom + 6 : Math.max(8, box.top - tooltip.offsetHeight - 6);
  const left = Math.min(Math.max(8, box.left), innerWidth - tooltip.offsetWidth - 8);
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

function showCharacterTooltip(anchor) {
  clearCharacterTooltip();
  const person = characters[anchor.dataset.character];
  if (!person) return;
  const tooltip = $("character-tooltip");
  const name = element("strong", "", person.name);
  if (person.chinese.length) name.append(" · ", chinese(person.chinese[0]));
  tooltip.replaceChildren(name, element("div", "", person.description));
  tooltipAnchor = anchor;
  tooltip.hidden = false;
  anchor.setAttribute("aria-describedby", tooltip.id);
  positionCharacterTooltip();
}

function setupTooltips() {
  const tooltip = $("character-tooltip");
  document.addEventListener("pointerover", (event) => {
    const anchor = event.target.closest("[data-character]");
    if (event.pointerType === "touch" || !anchor) return;
    if (anchor !== tooltipAnchor) showCharacterTooltip(anchor);
    else clearTimeout(tooltipTimer);
  });
  document.addEventListener("pointerout", (event) => {
    if (tooltipAnchor && tooltipAnchor.contains(event.target) && !tooltipAnchor.contains(event.relatedTarget) &&
      !tooltipAnchor.matches(":focus-visible")) tooltipTimer = setTimeout(clearCharacterTooltip, 180);
  });
  tooltip.addEventListener("pointerenter", () => clearTimeout(tooltipTimer));
  tooltip.addEventListener("pointerleave", () => {
    if (!tooltipAnchor?.matches(":focus-visible")) clearCharacterTooltip();
  });
  document.addEventListener("focusin", (event) => {
    if (event.target.matches("[data-character]:focus-visible")) showCharacterTooltip(event.target);
  });
  document.addEventListener("focusout", (event) => {
    if (event.target === tooltipAnchor) clearCharacterTooltip();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && tooltipAnchor) clearCharacterTooltip();
  });
  document.addEventListener("scroll", () => {
    if (tooltipAnchor) positionCharacterTooltip();
  }, true);
  window.addEventListener("resize", () => {
    if (tooltipAnchor) positionCharacterTooltip();
    if (state.view === "family") revealTreeNode(state.focus);
  });
}

function setupRail() {
  const rail = $("rail");
  const update = () => rail.classList.toggle("is-sticky", rail.offsetHeight > 0 && rail.offsetHeight <= window.innerHeight - 24);
  const observer = new ResizeObserver(update);
  observer.observe(rail);
  window.addEventListener("resize", update);
}

function setupDisplay() {
  const widthControl = $("page-width");
  const defaultWidth = Number(widthControl.defaultValue);
  const full = $("page-width-full");
  const language = $("matrix-language");
  const poemLanguage = $("poem-list-language");
  let display = {};
  try { display = JSON.parse(localStorage.getItem("stone-atlas-display-v1") || "{}") || {}; } catch { /* Optional storage. */ }
  let width = display.width === "full" ? "full" : Number(display.width) || defaultWidth;
  if (["english", "chinese", "both"].includes(display.language)) language.value = display.language;
  if (["english", "chinese", "both"].includes(display.poemLanguage)) poemLanguage.value = display.poemLanguage;
  populatePoemPicker();
  if (width !== "full") width = Math.min(Number(widthControl.max), Math.max(Number(widthControl.min), width));

  function updateWidth() {
    document.querySelector(".page").style.setProperty("--page-max", width === "full" ? "100vw" : `${width}px`);
    $("page-width-value").textContent = width === "full" ? "Full width" : `${width} px`;
    if (width !== "full") widthControl.value = width;
    full.setAttribute("aria-pressed", String(width === "full"));
    if (state.view === "family") revealTreeNode(state.focus);
  }

  function save() {
    try {
      localStorage.setItem("stone-atlas-display-v1", JSON.stringify({ width, language: language.value, poemLanguage: poemLanguage.value }));
    } catch { /* Optional storage. */ }
  }

  widthControl.addEventListener("input", () => { width = Number(widthControl.value); updateWidth(); save(); });
  full.addEventListener("click", () => { width = "full"; updateWidth(); save(); });
  $("page-width-reset").addEventListener("click", () => { width = defaultWidth; updateWidth(); save(); });
  language.addEventListener("change", () => { save(); renderChart(); });
  poemLanguage.addEventListener("change", () => { populatePoemPicker(); save(); });
  $("poem-select").addEventListener("change", (event) => {
    state.poem = event.target.value;
    renderChart();
  });
  $("display-settings").addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      $("display-settings").open = false;
      $("display-settings").querySelector("summary").focus();
    }
  });
  updateWidth();
}

populateCategories();
refreshTagFilter();
populateChapterDirectory();
setupDisplay();
setupTooltips();
setupRail();
$("analysis-scope").addEventListener("change", (event) => {
  state.wholeVolume = event.target.value === "volume";
  resetEvidence();
  render();
});
$("chapter").addEventListener("change", (event) => setChapter(Number(event.target.value)));
$("compare").addEventListener("change", (event) => setChapter(Number(event.target.value) || null, true));
$("focus").addEventListener("change", (event) => setPair(event.target.value, state.partner));
$("partner").addEventListener("change", (event) => setPair(state.focus, event.target.value));
for (const id of ["search", "group", "tag-filter", "volume-metric", "notes-query", "notes-kind"]) $(id).addEventListener("input", () => renderChart());
for (const tab of document.querySelectorAll("[data-view]")) {
  tab.addEventListener("click", () => {
    if (state.view === tab.dataset.view) return;
    const fromCast = state.view === "cast";
    const wasWhole = wholeVolumeScope();
    state.view = tab.dataset.view;
    if (wasWhole !== wholeVolumeScope()) resetEvidence();
    if (state.view === "family" && !branchPeople[state.branch].has(state.focus)) {
      state.branch = branchesFor(state.focus)[0] || state.branch;
    }
    render();
    if (state.view === "family" && fromCast) revealTreeNode(state.focus);
  });
}
$("tag-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const field = $("tag-input");
  const tag = field.value.trim();
  if (!tag) return;
  const tags = personalTags[state.focus] || [];
  if (!tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) personalTags[state.focus] = [...tags, tag];
  field.value = "";
  saveTags();
});
$("epub-file").addEventListener("change", async (event) => {
  const input = event.target;
  const file = input.files[0];
  if (!file) return;
  input.disabled = true;
  $("book-status").textContent = "Checking the selected EPUB…";
  try {
    if (!globalThis.crypto?.subtle || !globalThis.DecompressionStream) throw new Error("Open this page in a current version of Edge or Chrome to load the EPUB.");
    const buffer = await file.arrayBuffer();
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
    const digest = Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
    if (digest !== data.source.sha256) throw new Error(`This is not the indexed copy. Choose ${data.source.filename}.`);
    state.book = openZip(buffer);
    state.passages.clear();
    state.bookDocuments.clear();

    $("book-status").textContent = "EPUB verified and loaded locally. Nothing was uploaded.";
    await renderPassage();
  } catch (error) {
    $("book-status").textContent = error.message;
  } finally {
    if (["poems", "errata"].includes(state.view)) renderChart();
    input.value = "";
    input.disabled = false;
  }
});

render();
