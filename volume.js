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

function setupVolumeNav() {
  const nav = $("volume-nav");
  nav.hidden = volumeNumbers.length < 2;
  for (const volume of [...volumeNumbers, "all"]) {
    const all = volume === "all";
    const control = button(all ? "All volumes" : String(volume), "", () => {
      if (state.gridVolume === volume) return;
      state.gridVolume = volume;
      state.gridPage = 0;
      state.volumeCell = null;
      state.volumeCursor = null;
      refreshInvestigation();
    });
    control.dataset.volume = volume;
    if (!all) {
      control.title = volumes[volume].title;
      control.setAttribute("aria-label", `Volume ${volume}: ${volumes[volume].title}`);
    }
    nav.append(control);
  }
}

function inspectVolumeCell(chapter, person) {
  state.volumeCell = { person, chapter };
  if (state.passage && !passageFitsInvestigation(state.passage)) resetEvidence();
  renderEvidence();
  updateActivePassages();
  void renderPassage();
  if (compactReader) openPassageReader();
  else revealEvidence();
}

function volumeGridNavigation(frame, rowCount, pageSize, moveTabStop) {
  const navigation = element("div", "grid-navigation");
  const jump = element("select");
  jump.setAttribute("aria-label", "Scroll to a volume");
  jump.append(new Option("Jump to volume…", ""));
  for (const volume of volumeNumbers) {
    jump.append(new Option(`Volume ${volume} · ${volumes[volume].title}`, volume));
  }
  jump.addEventListener("change", () => {
    if (!jump.value) return;
    const start = volumes[jump.value].firstChapter;
    const heading = frame.querySelector(`[data-grid-chapter="${start}"]`);
    const name = frame.querySelector("thead th");
    frame.scrollLeft += heading.getBoundingClientRect().left - name.getBoundingClientRect().right;
    moveTabStop(start);
    jump.value = "";
  });
  navigation.append(jump);
  if (rowCount <= pageSize) return navigation;
  const previous = button("Previous", "small-button", () => changePage(-1, "prev"));
  const next = button("Next", "small-button", () => changePage(1, "next"));
  previous.dataset.pageAction = "prev";
  next.dataset.pageAction = "next";
  previous.disabled = state.gridPage === 0;
  next.disabled = (state.gridPage + 1) * pageSize >= rowCount;
  const first = state.gridPage * pageSize + 1;
  const status = element("span", "small muted", `${first}–${Math.min(first + pageSize - 1, rowCount)} of ${rowCount} characters`);
  status.setAttribute("role", "status");
  navigation.append(previous, status, next);
  function changePage(offset, direction) {
    state.gridPage += offset;
    renderChart();
    const toolbar = $("chart").querySelector(".grid-navigation");
    const requested = toolbar.querySelector(`[data-page-action="${direction}"]`);
    (requested.disabled ? toolbar.querySelector("button:enabled") : requested)?.focus({ preventScroll: true });
  }
  return navigation;
}

function renderVolume() {
  const panel = element("div", "volume-view");
  state.gridVolume ??= state.volumeScope ?? chapters[state.chapter].volume;
  const volume = state.gridVolume;
  const all = volume === "all";
  const numbers = chaptersInVolume(volume);
  for (const control of $("volume-nav").querySelectorAll("button")) {
    control.setAttribute("aria-pressed", String(control.dataset.volume === String(volume)));
  }
  const firstChapter = new Map();
  for (const chapter of numbers) {
    for (const person of index[chapter].mentions.keys()) {
      if (!firstChapter.has(person)) firstChapter.set(person, chapter);
    }
  }
  const matching = [...firstChapter.keys()].filter(matchesFilters).sort((a, b) =>
    firstChapter.get(a) - firstChapter.get(b) || characters[a].name.localeCompare(characters[b].name));
  if (!matching.length) {
    panel.append(element("p", "empty", `No characters match your filters${all ? "" : " in this volume"}.`));
    return panel;
  }
  const pageSize = 20;
  const pageStart = state.gridPage * pageSize;
  const people = all ? matching.slice(pageStart, pageStart + pageSize) : matching;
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
  frame.dataset.scope = JSON.stringify([volume, ...castFilterIds.map((id) => $(id).value)]);
  frame.dataset.page = state.gridPage;
  const table = element("table", "volume-table");
  table.style.setProperty("--volume-chapters", numbers.length);
  table.setAttribute("aria-label", `${all ? "All volumes" : `Volume ${volume}`}: ${perHundred ? "named paragraphs per 100" : "named paragraphs"} by character and chapter`);
  const characterColumn = element("colgroup");
  characterColumn.append(element("col", "volume-character-column"));
  table.append(characterColumn);
  const header = table.createTHead().insertRow();
  header.append(element("th", "", "Character"));
  for (const chapter of numbers) {
    const heading = element("th", "", chapter);
    heading.scope = "col";
    heading.dataset.gridChapter = chapter;
    if (all && chapter === volumes[chapters[chapter].volume].firstChapter) heading.classList.add("volume-boundary");
    heading.setAttribute("aria-label", chapterLabel(chapter));
    heading.title = chapters[chapter].title.join(" / ");
    header.append(heading);
  }
  const body = table.createTBody();
  const controls = [];
  const active = state.volumeCursor || state.volumeCell || { person: state.focus, chapter: state.chapter };
  const startRow = Math.max(0, people.indexOf(active.person));
  const startColumn = Math.max(0, numbers.indexOf(active.chapter));
  let selectedCell = null;
  let tabbableCell = null;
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
      const control = element("button", "volume-cell");
      control.type = "button";
      const pressed = state.volumeCell?.person === person && state.volumeCell?.chapter === chapter;
      if (pressed) selectedCell = control;
      if (rowIndex === startRow && column === startColumn) tabbableCell = control;
      control.setAttribute("aria-pressed", String(pressed));
      control.tabIndex = control === tabbableCell ? 0 : -1;
      control.dataset.row = rowIndex;
      control.dataset.column = column;
      control.dataset.level = level;
      control.title = caption;
      control.setAttribute("aria-label", caption);
      cell.append(control);
      rowControls.push(control);
    }
    controls.push(rowControls);
  }
  table.addEventListener("click", (event) => {
    const cell = event.target.closest(".volume-cell");
    if (!cell) return;
    selectedCell?.setAttribute("aria-pressed", "false");
    selectedCell = cell;
    cell.setAttribute("aria-pressed", "true");
    inspectVolumeCell(numbers[cell.dataset.column], people[cell.dataset.row]);
  });
  table.addEventListener("focusin", (event) => {
    const cell = event.target.closest(".volume-cell");
    if (cell) setTabStop(cell);
  });
  function setTabStop(cell) {
    tabbableCell.tabIndex = -1;
    tabbableCell = cell;
    cell.tabIndex = 0;
    state.volumeCursor = { person: people[cell.dataset.row], chapter: numbers[cell.dataset.column] };
  }
  table.addEventListener("keydown", (event) => {
    const cell = event.target.closest(".volume-cell");
    const direction = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key];
    if (!cell || !direction) return;
    event.preventDefault();
    controls[Number(cell.dataset.row) + direction[0]]?.[Number(cell.dataset.column) + direction[1]]?.focus();
  });
  frame.append(table);
  if (all) panel.prepend(volumeGridNavigation(frame, matching.length, pageSize, (chapter) => {
    const column = numbers.indexOf(chapter);
    setTabStop(controls[tabbableCell.dataset.row][column]);
  }));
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
