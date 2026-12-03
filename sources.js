// Read English source excerpts only from the verified local EPUB.
function bookDocument(volume, path) {
  const key = `${volume}/${path}`;
  if (!state.bookDocuments.has(key)) {
    const book = state.books.get(volume);
    if (!book) return Promise.reject(new Error(`Open the matching EPUB for Volume ${volume}.`));
    const promise = book.read(path).then((xml) => {
      const normalized = xml.replace(/&([A-Za-z][A-Za-z0-9]+);/g,
        (source, entity) => Object.hasOwn(data.entities, entity) ? data.entities[entity] : source);
      const doc = new DOMParser().parseFromString(normalized, "application/xhtml+xml");
      const body = doc.getElementsByTagNameNS("*", "body")[0];
      if (!body || doc.querySelector("parsererror")) throw new Error(`Could not read Volume ${volume}, ${path} as EPUB XHTML.`);
      return body;
    });
    state.bookDocuments.set(key, promise);
  }
  return state.bookDocuments.get(key);
}

function setupSiteNavigation() {
  const sources = $("sources");
  const sectionLinks = sources.querySelectorAll(".sources-contents a");
  let atlasRendered = false;
  connectReviewPassages(sources);

  function sync() {
    let fragment = location.hash.slice(1);
    try { fragment = decodeURIComponent(fragment); } catch { /* Leave invalid escapes as written. */ }
    const reading = sources.contains(document.getElementById(fragment));
    document.title = reading ? "Sources & methods · The Stone Atlas" : "The Stone Atlas";
    $(reading ? "nav-sources" : "nav-atlas").setAttribute("aria-current", "page");
    $(reading ? "nav-atlas" : "nav-sources").removeAttribute("aria-current");
    for (const link of sectionLinks) {
      if (link.hash.slice(1) === fragment) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
    if (reading) {
      clearCharacterTooltip();
      for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
    } else if (!atlasRendered) {
      atlasRendered = true;
      render();
    }
  }

  window.addEventListener("hashchange", sync);
  sync();
}

function chengjiaChapterUrl(chapter) {
  const digits = "零一二三四五六七八九";
  const tens = Math.floor((chapter % 100) / 10);
  const ones = chapter % 10;
  let title = chapter >= 100 ? "一百" : "";
  if (tens) title += (chapter >= 100 || tens > 1 ? digits[tens] : "") + "十";
  else if (chapter >= 100 && ones) title += "零";
  if (ones) title += digits[ones];
  return `https://zh.wikisource.org/wiki/紅樓夢（程甲本）/${title}`;
}

function chineseChapterLink(chapter, label, revision = null) {
  const link = element("a", "", label);
  link.href = chengjiaChapterUrl(chapter) + (revision ? `?oldid=${revision}` : "");
  // Keep the atlas and any open local books available while consulting the source.
  link.target = "_blank";
  link.rel = "noopener";
  return link;
}

function chineseParallel(chapter, start, end, showContext = null) {
  const match = data.chinesePassages[chapter]?.passages.find(([first, last]) => first === start && last === end);
  if (!match) {
    const fallback = element("p", "chinese-fallback");
    fallback.append("No verified Chinese match. ", chineseChapterLink(chapter, "Read the Chinese chapter on Wikisource ↗"));
    return fallback;
  }

  const [, , excerpts, difference] = match;
  const multiple = excerpts.length > 1;
  const title = multiple ? "Chinese passages" : "Chinese passage";
  const details = element("details", "chinese-parallel");
  details.append(element("summary", "", difference ? `${title} · wording differs` : title));
  if (multiple) details.append(element("p", "chinese-excerpt-label", "Separate excerpts from the Chinese text"));
  const sources = new Map();
  for (const [before, quoted, after, number, revision] of excerpts) {
    const quote = element("blockquote", "chinese-quote");
    quote.lang = "zh-Hant";
    if (number !== chapter) quote.setAttribute("aria-label", `Chinese Chapter ${number}`);
    for (const [part, isContext] of [[before, true], [quoted, false], [after, true]]) {
      if (!part || (isContext && showContext === null)) continue;
      const span = element("span", isContext ? "chinese-context" : "chinese-cited", part);
      span.hidden = isContext && !showContext;
      quote.append(span);
    }
    details.append(quote);
    sources.set(number, revision);
  }
  if (difference) details.append(element("p", "chinese-difference", difference));
  for (const [number, revision] of sources) {
    const credit = element("p", "chinese-credit");
    credit.append(`Chengjia edition (1791) · Ch. ${number} · `,
      chineseChapterLink(number, "Read the source chapter on Wikisource ↗", revision));
    details.append(credit);
  }
  return details;
}

function connectReviewPassages(root) {
  for (const details of root.querySelectorAll(".review-passage")) {
    if (!chapters[details.dataset.reviewChapter]) {
      details.hidden = true;
      continue;
    }
    const { reviewChapter, reviewStart, reviewEnd = reviewStart } = details.dataset;
    details.append(chineseParallel(Number(reviewChapter), reviewStart, reviewEnd));
    details.addEventListener("toggle", () => void renderReviewPassage(details));
  }
}

async function renderReviewPassage(details) {
  const excerpt = details.querySelector(".review-excerpt");
  if (!details.open || !details.isConnected || excerpt.dataset.status) return;

  const { reviewChapter, reviewStart, reviewEnd = reviewStart } = details.dataset;
  const { volume, paragraphs } = chapters[reviewChapter];
  if (!state.books.has(volume)) {
    if (!excerpt.childElementCount) {
      excerpt.append(button(`Open Volume ${volume} EPUB`, "text-button small", () => $("epub-file").click()));
    }
    return;
  }

  excerpt.dataset.status = "loading";
  if (excerpt.contains(document.activeElement)) details.querySelector("summary").focus({ preventScroll: true });
  excerpt.replaceChildren(element("p", "small muted", "Loading passage…"));
  try {
    const positions = index[reviewChapter].paragraphPositions;
    const start = positions.get(reviewStart);
    const end = positions.get(reviewEnd);
    if (start === undefined || end === undefined || start > end) throw new Error("We couldn’t find this passage in your EPUB.");
    const text = await chapterPassages(Number(reviewChapter));
    if (!details.isConnected) return;
    const quote = element("blockquote", "review-quote");
    for (const [locator] of paragraphs.slice(start, end + 1)) {
      quote.append(element("p", "passage-text", text.get(locator)));
    }
    excerpt.replaceChildren(quote);
    excerpt.dataset.status = "loaded";
  } catch (error) {
    excerpt.replaceChildren(element("p", "small muted", error.message));
    delete excerpt.dataset.status;
  }
}

function erratumExcerpt(volume, location, key) {
  const details = element("details", "errata-excerpt");
  const content = element("div", "errata-excerpt-text");
  const [path, anchor] = location.split("#");
  details.append(element("summary", "", "EPUB excerpt"), content);
  let requested = false;

  function load() {
    if (requested) return;
    requested = true;
    if (!state.books.has(volume)) {
      content.append(button(`Open Volume ${volume} EPUB`, "text-button small", () => $("epub-file").click()));
      return;
    }
    const status = element("p", "small muted", "Loading excerpt…");
    content.append(status);
    void bookDocument(volume, path).then((body) => {
      const source = anchor.startsWith("e:") ? body.getElementsByTagName("*")[Number(anchor.slice(2)) - 1]
        : body.ownerDocument.getElementById(anchor);
      if (!source || !body.contains(source)) throw new Error("We couldn’t find this passage in your EPUB.");
      status.replaceWith(element("blockquote", "", flattenParagraph(source).trim()));
    }).catch((error) => { status.textContent = error.message; });
  }

  details.addEventListener("toggle", () => {
    if (!details.isConnected) return;
    if (details.open) {
      state.errataOpen.add(key);
      load();
    } else state.errataOpen.delete(key);
  });
  details.open = state.errataOpen.has(key);
  if (details.open) load();
  return details;
}

function renderErrata() {
  const panel = element("div", "errata-view");
  const frame = element("div", "errata-scroll");
  const table = element("table", "errata-table");
  table.setAttribute("aria-label", "EPUB corrections and discrepancies");
  const header = table.createTHead().insertRow();
  for (const label of ["Source location", "EPUB reading", "Atlas or suggested reading", "Note"]) {
    const cell = element("th", "", label);
    cell.scope = "col";
    header.append(cell);
  }
  for (const volume of volumeNumbers) {
    const corrections = data.errata.filter((entry) => entry[5] === volume);
    if (!corrections.length) continue;
    const body = table.createTBody();
    const title = element("th", "errata-volume", `Volume ${volume} · ${volumes[volume].title}`);
    title.scope = "rowgroup";
    title.colSpan = 4;
    body.insertRow().append(title);
    for (const [index, [section, location, before, after, handling]] of corrections.entries()) {
      const row = body.insertRow();
      if (volume === 1) row.id = `erratum-${location.split("#")[1]}`;
      const key = `${volume}/${index}`;
      row.tabIndex = -1;
      const source = row.insertCell();
      source.append(element("strong", "", section), element("code", "errata-locator", location));
      const original = row.insertCell();
      original.append(element("div", "", before), erratumExcerpt(volume, location, key));
      row.insertCell().textContent = after;
      row.insertCell().textContent = handling;
    }
  }
  frame.append(table);
  panel.append(frame);
  return panel;
}
