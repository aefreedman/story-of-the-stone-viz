// Across-chapter views use the same paragraph-level index as the timeline.
function openTimelineChapter(chapter, focus, partner = state.partner) {
  if ($("passage-dialog").open) $("passage-dialog").close();
  if (state.compare === chapter) state.compare = state.chapter;
  state.chapter = chapter;
  state.volumeScope = null;
  state.view = "timeline";
  setPair(focus, partner);
  $("tab-timeline").focus({ preventScroll: true });
  document.querySelector(".view-bar").scrollIntoView({ block: "start" });
}

function inspectVolumeCell(chapter, person, table) {
  state.volumeCell = { person, chapter };
  if (state.passage && !passageFitsInvestigation(state.passage)) resetEvidence();
  for (const control of table.querySelectorAll(".volume-cell")) {
    control.setAttribute("aria-pressed", String(control.dataset.person === person && Number(control.dataset.chapter) === chapter));
  }
  renderEvidence();
  updateActivePassages();
  void renderPassage();
  if (compactReader) openPassageReader();
  else revealEvidence();
}

function renderVolume() {
  const panel = element("div", "volume-view");
  const numbers = Object.keys(chapters).map(Number);
  const firstChapter = new Map();
  for (const chapter of numbers) {
    for (const person of index[chapter].mentions.keys()) {
      if (!firstChapter.has(person)) firstChapter.set(person, chapter);
    }
  }
  const people = [...firstChapter.keys()].sort((a, b) =>
    firstChapter.get(a) - firstChapter.get(b) || characters[a].name.localeCompare(characters[b].name));
  const perHundred = $("volume-metric").value === "rate";
  const thresholds = perHundred ? [2, 5, 10, 20] : [5, 10, 20, 40];
  const captions = perHundred ? ["0", "<2", "2–<5", "5–<10", "10–<20", "20+"] : ["0", "1–4", "5–9", "10–19", "20–39", "40+"];
  const legend = element("div", "volume-legend small");
  legend.append(element("span", "muted", perHundred ? "Named paragraphs per 100" : "Named paragraphs"));
  captions.forEach((label, level) => {
    const swatch = element("span", "volume-key", label);
    swatch.dataset.level = level;
    legend.append(swatch);
  });
  panel.append(legend);
  const frame = element("div", "volume-scroll");
  const table = element("table", "volume-table");
  table.style.minWidth = `${155 + chapterNumbers.length * 26}px`;
  table.setAttribute("aria-label", perHundred ? "Named paragraphs per 100, by character and chapter" : "Named paragraphs by character and chapter");
  const characterColumn = element("colgroup");
  characterColumn.append(element("col", "volume-character-column"));
  table.append(characterColumn);
  for (const volume of volumeNumbers) {
    const chapterColumns = element("colgroup");
    chapterColumns.span = chaptersInVolume(volume).length;
    table.append(chapterColumns);
  }
  const headingRows = table.createTHead();
  if (volumeNumbers.length > 1) {
    const volumeRow = headingRows.insertRow();
    volumeRow.append(element("th"));
    for (const volume of volumeNumbers) {
      const heading = element("th", "volume-group", `Volume ${volume}`);
      heading.colSpan = chaptersInVolume(volume).length;
      heading.scope = "colgroup";
      volumeRow.append(heading);
    }
  }
  const header = headingRows.insertRow();
  header.append(element("th", "", "Character"));
  for (const chapter of numbers) {
    const heading = element("th", "", chapter);
    heading.scope = "col";
    heading.setAttribute("aria-label", chapterLabel(chapter));
    heading.title = chapters[chapter].title.join(" / ");
    header.append(heading);
  }
  const body = table.createTBody();
  const controls = [];
  const active = state.volumeCursor || state.volumeCell || { person: state.focus, chapter: state.chapter };
  const startRow = Math.max(0, people.indexOf(active.person));
  const startColumn = Math.max(0, numbers.indexOf(active.chapter));
  for (const [rowIndex, person] of people.entries()) {
    const row = body.insertRow();
    const heading = element("th");
    heading.scope = "row";
    if (person === state.focus || person === state.partner) row.classList.add("pinned");
    heading.append(nameButton(person, () => {
      setPair(person);
      $("chart").querySelector(`.volume-table [data-character="${person}"]`)?.focus({ preventScroll: true });
    }));
    row.append(heading);
    const rowControls = [];
    for (const [column, chapter] of numbers.entries()) {
      const count = positions(chapter, person).length;
      const paragraphs = chapters[chapter].paragraphs.length;
      const rate = 100 * count / paragraphs;
      const value = perHundred ? rate : count;
      const level = count ? 1 + thresholds.filter((threshold) => value >= threshold).length : 0;
      const caption = `${characters[person].name} · Ch. ${chapter}: ${count} of ${paragraphs} prose paragraphs (${rate.toFixed(1)} per 100)`;
      const cell = row.insertCell();
      const control = button("", "volume-cell", () => inspectVolumeCell(chapter, person, table));
      control.dataset.person = person;
      control.dataset.chapter = chapter;
      control.setAttribute("aria-pressed", String(state.volumeCell?.person === person && state.volumeCell?.chapter === chapter));
      control.tabIndex = rowIndex === startRow && column === startColumn ? 0 : -1;
      control.dataset.row = rowIndex;
      control.dataset.column = column;
      control.dataset.level = level;
      control.title = caption;
      control.setAttribute("aria-label", caption);
      control.addEventListener("focus", () => {
        table.querySelector('.volume-cell[tabindex="0"]')?.setAttribute("tabindex", "-1");
        control.tabIndex = 0;
        state.volumeCursor = { person, chapter };
      });
      cell.append(control);
      rowControls.push(control);
    }
    controls.push(rowControls);
  }
  table.addEventListener("keydown", (event) => {
    const cell = event.target.closest(".volume-cell");
    const direction = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key];
    if (!cell || !direction) return;
    event.preventDefault();
    controls[Number(cell.dataset.row) + direction[0]]?.[Number(cell.dataset.column) + direction[1]]?.focus();
  });
  frame.append(table);
  panel.append(frame);
  return panel;
}

function renderPairHistory() {
  const details = element("details", "pair-history");
  details.open = state.showPairHistory;
  details.addEventListener("toggle", () => {
    if (details.isConnected) state.showPairHistory = details.open;
  });
  details.append(element("summary", "", "Co-mentions across chapters"));
  const numbers = Object.keys(chapters).map(Number);
  const focus = state.focus;
  const partner = state.partner;
  const counts = numbers.map((chapter) => positions(chapter, focus, partner).length);
  const max = Math.max(1, ...counts);
  const frame = element("div", "pair-history-scroll");
  frame.setAttribute("role", "region");
  frame.setAttribute("aria-label", `${characters[focus].name} and ${characters[partner].name}: 0–${max} co-mentions per chapter`);
  const series = element("div", "pair-series");
  for (const [offset, chapter] of numbers.entries()) {
    const count = counts[offset];
    const marker = button("", "pair-bar", () => openTimelineChapter(chapter, focus, partner));
    marker.title = `Chapter ${chapter}: ${count} paragraphs naming both`;
    marker.setAttribute("aria-label", marker.title);
    if (!wholeVolumeScope() && selectedChapters().includes(chapter)) marker.setAttribute("aria-current", "true");
    const slot = element("span", "pair-bar-slot");
    if (count) {
      const fill = element("span", "pair-bar-fill");
      fill.style.height = `${100 * count / max}%`;
      slot.append(fill);
    }
    marker.append(slot, element("span", "", chapter));
    series.append(marker);
  }
  frame.append(series);
  details.append(frame);
  return details;
}
