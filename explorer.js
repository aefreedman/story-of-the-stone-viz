const data = JSON.parse(document.querySelector("#corpus").textContent);
const { chapters, characters, groups, collections, notes, family, poems, volumes } = data;
const chapterNumbers = Object.keys(chapters).map(Number);
const volumeNumbers = Object.keys(volumes).map(Number);
const notesByChapter = new Map(chapterNumbers.map((number) => [number, []]));
for (const entry of notes) notesByChapter.get(entry[0]).push(entry);
const branchPeople = Object.fromEntries(Object.entries(family.branches).map(([key, [, root, units]]) => [
  key, new Set([root, ...units.flatMap((unit) => family.families[unit].slice(0, 2).flat())]),
]));
const $ = (id) => document.getElementById(id);
const state = {
  chapter: 3,
  compare: null,
  volumeScope: null,
  notesKind: "",
  openNoteChapters: new Map(),
  setPeople: ["bao-yu", "dai-yu", "bao-chai", ""],
  setMask: 7,
  focus: "dai-yu",
  partner: "",
  view: "timeline",
  branch: "rong",
  poem: poems[0]?.id,
  errataOpen: new Set(),
  gridVolume: null,
  gridPage: 0,
  volumeCell: null,
  volumeCursor: null,
  showPairHistory: false,
  showAllRows: false,
  timelineEvidencePerson: "",
  showAllEvidence: false,
  openEvidenceChapters: new Set(),
  passage: null,
  showPassageContext: true,
  books: new Map(),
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

const noteTypes = { about: "About", action: "Action", speech: "Speech", scene: "Scene" };

function notePeople([, , kind, actor, target]) {
  return kind === "scene" ? actor : [actor, target];
}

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

function titleLines(number) {
  const lines = element("span", "title-lines");
  lines.append(...chapters[number].title.map((line) => element("span", "", line)));
  return lines;
}

function setChapter(number, compare = false) {
  if (state.view !== "echoes") state.volumeScope = null;
  if (compare) state.compare = number === state.chapter ? null : number;
  else {
    if (number === state.compare) state.compare = state.chapter;
    state.chapter = number;
  }
  refreshInvestigation();
}

function openChapterDirectory() {
  const dialog = $("chapter-directory");
  const canCompare = state.view !== "sets";
  const canChooseVolume = state.view !== "echoes";
  const wholeVolume = wholeVolumeScope();
  $("all-volumes").hidden = !canChooseVolume || volumeNumbers.length === 1;
  $("all-volumes").setAttribute("aria-pressed", String(state.volumeScope === "all"));
  $("clear-compare").hidden = !canCompare || !state.compare;
  $("chapter-picker-actions").hidden = $("all-volumes").hidden && $("clear-compare").hidden;
  function chapterRow(number) {
    const row = element("div", "directory-row");
    const primary = button(chapterLabel(number), "directory-main", () => {
      dialog.close();
      setChapter(number);
    });
    primary.append(titleLines(number));
    if (!wholeVolume && number === state.chapter) primary.setAttribute("aria-current", "true");
    row.append(primary);
    if (chapters[number].titleCorrected) {
      const erratum = button("†", "text-button chapter-erratum", () => {
        dialog.close();
        openTitleErratum(number);
      });
      erratum.setAttribute("aria-label", `Chapter ${number} title correction`);
      row.append(erratum);
    }
    if (canCompare && number !== state.chapter) {
      const compared = !wholeVolume && number === state.compare;
      const compare = button(compared ? "Comparing" : "Compare", "small-button chapter-compare", () => {
        dialog.close();
        if (compared) {
          state.compare = null;
          refreshInvestigation();
        } else setChapter(number, true);
      });
      compare.setAttribute("aria-label", compared ? `Stop comparing with chapter ${number}` : `Compare with chapter ${number}`);
      compare.setAttribute("aria-pressed", String(compared));
      row.append(compare);
    }
    return row;
  }
  const groups = volumeNumbers.map((volume) => {
    const edition = volumes[volume];
    const group = element("details", "directory-volume");
    group.open = volume === (typeof state.volumeScope === "number" && canChooseVolume
      ? state.volumeScope : chapters[state.chapter].volume);
    group.append(element("summary", "", `Volume ${volume} · ${edition.title}`));
    if (canChooseVolume) {
      const select = button(`Whole volume · ${edition.firstChapter}–${edition.lastChapter}`, "small-button volume-scope", () => selectVolume(volume));
      select.setAttribute("aria-pressed", String(state.volumeScope === volume));
      group.append(select);
    }
    group.append(...chaptersInVolume(volume).map(chapterRow));
    return group;
  });
  $("chapter-list").replaceChildren(...groups);
  dialog.showModal();
  dialog.scrollTop = 0;
  $("chapter-list").querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
}

function openTitleErratum(number) {
  openView("errata");
  const entry = $(`erratum-${chapters[number].titleAnchor}`);
  entry?.focus({ preventScroll: true });
  entry?.scrollIntoView({ block: "nearest" });
}

function selectedChapters() {
  return state.compare ? [state.chapter, state.compare] : [state.chapter];
}

function selectVolume(volume) {
  $("chapter-directory").close();
  if (state.volumeScope === volume) return;
  state.volumeScope = volume;
  refreshInvestigation();
}

function chaptersInVolume(volume) {
  return volume === "all" ? chapterNumbers : chapterNumbers.filter((number) => chapters[number].volume === volume);
}

function volumeScopeLabel() {
  return state.volumeScope === "all" ? "All volumes" : `Volume ${state.volumeScope}`;
}

function wholeVolumeScope() {
  return state.volumeScope !== null && ["timeline", "matrix", "notes", "sets"].includes(state.view);
}

function chartScope() {
  if (state.view === "echoes") return [...new Set(echoScope())];
  if (wholeVolumeScope()) return chaptersInVolume(state.volumeScope);
  return state.view === "sets" ? [state.chapter] : selectedChapters();
}

function resetEvidence() {
  state.passage = null;
  state.showAllEvidence = false;
  state.openEvidenceChapters.clear();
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
  const paragraphPositions = new Map(paragraphs.map(([anchor], position) => [anchor, position]));
  index[chapter] = { mentions, pairs, paragraphPositions };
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

function matchesFilters(key) {
  const query = $("search").value.trim().toLowerCase();
  const category = $("group").value;
  const tag = $("tag-filter").value;
  const person = characters[key];
  return (!category || category === person.group || collections[category]?.[1].includes(key)) &&
    (!tag || personalTags[key]?.includes(tag)) &&
    [person.name, ...person.chinese, ...person.aliases].some((name) => name.toLowerCase().includes(query));
}

function isReferenceView() {
  return ["poems", "errata"].includes(state.view);
}

function hasEvidenceRail() {
  return !isReferenceView() && !["cast", "family"].includes(state.view);
}

function rowsFor(counts) {
  const pinned = [state.focus, state.partner].filter((key) => key && !characters[key].referenceOnly);
  const otherRows = [...counts.keys()].filter((key) => !pinned.includes(key));
  otherRows.sort((a, b) => counts.get(b) - counts.get(a) || characters[a].name.localeCompare(characters[b].name));
  return [...pinned, ...otherRows];
}

function setPair(focus, partner = state.partner) {
  state.focus = focus;
  state.partner = focus && !characters[focus].referenceOnly && partner !== focus ? partner : "";
  $("tag-input").value = "";
  refreshInvestigation();
  $("rail").scrollTop = 0;
}

function refreshInvestigation() {
  const saved = state.passage;
  state.timelineEvidencePerson = "";
  resetEvidence();
  if (saved && passageFitsInvestigation(saved)) state.passage = saved;
  render();
}

function openView(view) {
  if (state.view === view) return;
  if ($("passage-dialog").open) $("passage-dialog").close();
  state.timelineEvidencePerson = "";
  state.view = view;
  render();
  $("rail").scrollTop = 0;
  if (view === "family") revealTreeNode(state.focus);
}

function nameButton(key, action) {
  const person = characters[key];
  const control = button(undefined, "name-button", action);
  control.append(element("span", "name-english", person.name));
  if (person.chinese.length) control.append(chinese(person.chinese[0]));
  control.style.setProperty("--person", groups[person.group][1]);
  control.dataset.character = key;
  return control;
}

function timelineStrips() {
  const byVolume = wholeVolumeScope();
  const strips = byVolume ? [chartScope()] : selectedChapters().map((chapter) => [chapter]);
  return strips.map((numbers) => {
    let length = 0;
    const segments = numbers.map((chapter) => {
      const start = length;
      length += chapters[chapter].paragraphs.length;
      return { chapter, start };
    });
    return { segments, length, label: byVolume ? `Chapters ${numbers[0]}–${numbers.at(-1)}` : `Ch. ${numbers[0]}` };
  });
}

function overviewRuler(strip) {
  const ruler = element("div", "chapter-ruler");
  const all = state.volumeScope === "all";
  const segments = all ? volumeSegments(strip) : strip.segments;
  for (const [i, { chapter, start }] of segments.entries()) {
    const volume = chapters[chapter].volume;
    const stop = segments[i + 1]?.start ?? strip.length;
    const guide = button(String(all ? volume : chapter), "chapter-guide", () => {
      if (all) selectVolume(volume);
      else {
        state.compare = null;
        setChapter(chapter);
      }
      $("scope-choice").focus();
    });
    guide.style.left = `${100 * start / strip.length}%`;
    guide.style.width = `${100 * (stop - start) / strip.length}%`;
    const label = all ? `Volume ${volume}: ${volumes[volume].title}` : `${chapterLabel(chapter)} · ${stop - start} prose paragraphs`;
    guide.title = label;
    guide.setAttribute("aria-label", label);
    ruler.append(guide);
  }
  return ruler;
}

function renderTimeline(rows) {
  const byVolume = wholeVolumeScope();
  const strips = timelineStrips();
  const chart = element("div", `timeline${strips.length > 1 ? " is-comparing" : ""}${state.partner ? " has-pair" : ""}${byVolume ? " is-volume" : ""}`);
  if (state.volumeScope === "all") chart.classList.add("is-all-volumes");
  const header = element("div", "timeline-grid track-header");
  header.append(element("div", "eyebrow row-caption", "CHARACTER"));
  for (const strip of strips) {
    const head = element("div", "track-heading");
    const labels = element("div", "track-labels");
    const unit = element("abbr", "track-unit", "Named ¶");
    unit.title = "Paragraphs naming the character";
    const label = state.volumeScope === "all" ? "Volumes" : strip.label;
    labels.append(element("strong", "", label), unit);
    head.append(labels);
    const ruler = byVolume ? overviewRuler(strip) : element("div", "ruler");
    if (!byVolume) ruler.append(element("span", "", "Start"), element("span", "", "End"));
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
      let count = 0;
      if (byVolume) {
        count = renderOverviewMarks(marks, strip, key, isPinned && state.partner);
      } else {
        const { chapter } = strip.segments[0];
        const hits = positions(chapter, key);
        count = hits.length;
        const shared = new Set(isPinned && state.partner ? positions(chapter, state.focus, state.partner) : []);
        for (const position of hits) {
          const mark = button("", shared.has(position) ? "mark shared" : "mark", () => selectPassage(chapter, position));
          mark.title = `${characters[key].name} · Ch. ${chapter}, prose ¶${position + 1}${shared.has(position) ? " · both selected names" : ""}`;
          mark.setAttribute("aria-label", mark.title);
          mark.tabIndex = -1; // Evidence provides keyboard access to the passage list.
          mark.dataset.chapter = chapter;
          mark.dataset.position = position;
          mark.style.left = `${100 * (position + 0.5) / strip.length}%`;
          mark.style.setProperty("--mark", groups[characters[key].group][1]);
          marks.append(mark);
        }
      }
      const value = byVolume && count
        ? button(count, "track-count track-passages", () => showTimelinePassages(key))
        : element("span", "track-count", count);
      value.setAttribute("aria-label", byVolume && count
        ? `Show ${count} passages naming ${characters[key].name}`
        : `${count} named paragraphs · ${strip.label}`);
      track.append(marks, value);
      row.append(track);
    }
    chart.append(row);
  }
  if (!byVolume || state.volumeScope === "all") return chart;
  const frame = element("div", "volume-timeline-scroll");
  frame.setAttribute("role", "region");
  frame.setAttribute("aria-label", `${volumeScopeLabel()} paragraph timeline`);
  chart.style.minWidth = `${Math.max(895, chartScope().length * 31)}px`;
  frame.tabIndex = 0;
  frame.append(chart);
  return frame;
}

function renderMatrix(rows, chapterList) {
  const frame = element("div", "matrix-scroll");
  const matrix = element("table", "matrix");
  const chapter = chapterList[0];
  const matrixId = chapterList.length > 1 ? "volume" : chapter;
  const label = matrixId === "volume" ? volumeScopeLabel() : `Ch. ${chapter}`;
  matrix.dataset.chapter = matrixId;
  matrix.setAttribute("aria-label", `${label}: paragraphs naming both characters`);
  const header = matrix.createTHead().insertRow();
  const corner = element("th", "matrix-corner");
  corner.append(element("span", "", label), element("span", "matrix-unit", "Co-mentions"));
  header.append(corner);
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
  const kindFilter = state.notesKind;
  const selected = $("notes-selected").checked ? [state.focus, state.partner].filter(Boolean) : [];
  const inVolume = new Map();
  for (const chapter of chapterList) {
    const available = notesByChapter.get(chapter);
    const entries = available.filter((entry) => (!kindFilter || entry[2] === kindFilter) &&
      selected.every((person) => notePeople(entry).includes(person)) &&
      (!query || [...notePeople(entry).flatMap((person) => [fullName(person), ...characters[person].aliases]), entry[5]]
        .some((value) => value.toLowerCase().includes(query))));
    if (chapterList.length > 1 && !entries.length) continue;
    const label = `${chapterLabel(chapter)} · ${entries.length} ${entries.length === 1 ? "entry" : "entries"}`;
    let section;
    if (wholeVolumeScope()) {
      const details = element("details", "chapter-notes");
      details.append(element("summary", "", label));
      const populate = () => {
        if (!details.open || details.childElementCount > 1) return;
        details.append(...entries.map(renderNoteEntry));
        updateActivePassages();
      };
      const defaultOpen = chapter === state.passage?.chapter || chapter === state.chapter && state.volumeScope !== "all";
      details.open = state.openNoteChapters.get(chapter) ?? defaultOpen;
      details.addEventListener("toggle", () => {
        if (!details.isConnected) return;
        state.openNoteChapters.set(chapter, details.open);
        populate();
      });
      populate();
      section = details;
    } else {
      section = element("section", "chapter-notes");
      section.append(element("h3", "", label), ...entries.map(renderNoteEntry));
      if (!entries.length) section.append(element("p", "empty", available.length ? "No notes match your filters." : "No reading notes for this chapter yet."));
    }
    const volume = chapters[chapter].volume;
    if (state.volumeScope === "all" && wholeVolumeScope()) {
      if (!inVolume.has(volume)) {
        const group = element("section", "volume-notes");
        group.append(element("h3", "", `Volume ${volume} · ${volumes[volume].title}`));
        inVolume.set(volume, group);
        panel.append(group);
      }
      inVolume.get(volume).append(section);
    } else panel.append(section);
  }
  if (!panel.childElementCount) panel.append(element("p", "empty", "No reading notes match your filters."));
  return panel;
}

function renderNoteEntry(entry) {
  const kind = entry[2];
  const note = element("article", "note");
  note.append(element("span", `note-badge ${kind}`, noteTypes[kind]));
  const people = element("h4");
  notePeople(entry).forEach((person, i) => {
    if (i) people.append(kind === "scene" ? " · " : " → ");
    people.append(characterLink(person, () => setPair(person)));
  });
  note.append(people, element("p", "muted", entry[5]), noteCitations(entry));
  return note;
}

function characterLink(key, action) {
  const person = characters[key];
  const link = button(person.name, "text-button character-link", action);
  if (person.chinese.length) link.append(" ", chinese(person.chinese[0]));
  link.dataset.character = key;
  return link;
}

const castFilterIds = ["search", "group", "tag-filter"];
let castPickerMode = null;

function updateCastFilterReset() {
  $("clear-cast-filters").hidden = !castFilterIds.some((id) => $(id).value);
}

function refreshCastFilters() {
  updateCastFilterReset();
  if ($("cast-picker").open) {
    renderCastPicker();
  } else if (state.view === "volume") {
    state.gridPage = 0;
    if (state.volumeCell && !matchesFilters(state.volumeCell.person)) {
      state.volumeCell = null;
      refreshInvestigation();
    } else renderChart();
  } else if (state.view === "cast") renderChart();
}

function restoreCastFilters() {
  if (!castPickerMode) return;
  const { previousFilters } = castPickerMode;
  castPickerMode = null;
  $("cast-filter-slot").append($("filters"));
  previousFilters.forEach((value, i) => { $(castFilterIds[i]).value = value; });
  updateCastFilterReset();
}

function openCastPicker(mode, slot) {
  if ($("cast-picker").open) return;
  restoreCastFilters();
  castPickerMode = { mode, slot, previousFilters: castFilterIds.map((id) => $(id).value) };
  for (const id of castFilterIds) $(id).value = "";
  $("clear-cast-filters").hidden = true;
  $("cast-picker-title").textContent = mode === "focus" ? "Focus on a character"
    : mode === "partner" ? "Pair with a character" : `Choose combination name ${slot + 1}`;
  $("picker-filter-slot").append($("filters"));
  renderCastPicker();
  $("cast-picker").showModal();
  $("search").focus();
  $("search").select();
}

function renderCastPicker() {
  const { mode, slot } = castPickerMode;
  const excluded = mode === "partner" ? [state.focus]
    : mode === "combination" ? state.setPeople.filter((_, index) => index !== slot) : [];
  const selected = mode === "focus" ? state.focus : mode === "partner" ? state.partner : state.setPeople[slot];
  $("cast-picker-list").replaceChildren(renderCast((key) => {
    $("cast-picker").close();
    restoreCastFilters();
    if (mode === "combination") {
      setCombinationPerson(slot, key);
      $(`combination-person-${slot}`)?.focus({ preventScroll: true });
    } else if (mode === "partner") setPair(state.focus, key);
    else setPair(key);
  }, selected, (key) => !excluded.includes(key) && (mode === "focus" || !characters[key].referenceOnly)));
}

function renderCast(onChoose = focusCastCard, selectedPerson = state.focus, include = () => true) {
  const list = element("div", "cast-directory");
  const people = Object.keys(characters).filter((key) => include(key) && matchesFilters(key))
    .sort((a, b) => characters[a].name.localeCompare(characters[b].name));
  if (!people.length) list.append(element("p", "empty", "No characters match your filters."));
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
      const card = nameButton(key, () => onChoose(key));
      card.dataset.castPerson = key;
      card.setAttribute("aria-pressed", String(key === selectedPerson));
      if (characters[key].referenceOnly) card.append(element("span", "cast-subtitle", "Genealogy reference"));
      grid.append(card);
    }
    bucket.append(grid);
    list.append(bucket);
  }
  return list;
}

