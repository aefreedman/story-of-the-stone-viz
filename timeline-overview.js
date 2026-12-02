// Draw one vector track per character rather than a button per paragraph.
const timelineHighlights = new WeakMap();

function overviewTrack(strip, person, highlightShared) {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  svg.classList.add("overview-track");
  svg.setAttribute("viewBox", `0 0 ${strip.length} 20`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  const normal = [];
  const shared = [];
  const hits = [];
  for (const { chapter, start } of strip.segments) {
    const common = new Set(highlightShared ? positions(chapter, state.focus, state.partner) : []);
    for (const position of positions(chapter, person)) {
      const x = start + position + 0.5;
      const together = common.has(position);
      hits.push({ x, chapter, position, together });
      (together ? shared : normal).push(together ? `M${x} 0v20` : `M${x} 4v12`);
    }
  }
  function addPath(className, commands = []) {
    const path = document.createElementNS(namespace, "path");
    path.setAttribute("class", className);
    path.setAttribute("vector-effect", "non-scaling-stroke");
    path.setAttribute("d", commands.join(""));
    svg.append(path);
    return path;
  }
  const guides = state.volumeScope === "all" ? volumeSegments(strip) : strip.segments;
  addPath("overview-guide", guides.slice(1).map(({ start }) => `M${start} 0v20`));
  const named = addPath("overview-mark", normal);
  named.style.setProperty("--mark", groups[characters[person].group][1]);
  if (shared.length) addPath("overview-shared", shared);
  const active = addPath("overview-active");
  timelineHighlights.set(svg, { active, hits });
  return { svg, hits };
}

function timelineHitIndex(hits, target) {
  let low = 0;
  let high = hits.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (hits[middle].x < target) low = middle + 1;
    else high = middle;
  }
  return low;
}

function timelineHitAt(hits, target, pixelsPerParagraph, y) {
  const start = timelineHitIndex(hits, target - 7 / pixelsPerParagraph);
  let closest = null;
  let closestDistance = Infinity;
  let painted = null;
  let priority = 0;
  for (let i = start; i < hits.length; i++) {
    const hit = hits[i];
    const delta = (hit.x - target) * pixelsPerParagraph;
    if (delta > 7) break;
    const distance = Math.abs(delta);
    if (distance < closestDistance) {
      closest = hit;
      closestDistance = distance;
    }
    const selected = isSelectedTimelineHit(hit, state.passage);
    // Match the widths and heights of the SVG strokes. Active and shared
    // marks overpaint an individual name where the marks overlap.
    const layer = selected && distance <= 1.5 && y >= 0 && y <= 20 ? 3
      : hit.together && distance <= 1 && y >= 0 && y <= 20 ? 2
        : !hit.together && distance <= 0.5 && y >= 4 && y <= 16 ? 1 : 0;
    if (layer > 0 && layer >= priority) {
      priority = layer;
      painted = hit;
    }
  }
  return painted || closest;
}

function isSelectedTimelineHit({ chapter, position }, selected) {
  return selected && chapter === selected.chapter && position >= selected.position && position <= selected.end;
}

function renderOverviewMarks(track, strip, person, highlightShared) {
  const { svg, hits } = overviewTrack(strip, person, highlightShared);
  track.append(svg);
  if (!hits.length) return 0;
  track.classList.add("has-overview-marks");
  function hitAt(event) {
    const bounds = svg.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    const pixelsPerParagraph = bounds.width / strip.length;
    const target = (event.clientX - bounds.left) / pixelsPerParagraph;
    const y = (event.clientY - bounds.top) * 20 / bounds.height;
    return timelineHitAt(hits, target, pixelsPerParagraph, y);
  }
  track.addEventListener("pointermove", (event) => {
    const hit = hitAt(event);
    track.title = hit ? `${characters[person].name} · Ch. ${hit.chapter}, prose ¶${hit.position + 1}` : "";
  });
  track.addEventListener("click", (event) => {
    const hit = hitAt(event);
    if (hit) selectPassage(hit.chapter, hit.position);
  });
  return hits.length;
}

function showTimelinePassages(person) {
  state.timelineEvidencePerson = person;
  const saved = state.passage;
  resetEvidence();
  if (saved && passageFitsInvestigation(saved)) state.passage = saved;
  renderEvidence();
  updateActivePassages();
  void renderPassage();
  if (compactReader) openPassageReader();
  else {
    revealEvidence();
    if (person) $("evidence-title").focus({ preventScroll: true });
  }
}

function updateTimelineHighlights(selected) {
  for (const svg of $("chart").querySelectorAll(".overview-track")) {
    const { active, hits } = timelineHighlights.get(svg);
    const commands = selected ? hits.filter((hit) => isSelectedTimelineHit(hit, selected)).map(({ x }) => `M${x} 0v20`) : [];
    active.setAttribute("d", commands.join(""));
  }
}

function volumeSegments(strip) {
  return strip.segments.filter(({ chapter }, index) => index === 0 ||
    chapters[chapter].volume !== chapters[strip.segments[index - 1].chapter].volume);
}
