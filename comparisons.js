const chapterProfiles = new Map();

function chapterProfile(chapter) {
  if (!chapterProfiles.has(chapter)) {
    const counts = index[chapter].mentions;
    const total = [...counts.values()].reduce((sum, locations) => sum + locations.length, 0);
    const shares = new Map([...counts].map(([person, locations]) => [person, locations.length / total]));
    chapterProfiles.set(chapter, { shares, total });
  }
  return chapterProfiles.get(chapter);
}

function chapterOverlap(first, second) {
  if (first === second) return 1;
  const a = chapterProfile(first).shares;
  const b = chapterProfile(second).shares;
  return [...a].reduce((sum, [person, share]) => sum + Math.min(share, b.get(person) || 0), 0);
}

function closestChapters(chapter) {
  return chapterNumbers.filter((number) => number !== chapter)
    .map((number) => ({ number, overlap: chapterOverlap(chapter, number) }))
    .sort((a, b) => b.overlap - a.overlap || a.number - b.number);
}

function echoScope() {
  return [state.echoBase, state.echoCompare ?? closestChapters(state.echoBase)[0].number];
}

function percent(share) {
  return `${(100 * share).toFixed(1)}%`;
}

function renderEchoes() {
  const panel = element("div", "echo-view");
  const [first, second] = echoScope();
  const a = chapterProfile(first);
  const b = chapterProfile(second);
  const controls = element("div", "comparison-controls");
  for (const [key, value, title] of [["echoBase", first, "Chapter"], ["echoCompare", second, "Compare with"]]) {
    const label = element("label", "", title);
    const picker = element("select");
    picker.id = key;
    picker.append(...chapterNumbers.map(chapterOption));
    picker.value = value;
    picker.addEventListener("change", () => {
      state[key] = Number(picker.value);
      if (key === "echoBase") state.echoCompare = null;
      resetEvidence();
      render();
      $(key).focus({ preventScroll: true });
    });
    label.append(picker);
    controls.append(label);
  }
  const matches = element("div", "echo-matches");
  matches.append(element("span", "small muted", "Closest by overlap"));
  for (const { number, overlap } of closestChapters(first).slice(0, 3)) {
    const match = button(`Ch. ${number} · ${percent(overlap)}`, "small-button", () => {
      state.echoCompare = number;
      resetEvidence();
      render();
      $("echoCompare").focus({ preventScroll: true });
    });
    match.setAttribute("aria-pressed", String(number === second));
    matches.append(match);
  }
  panel.append(controls, matches);
  const titles = element("div", "echo-titles");
  for (const chapter of [first, second]) {
    const card = element("div", "echo-title");
    card.append(element("strong", "small", chapterLabel(chapter)), titleLines(chapter),
      element("p", "small muted", `${chapterProfile(chapter).total} character–paragraph matches`));
    titles.append(card);
  }
  panel.append(titles);
  const overlap = element("p", "echo-overlap", `${percent(chapterOverlap(first, second))} overlap`);
  panel.append(overlap, element("p", "small muted", "Solid bars are the share both chapters have in common. Outlined bars show the excess in one chapter."));

  const people = [...new Set([...a.shares.keys(), ...b.shares.keys()])].map((person) => {
    const firstShare = a.shares.get(person) || 0;
    const secondShare = b.shares.get(person) || 0;
    return { person, firstShare, secondShare, shared: Math.min(firstShare, secondShare) };
  }).sort((x, y) => y.shared - x.shared || Math.max(y.firstShare, y.secondShare) - Math.max(x.firstShare, x.secondShare) ||
    characters[x.person].name.localeCompare(characters[y.person].name));
  const frame = element("div", "echo-scroll");
  const table = element("table", "echo-table");
  table.setAttribute("aria-label", "Shares of character–paragraph matches by chapter");
  const header = table.createTHead().insertRow();
  for (const label of ["Character", "0–100% of matches", `Ch. ${first}`, `Ch. ${second}`]) {
    const heading = element("th", "", label);
    heading.scope = "col";
    header.append(heading);
  }
  const body = table.createTBody();
  for (const { person, firstShare, secondShare, shared } of people) {
    const row = body.insertRow();
    const heading = element("th");
    heading.scope = "row";
    const name = nameButton(person, () => {
      setPair(person);
      $("chart").querySelector(`.echo-table [data-character="${person}"]`)?.focus({ preventScroll: true });
    });
    name.setAttribute("aria-pressed", String(person === state.focus));
    heading.append(name);
    row.append(heading);
    const cell = row.insertCell();
    const bar = element("div", "echo-bar");
    bar.setAttribute("aria-label", `${percent(shared)} in common`);
    bar.title = bar.getAttribute("aria-label");
    if (shared) {
      const solid = element("span", "echo-shared");
      solid.style.width = `${100 * shared}%`;
      bar.append(solid);
    }
    if (firstShare !== secondShare) {
      const excess = element("span", `echo-excess ${firstShare > secondShare ? "first" : "second"}`);
      excess.style.width = `${100 * Math.abs(firstShare - secondShare)}%`;
      excess.title = `Excess in Chapter ${firstShare > secondShare ? first : second}`;
      bar.append(excess);
    }
    cell.append(bar);
    row.insertCell().textContent = percent(firstShare);
    row.insertCell().textContent = percent(secondShare);
  }
  frame.append(table);
  panel.append(frame);
  return panel;
}