function focusCastCard(key) {
  const scroll = window.scrollY;
  setPair(key);
  window.scrollTo(0, scroll);
  $("chart").querySelector(`[data-cast-person="${key}"]`)?.focus({ preventScroll: true });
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
  picker.replaceChildren();
  for (const volume of volumeNumbers) {
    const group = element("optgroup");
    group.label = `Volume ${volume} · ${volumes[volume].title}`;
    for (const poem of poems) {
      if (chapters[poem.chapter].volume !== volume) continue;
      let label = `Ch. ${poem.chapter} · ${poem.englishLabel}`;
      if (language === "both") label += ` — ${poem.label}`;
      if (language === "chinese") label = `第 ${poem.chapter} 回 · ${poem.label}`;
      const option = new Option(label, poem.id);
      option.lang = language === "chinese" ? "zh-Hant" : "en";
      group.append(option);
    }
    if (group.children.length) picker.append(group);
  }
  picker.value = state.poem || "";
}

function renderPoems() {
  const panel = element("div", "poem-view");
  const poem = poems.find(({ id }) => id === state.poem);
  if (!poem) {
    panel.append(element("p", "empty", "There are no poems here yet."));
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
  const { volume, path } = chapters[poem.chapter];
  translation.append(element("h2", "poem-language", `${volumes[volume].translator} translation`));
  const english = element("div", "poem-english");
  if (state.books.has(volume)) {
    english.append(element("p", "small muted", "Loading verse…"));
    chapterPassages(poem.chapter).then((paragraphs) => {
      if (!english.isConnected) return;
      const stanzas = poem.anchors.map((anchor) => paragraphs.get(anchor));
      if (stanzas.some((stanza) => !stanza)) throw new Error("We couldn’t find this verse in your EPUB.");
      english.replaceChildren(...stanzas.map((stanza) => element("p", "poem-verse", stanza)));
    }).catch((error) => {
      if (english.isConnected) english.replaceChildren(element("p", "small muted", error.message));
    });
  } else {
    english.append(button(`Open Volume ${volume} EPUB`, "text-button small", () => $("epub-file").click()));
  }
  const locator = element("p", "small locator-code", `Volume ${volume} · Chapter ${poem.chapter}`);
  locator.title = `${path} · ${poem.anchors.join(" · ")}`;
  translation.append(english, locator);
  texts.append(original, translation);
  panel.append(texts);
  return panel;
}

function renderChart(counts = totals()) {
  clearCharacterTooltip();
  $("view-panel").setAttribute("aria-labelledby", `tab-${state.view}`);
  const byVolume = wholeVolumeScope();
  const singlePane = isReferenceView();
  $("rail").hidden = singlePane;
  $("workspace").classList.toggle("single-pane", singlePane);
  $("workspace").classList.toggle("family-workspace", state.view === "family");
  $("evidence-slot").hidden = !hasEvidenceRail();
  const usesChapterScope = ["timeline", "matrix", "notes", "sets", "echoes"].includes(state.view);
  const scopeChoice = $("scope-choice");
  scopeChoice.hidden = !usesChapterScope;
  scopeChoice.textContent = byVolume ? volumeScopeLabel()
    : state.compare && state.view !== "sets" ? `Chapters ${state.chapter} + ${state.compare}` : chapterLabel(state.chapter);
  scopeChoice.setAttribute("aria-label", `${scopeChoice.textContent}: choose chapters`);
  $("view-controls").hidden = !usesChapterScope && !["cast", "volume"].includes(state.view);
  $("cast-filter-slot").hidden = !["cast", "volume"].includes(state.view);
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
    const previous = chart.querySelector(".volume-scroll");
    const scroll = previous ? [previous.scrollLeft, previous.scrollTop] : [];
    const panel = renderVolume();
    const frame = panel.querySelector(".volume-scroll");
    chart.replaceChildren(panel);
    if (frame && previous?.dataset.scope === frame.dataset.scope) {
      frame.scrollTo(scroll[0], previous.dataset.page === frame.dataset.page ? scroll[1] : 0);
    }
    return;
  }
  if (state.view === "poems") {
    chart.replaceChildren(renderPoems());
    return;
  }
  if (state.view === "notes") {
    chart.replaceChildren(renderNotes(scope));
    updateActivePassages();
    return;
  }
  if (state.view === "cast") {
    chart.replaceChildren(renderCast());
    return;
  }
  if (state.view === "family") {
    chart.replaceChildren(renderFamily());
    const legend = element("p", "family-legend small muted");
    const kinds = family.branches[state.branch][2].map((unit) => family.families[unit][2]);
    if (kinds.includes("adoption")) legend.append(element("span", "adoption-key", "Adoption"));
    if (kinds.includes("concubinage")) legend.append(element("span", "concubinage-key", "Concubinage"));
    if (legend.childElementCount) footer.append(legend);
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
      const legend = element("span", "pair-key small", "Both names");
      legend.prepend(element("span", "pair-symbol"));
      footer.append(legend);
    }
    if (rows.length > 12) footer.append(button(state.showAllRows ? "Show top 12" : `Show all ${rows.length} rows`, "text-button", () => {
      state.showAllRows = !state.showAllRows;
      renderChart(counts);
    }));
    updateActivePassages();
  } else {
    const count = rows.length > shown.length ? `${shown.length} of ${rows.length} names` : "Up to 12 names";
    footer.append(element("p", "small muted", `${count}. Your selected characters come first. The rest are ranked by how many paragraphs name them here.`));
  }
}