function combinationGroups() {
  const people = state.setPeople.filter(Boolean);
  const groups = Array.from({ length: 2 ** people.length }, () => []);
  for (const chapter of chartScope()) {
    const masks = new Uint8Array(chapters[chapter].paragraphs.length);
    people.forEach((person, index) => {
      for (const position of positions(chapter, person)) masks[position] |= 1 << index;
    });
    masks.forEach((mask, position) => { if (mask) groups[mask].push([chapter, position]); });
  }
  return { people, groups };
}

function combinationLabel(people, mask) {
  return people.filter((_, index) => mask & (1 << index)).map((person) => characters[person].name).join(" + ");
}

function renderCombinations() {
  const panel = element("div", "set-view");
  const controls = element("div", "comparison-controls");
  const roster = Object.keys(characters).filter((key) => !characters[key].referenceOnly)
    .sort((a, b) => characters[a].name.localeCompare(characters[b].name));
  for (const [index, person] of state.setPeople.entries()) {
    const label = element("label", "", `Character ${index + 1}`);
    const picker = element("select");
    picker.id = `set-person-${index}`;
    if (index >= 2) picker.append(new Option("None", ""));
    const used = state.setPeople.filter((_, other) => other !== index);
    picker.append(...roster.filter((key) => !used.includes(key)).map((key) => new Option(fullName(key), key)));
    picker.value = person;
    picker.addEventListener("change", () => {
      state.setPeople[index] = picker.value;
      state.setMask = 2 ** state.setPeople.filter(Boolean).length - 1;
      resetEvidence();
      render();
      $(picker.id).focus({ preventScroll: true });
    });
    label.append(picker);
    controls.append(label);
  }
  panel.append(controls, element("p", "small muted", "Filled dots mark the selected names found together. Empty dots mark selected names not found in those paragraphs. Other names may also occur."));
  const { people, groups } = combinationGroups();
  const masks = groups.map((hits, mask) => ({ mask, count: hits.length })).slice(1)
    .sort((a, b) => b.count - a.count || a.mask - b.mask);
  const max = Math.max(1, ...masks.map(({ count }) => count));
  const frame = element("div", "set-scroll");
  const table = element("table", "set-table");
  table.setAttribute("aria-label", "Exact combinations of selected names found in the same paragraphs");
  const header = table.createTHead().insertRow();
  for (const person of people) {
    const cell = element("th", "", characters[person].name);
    cell.scope = "col";
    header.append(cell);
  }
  const countHeader = element("th", "", "Paragraphs");
  countHeader.scope = "col";
  header.append(countHeader);
  const body = table.createTBody();
  for (const { mask, count } of masks) {
    const row = body.insertRow();
    row.classList.toggle("active", mask === state.setMask);
    people.forEach((person, index) => {
      const named = Boolean(mask & (1 << index));
      const dot = element("span", named ? "set-dot filled" : "set-dot");
      dot.setAttribute("aria-label", `${characters[person].name}: ${named ? "named" : "not named"}`);
      dot.setAttribute("role", "img");
      row.insertCell().append(dot);
    });
    const bar = button("", "set-bar", () => {
      state.setMask = mask;
      resetEvidence();
      render();
      $("chart").querySelector(`[data-set-mask="${mask}"]`)?.focus({ preventScroll: true });
    });
    bar.dataset.setMask = mask;
    bar.setAttribute("aria-pressed", String(mask === state.setMask));
    bar.setAttribute("aria-label", `${combinationLabel(people, mask)}: ${count} paragraphs in this combination`);
    const fill = element("span", "set-bar-fill");
    fill.style.width = `${100 * count / max}%`;
    const track = element("span", "set-bar-track");
    track.append(fill);
    bar.append(track, element("span", "set-count", count));
    row.insertCell().append(bar);
  }
  frame.append(table);
  panel.append(frame);
  return panel;
}

function renderCombinationEvidence(container) {
  const { people, groups } = combinationGroups();
  const mask = state.setMask;
  const matches = groups[mask] || [];
  container.replaceChildren(element("h3", "evidence-subtitle", `Paragraphs in combination · ${matches.length}`),
    element("p", "small muted", combinationLabel(people, mask)));
  if (!matches.length) container.append(element("p", "small muted", "No paragraphs match this combination in the selected scope."));
  const shown = state.showAllEvidence ? matches : matches.slice(0, 8);
  container.append(...shown.map(([chapter, position]) => evidenceButton(chapter, position)));
  if (matches.length > 8) container.append(button(state.showAllEvidence ? "Show fewer" : "Show all matching paragraphs", "text-button more-evidence", () => {
    state.showAllEvidence = !state.showAllEvidence;
    renderEvidence();
    updateActivePassages();
  }));
}