function refreshTagFilter() {
  const filter = $("tag-filter");
  const previous = filter.value;
  const tags = [...new Set(Object.values(personalTags).flat())].sort((a, b) => a.localeCompare(b));
  filter.replaceChildren(new Option("All my tags", ""), ...tags.map((tag) => new Option(tag, tag)));
  filter.value = tags.includes(previous) ? previous : "";
  filter.hidden = !tags.length;
}

function saveTags() {
  try {
    localStorage.setItem(tagStorageKey, JSON.stringify(personalTags));
    $("tag-status").textContent = "Saved";
  } catch {
    $("tag-status").textContent = "Your tags will be lost when you close or reload this page.";
  }
  refreshTagFilter();
  renderDossier();
  if (state.view === "volume") refreshCastFilters();
  else renderChart();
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
  const choice = $("focus-choice");
  choice.textContent = person?.name || "Choose a character";
  if (person?.chinese.length) choice.append(" ", chinese(person.chinese[0]));
  if (person) {
    choice.dataset.character = focus;
    choice.setAttribute("aria-label", `${fullName(focus)}: choose a character`);
  } else {
    delete choice.dataset.character;
    choice.removeAttribute("aria-label");
  }
  $("clear-people").hidden = !person;
  $("partner-control").hidden = !person || person.referenceOnly || ["echoes", "family"].includes(state.view);
  $("partner-choice").textContent = state.partner ? `With ${fullName(state.partner)}` : "Pair with…";
  $("clear-partner").hidden = !state.partner;
  $("notes-people-filter").hidden = !person || state.view !== "notes";
  $("tag-form").hidden = !person;
  if (!person) {
    $("cast-details").replaceChildren();
    $("cast-family").replaceChildren();
    return;
  }
  const [label, color] = groups[person.group];
  const badge = element("span", "group-badge", label);
  badge.style.setProperty("--person", color);
  const details = $("cast-details");
  const badges = element("div", "group-badges");
  badges.append(badge);
  for (const [category, people] of Object.values(collections)) {
    if (people.includes(focus)) badges.append(element("span", "group-badge category-badge", category));
  }
  details.replaceChildren(badges, element("p", "bio", person.description));
  if (person.referenceOnly) details.append(element("p", "small muted", "Genealogy reference"));
  else {
    details.append(element("p", "small aliases", `Matched names: ${person.aliases.join(" · ")}`));
    if (["cast", "family"].includes(state.view)) details.append(button("Show on timeline ↗", "text-button timeline-jump", () => {
      openView("timeline");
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

function paragraphLabel(position, end = position) {
  return position === end ? `¶${position + 1}` : `¶${position + 1}–${end + 1}`;
}

function noteCitations(entry, inSidebar = false) {
  const [chapter, anchor, kind, , , summary, endAnchor = anchor, references = []] = entry;
  const group = element("div", "note-citations");
  for (const [indexInNote, [number, first, last = first]] of [[chapter, anchor, endAnchor], ...references].entries()) {
    const positions = index[number].paragraphPositions;
    const position = positions.get(first);
    const end = positions.get(last);
    const span = paragraphLabel(position, end);
    const primary = indexInNote === 0;
    const label = !primary ? `Supporting passage · Ch. ${number} ${span} ↗`
      : inSidebar ? `Ch. ${number} · ${span} · ${noteTypes[kind]}` : `Read ${span} ↗`;
    const control = button(label, inSidebar && primary ? "locator" : "text-button", () => selectPassage(number, position, end));
    control.dataset.chapter = number;
    control.dataset.position = position;
    control.dataset.endPosition = end;
    if (inSidebar && primary) control.append(element("span", "locator-names", summary));
    group.append(control);
  }
  return group;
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

function evidenceSelection() {
  if (state.view === "volume") {
    const cell = state.volumeCell;
    return { scope: cell ? [cell.chapter] : [], people: cell ? [cell.person] : [] };
  }
  const scope = hasEvidenceRail() ? chartScope() : state.volumeScope ? chaptersInVolume(state.volumeScope) : selectedChapters();
  if (state.view === "timeline" && wholeVolumeScope() && state.timelineEvidencePerson) {
    return { scope, people: [state.timelineEvidencePerson] };
  }
  return { scope, people: [state.focus, state.view === "echoes" ? "" : state.partner].filter(Boolean) };
}

function notesForPeople(scope, people) {
  return scope.flatMap((chapter) => notesByChapter.get(chapter)).filter((entry) => people.every((person) => notePeople(entry).includes(person)));
}

function passageFitsInvestigation({ chapter, position, end }) {
  if (state.view === "sets") return position === end &&
    combinationGroups().groups[state.setMask]?.some(([number, mark]) => number === chapter && mark === position);
  const { scope, people } = evidenceSelection();
  if (scope.includes(chapter) && (!people.length || (position === end && positions(chapter, ...people).includes(position)))) return true;
  return notesForPeople(scope, people).some(([number, first, , , , , last = first, refs = []]) =>
    [[number, first, last], ...refs].some(([refChapter, start, finish = start]) => refChapter === chapter &&
      index[chapter].paragraphPositions.get(start) === position && index[chapter].paragraphPositions.get(finish) === end));
}

let evidenceCount = 0;
let compactReader = false;

function updatePassageLauncher() {
  const launcher = $("open-passages");
  launcher.hidden = !compactReader || !hasEvidenceRail();
  launcher.textContent = evidenceCount ? `Passages (${evidenceCount})` : "Passages";
}

function renderEvidence() {
  const container = $("evidence-list");
  const actions = $("evidence-actions");
  actions.replaceChildren();
  evidenceCount = 0;
  if (!hasEvidenceRail()) {
    updatePassageLauncher();
    return;
  }
  if (state.view === "sets") {
    evidenceCount = renderCombinationEvidence(container);
    updatePassageLauncher();
    return;
  }
  const { scope, people } = evidenceSelection();
  if (state.view === "timeline" && state.timelineEvidencePerson) {
    actions.append(button("Back to selected cast", "text-button small", () => {
      const person = state.timelineEvidencePerson;
      showTimelinePassages("");
      if (compactReader && $("passage-dialog").open) $("passage-dialog").querySelector("form button").focus();
      else $("chart").querySelector(`[data-character="${person}"] + .track-cell .track-passages`)?.focus({ preventScroll: true });
    }));
  }
  if (!people.length) {
    container.replaceChildren();
    if (state.view === "volume" && !state.passage) container.append(element("p", "small muted", "Choose a square in the grid to see its passages."));
    updatePassageLauncher();
    return;
  }
  const [focus, partner] = people;
  const hits = scope.map((chapter) => [chapter, positions(chapter, focus, partner)]);
  evidenceCount = hits.reduce((total, [, list]) => total + list.length, 0);
  updatePassageLauncher();
  const label = partner ? "Paragraphs naming both" : "Named paragraphs";
  if (state.view === "volume") {
    actions.append(button("Open chapter in Timeline", "text-button small", () => openTimelineChapter(scope[0], focus)));
  }
  container.replaceChildren(element("h3", "evidence-subtitle", `${label} · ${evidenceCount}`),
    element("p", "small muted evidence-selection", `${people.map((person) => characters[person].name).join(" + ")} · ${wholeVolumeScope() ? volumeScopeLabel() : scope.map(chapterLabel).join(" + ")}`));
  if (characters[focus].referenceOnly) container.append(element("p", "small muted", "This character appears in the family tree."));
  if (wholeVolumeScope()) {
    const initialChapter = hits.find(([chapter, list]) => chapter === state.chapter && list.length)?.[0]
      ?? hits.find(([, list]) => list.length)?.[0];
    if (state.openEvidenceChapters.size === 0 && initialChapter) state.openEvidenceChapters.add(initialChapter);
    for (const [chapter, list] of hits) {
      if (!list.length) continue;
      const group = element("details", "evidence-chapter");
      group.open = state.openEvidenceChapters.has(chapter) || state.passage?.chapter === chapter;
      group.append(element("summary", "", `${chapterLabel(chapter)} · ${list.length}`));
      const populate = () => {
        if (group.childElementCount === 1 && group.open) {
          group.append(...list.map((position) => evidenceButton(chapter, position)));
          if (group.isConnected) updateActivePassages();
        }
      };
      group.addEventListener("toggle", () => {
        if (!group.isConnected) return;
        if (group.open) state.openEvidenceChapters.add(chapter);
        else state.openEvidenceChapters.delete(chapter);
        populate();
      });
      populate();
      container.append(group);
    }
  } else {
    const limit = scope.length > 1 ? 4 : 8;
    for (const [chapter, list] of hits) {
      if (scope.length > 1) container.append(element("p", "eyebrow", `CHAPTER ${chapter} · ${list.length} MATCHES`));
      const shown = state.showAllEvidence ? list : list.slice(0, limit);
      container.append(...shown.map((position) => evidenceButton(chapter, position)));
    }
    if (hits.some(([, list]) => list.length > limit)) {
      const more = button(state.showAllEvidence ? "Show fewer" : "Show all matching paragraphs", "text-button more-evidence", () => {
        state.showAllEvidence = !state.showAllEvidence;
        renderEvidence();
        updateActivePassages();
        container.querySelector(".more-evidence")?.focus({ preventScroll: true });
      });
      container.append(more);
    }
  }
  const related = notesForPeople(scope, people);
  if (related.length && state.view !== "notes") {
    const excerpts = element("div", "evidence-notes");
    let listed = Math.min(related.length, 8);
    if (partner) {
      const attributed = related.filter((entry) => entry[2] !== "scene");
      const scenes = related.filter((entry) => entry[2] === "scene");
      listed = Math.min(attributed.length, 6) + Math.min(scenes.length, 2);
      if (attributed.length) excerpts.append(element("h3", "evidence-subtitle", `Attributed notes · ${attributed.length}`),
        ...attributed.slice(0, 6).map((entry) => noteCitations(entry, true)));
      if (scenes.length) excerpts.append(element("h3", "evidence-subtitle", `Scene context · ${scenes.length}`),
        ...scenes.slice(0, 2).map((entry) => noteCitations(entry, true)));
    } else excerpts.append(element("h3", "evidence-subtitle", `Reading notes · ${related.length}`),
      ...related.slice(0, 8).map((entry) => noteCitations(entry, true)));
    if (related.length > listed && !["volume", "echoes"].includes(state.view)) {
      excerpts.append(button("Open notes for selected cast", "text-button small", () => {
        $("notes-selected").checked = true;
        openView("notes");
        $("tab-notes").focus({ preventScroll: true });
      }));
    }
    container.append(excerpts);
  }
}

function openPassageReader() {
  const dialog = $("passage-dialog");
  if (!compactReader || dialog.open || !hasEvidenceRail()) return;
  $("mobile-evidence-slot").append($("evidence"));
  dialog.showModal();
}

function selectPassage(chapter, position, end = position) {
  state.passage = { chapter, position, end };
  updateActivePassages();
  void renderPassage();
  if (compactReader) {
    const dialog = $("passage-dialog");
    openPassageReader();
    dialog.scrollTop = 0;
  } else revealEvidence();
}

function revealEvidence() {
  const rail = $("rail");
  const title = $("evidence-title");
  const bounds = rail.getBoundingClientRect();
  const top = title.getBoundingClientRect().top;
  if (top < bounds.top || top + 100 > bounds.bottom) rail.scrollTop += top - bounds.top - 8;
  if (title.getBoundingClientRect().top < 0 || title.getBoundingClientRect().bottom > innerHeight) {
    title.scrollIntoView({ block: "start" });
  }
}

function updateActivePassages() {
  const selected = state.passage;
  updateTimelineHighlights(selected);
  for (const control of document.querySelectorAll("[data-position][data-chapter]")) {
    const position = Number(control.dataset.position);
    const end = control.dataset.endPosition;
    const active = selected && Number(control.dataset.chapter) === selected.chapter &&
      (end === undefined ? position >= selected.position && position <= selected.end
        : position === selected.position && Number(end) === selected.end);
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
    const { volume, path, paragraphs: indexed } = chapters[chapter];
    const locators = new Set(indexed.map(([locator]) => locator));
    for (const poem of poems) if (poem.chapter === chapter) for (const locator of poem.anchors) locators.add(locator);
    const promise = bookDocument(volume, path).then((body) => {
      const paragraphs = new Map();
      Array.from(body.getElementsByTagName("*")).forEach((node, offset) => {
        if (node.localName !== "p" && !(node.localName === "blockquote" && !node.getElementsByTagNameNS("*", "p").length)) return;
        const locator = node.getAttribute("id") || `e:${offset + 1}`;
        if (!locators.has(locator)) return;
        if (paragraphs.has(locator)) throw new Error(`Duplicate source locator in Volume ${volume}, chapter ${chapter}: ${locator}`);
        const lines = flattenParagraph(node).split("\n").map((line) => line.replace(/ +/g, " ").trim());
        paragraphs.set(locator, lines.join("\n").trim());
      });
      if (paragraphs.size !== locators.size) throw new Error(`Missing source locators in Volume ${volume}, chapter ${chapter}.`);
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
  const chineseWasOpen = Boolean(container.querySelector(".chinese-parallel[open]"));
  container.replaceChildren();
  const selected = state.passage;
  if (!selected) return;
  const { chapter, position, end } = selected;
  const { volume, path, paragraphs: indexed } = chapters[chapter];
  const hasBook = state.books.has(volume);
  const startAnchor = indexed[position][0];
  const endAnchor = indexed[end][0];
  const formatAnchor = (anchor) => anchor.startsWith("e:") ? ` · source element ${anchor.slice(2)}` : `#${anchor}`;
  const locationSuffix = `${formatAnchor(startAnchor)}${end === position ? "" : ` – ${formatAnchor(endAnchor)}`}`;
  const card = element("div", "passage-card");
  const bar = element("div", "passage-bar");
  bar.append(element("strong", "", `Ch. ${chapter} · ${paragraphLabel(position, end)}`));
  const controls = element("div", "passage-controls");
  const clear = button("×", "small-button", () => {
    state.passage = null;
    updateActivePassages();
    void renderPassage();
    const first = $("evidence-list").querySelector(".locator, summary");
    const root = $("passage-dialog").open ? $("passage-dialog") : $("evidence");
    (first || root.querySelector("button") || $("focus-choice")).focus({ preventScroll: true });
  });
  clear.setAttribute("aria-label", "Clear selected passage");
  const before = Math.max(0, position - 1);
  const after = Math.min(indexed.length - 1, end + 1);
  const text = element("div", "passage-excerpt");
  const chinese = chineseParallel(chapter, startAnchor, endAnchor, state.showPassageContext);
  if (chinese instanceof HTMLDetailsElement) chinese.open = chineseWasOpen;
  if ((hasBook && (before < position || after > end)) || chinese.querySelector(".chinese-context")) {
    const context = button("Context", "small-button passage-context-toggle", () => {
      state.showPassageContext = !state.showPassageContext;
      context.setAttribute("aria-pressed", String(state.showPassageContext));
      for (const row of card.querySelectorAll(".passage-context, .chinese-context")) row.hidden = !state.showPassageContext;
    });
    context.setAttribute("aria-label", "Show surrounding text");
    context.setAttribute("aria-pressed", String(state.showPassageContext));
    controls.append(context);
  }
  function step(label, name, nextPosition, destination) {
    const control = button(label, "small-button", () => {
      selectPassage(chapter, nextPosition);
      const sibling = $("passage").querySelector(`[data-step="${destination}"]:not(:disabled)`);
      (sibling || $("passage").querySelector("[data-step]:not(:disabled)"))?.focus({ preventScroll: true });
    });
    control.dataset.step = destination;
    control.setAttribute("aria-label", name);
    control.disabled = nextPosition < 0 || nextPosition >= indexed.length;
    return control;
  }
  controls.append(step("←", "Previous prose paragraph", position - 1, "previous"),
    step("→", "Next prose paragraph", end + 1, "next"), clear);
  bar.append(controls);
  const location = element("p", "small locator-code", `${path.split("/").at(-1)}${locationSuffix}`);
  location.title = `${path}${locationSuffix}`;
  card.append(bar, text, location, chinese);
  container.append(card);
  if (!hasBook) {
    const matches = new Set();
    for (const [, spans] of indexed.slice(position, end + 1)) {
      for (const [, , , surface] of spans) matches.add(surface);
    }
    if (matches.size) text.append(element("p", "small muted", `Matched names: ${[...matches].join(" · ")}`));
    text.append(button(`Open Volume ${volume} EPUB`, "text-button small", () => $("epub-file").click()));
    return;
  }
  try {
    const paragraphs = await chapterPassages(chapter);
    if (state.passage !== selected || !text.isConnected) return;
    const excerpt = document.createDocumentFragment();
    for (let offset = before; offset <= after; offset++) {
      const [locator, spans] = indexed[offset];
      const paragraph = paragraphs.get(locator);
      if (!paragraph) throw new Error(`Paragraph ${offset + 1} could not be found.`);
      const cited = offset >= position && offset <= end;
      const row = element("div", cited ? "passage-paragraph passage-cited" : "passage-paragraph passage-context");
      row.hidden = !cited && !state.showPassageContext;
      const label = `${cited ? "" : "Context · "}${paragraphLabel(offset)}`;
      row.append(element("span", "passage-number", label), passageText(paragraph.replace(/\s+/gu, " "), spans));
      excerpt.append(row);
    }
    text.append(excerpt);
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
  renderChart();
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
  const dialog = $("passage-dialog");
  dialog.addEventListener("close", () => {
    if (!dialog.open) $("evidence-slot").append($("evidence"));
  });
  $("open-passages").addEventListener("click", openPassageReader);
  const observer = new ResizeObserver(([entry]) => {
    compactReader = entry.contentRect.width <= 930;
    if (!compactReader && dialog.open) dialog.close();
    updatePassageLauncher();
  });
  observer.observe(document.querySelector(".page"));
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
setupVolumeNav();
setupDisplay();
setupTooltips();
setupRail();
$("scope-choice").addEventListener("click", openChapterDirectory);
$("all-volumes").addEventListener("click", () => selectVolume("all"));
$("clear-compare").addEventListener("click", () => {
  $("chapter-directory").close();
  state.compare = null;
  refreshInvestigation();
});
$("focus-choice").addEventListener("click", () => openCastPicker("focus"));
$("partner-choice").addEventListener("click", () => openCastPicker("partner"));
$("clear-partner").addEventListener("click", () => {
  setPair(state.focus, "");
  $("partner-choice").focus();
});
$("clear-people").addEventListener("click", () => {
  $("notes-selected").checked = false;
  setPair("", "");
  $("focus-choice").focus();
});
$("cast-picker").addEventListener("close", () => {
  if (!$("cast-picker").open) restoreCastFilters();
});
for (const id of castFilterIds) $(id).addEventListener("input", refreshCastFilters);
$("clear-cast-filters").addEventListener("click", () => {
  for (const id of castFilterIds) $(id).value = "";
  refreshCastFilters();
  $("search").focus();
});
for (const id of ["volume-metric", "notes-query", "notes-selected"]) $(id).addEventListener("input", () => renderChart());
for (const control of $("notes-kind").querySelectorAll("[data-type]")) {
  control.addEventListener("click", () => {
    state.notesKind = control.dataset.type;
    for (const item of $("notes-kind").querySelectorAll("[data-type]")) {
      item.setAttribute("aria-pressed", String(item === control));
    }
    renderChart();
  });
}
for (const tab of document.querySelectorAll("[data-view]")) {
  tab.addEventListener("click", () => openView(tab.dataset.view));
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
  const files = [...input.files];
  if (!files.length) return;
  input.disabled = true;
  $("book-status").textContent = files.length === 1 ? "Checking the EPUB…" : "Checking the EPUBs…";
  try {
    if (!globalThis.crypto?.subtle || !globalThis.DecompressionStream) throw new Error("Open this page in a current version of Edge or Chrome to load the EPUB.");
    let rejected = 0;
    for (const file of files) {
      const buffer = await file.arrayBuffer();
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
      const digest = Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
      const volume = volumeNumbers.find((number) => volumes[number].sha256 === digest);
      if (volume) state.books.set(volume, openZip(buffer));
      else rejected++;
    }
    const loaded = volumeNumbers.filter((volume) => state.books.has(volume));
    const success = loaded.length ? `${loaded.length === 1 ? "Volume" : "Volumes"} ${loaded.join(", ")} loaded locally.` : "";
    const error = rejected ? `The atlas couldn’t match ${rejected === 1 ? "one EPUB" : `${rejected} EPUBs`} to these editions.` : "";
    $("book-status").textContent = [success, error].filter(Boolean).join(" ");
    await renderPassage();
  } catch (error) {
    $("book-status").textContent = error.message;
  } finally {
    if (["poems", "errata"].includes(state.view)) renderChart();
    for (const details of $("sources").querySelectorAll(".review-passage[open]:not([hidden])")) {
      void renderReviewPassage(details);
    }
    input.value = "";
    input.disabled = false;
  }
});

setupSiteNavigation();
