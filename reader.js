// Read from the verified local EPUB. Copy only text and known book markup into the page.
function bookDocument(path) {
  if (!state.bookDocuments.has(path)) {
    const promise = state.book.read(path).then((xml) => {
      const doc = new DOMParser().parseFromString(xml, "application/xhtml+xml");
      const body = doc.getElementsByTagNameNS("*", "body")[0];
      if (!body || doc.querySelector("parsererror")) throw new Error(`Could not read ${path} as EPUB XHTML.`);
      return body;
    });
    state.bookDocuments.set(path, promise);
  }
  return state.bookDocuments.get(path);
}

function bookChapter(path) {
  const match = /^OPS\/xhtml\/chapter(\d{3})(?:_fn)?\.xhtml$/.exec(path);
  return match ? Number(match[1]) : null;
}

function epubRelative(source, destination) {
  const url = new URL(destination, `https://epub.invalid/${source}`);
  return url.origin === "https://epub.invalid" ? url : null;
}

function imageFromBook(path) {
  if (!state.bookImages.has(path)) {
    const data = state.book.readBytes(path).then((bytes) => URL.createObjectURL(new Blob([bytes], {
      type: /\.png$/i.test(path) ? "image/png" : "image/jpeg",
    })));
    state.bookImages.set(path, data);
  }
  return state.bookImages.get(path);
}

const readerTags = new Set(["p", "div", "span", "a", "em", "strong", "br", "blockquote", "h2", "h5",
  "table", "tbody", "tr", "td", "sup", "sub", "img"]);

function readerNode(node, source) {
  if ([Node.TEXT_NODE, Node.CDATA_SECTION_NODE].includes(node.nodeType)) return document.createTextNode(node.nodeValue);
  if (node.nodeType !== Node.ELEMENT_NODE || !readerTags.has(node.localName)) return null;
  const tag = node.localName;
  const copy = element(tag === "h5" ? "h3" : tag);
  const anchor = node.getAttribute("id");
  if (anchor) copy.id = `read-${anchor}`;
  if (node.getAttribute("class") === "EB11SmallItalicHead") copy.className = "reader-heading";
  if (tag === "img") {
    const url = epubRelative(source, node.getAttribute("src") || "");
    const path = url?.pathname.slice(1) || "";
    if (!/^OPS\/images\/[\w.-]+\.(?:jpe?g|png)$/i.test(path)) return null;
    copy.alt = node.getAttribute("alt") || "EPUB illustration";
    void imageFromBook(path).then((local) => { copy.src = local; }, () => {
      copy.replaceWith(element("span", "small muted", "Illustration unavailable."));
    });
  }
  if (tag === "a" && node.hasAttribute("href")) {
    const url = epubRelative(source, node.getAttribute("href"));
    const chapter = bookChapter(url?.pathname.slice(1) || "");
    if (chapter && url.hash) {
      const reference = url.hash.slice(1);
      copy.href = `#read-${reference}`;
      copy.addEventListener("click", (event) => {
        event.preventDefault();
        jumpToReadingTarget(chapter, reference);
      });
    }
  }
  for (const child of node.childNodes) {
    const content = readerNode(child, source);
    if (content) copy.append(content);
  }
  return copy;
}

function jumpToReadingTarget(chapter, anchor = "") {
  state.readerTarget = { chapter, anchor };
  const picker = $("reader-chapter");
  if (picker) picker.value = chapter;
  const target = (anchor && $(`read-${anchor}`)) || $(`reader-chapter-${chapter}`);
  if (!target) return;
  document.querySelector(".reader-target")?.classList.remove("reader-target");
  const block = anchor ? target.closest("p, h2, h3") || target : target.querySelector("h2") || target;
  if (anchor) block.classList.add("reader-target");
  block.tabIndex = -1;
  block.focus({ preventScroll: true });
  block.scrollIntoView({ block: "start" });
}

function openReader(chapter, anchor = "") {
  if (state.view === "reader") {
    jumpToReadingTarget(chapter, anchor);
    return;
  }
  state.readerReturn = state.view;
  state.readerTarget = { chapter, anchor };
  state.view = "reader";
  renderChart();
  document.querySelector(".view-bar").scrollIntoView({ block: "start" });
}

function renderReader() {
  const panel = element("div", "reader-view");
  const toolbar = element("div", "reader-toolbar");
  const picker = element("select");
  picker.id = "reader-chapter";
  const pickLabel = element("label", "", "Jump to chapter");
  pickLabel.htmlFor = picker.id;
  const chaptersInOrder = Object.keys(chapters).map(Number);
  picker.append(...chaptersInOrder.map(chapterOption));
  picker.value = state.readerTarget?.chapter || chaptersInOrder[0];
  picker.disabled = true;
  picker.addEventListener("change", () => jumpToReadingTarget(Number(picker.value)));
  toolbar.append(pickLabel, picker);
  if (state.readerReturn) {
    const previous = $(`tab-${state.readerReturn}`);
    toolbar.append(button(`Back to ${previous.textContent}`, "text-button small", () => {
      previous.click();
      previous.focus({ preventScroll: true });
      document.querySelector(".view-bar").scrollIntoView({ block: "start" });
    }));
  }
  const content = element("div", "reader-content");
  panel.append(toolbar, content);
  if (!state.book) {
    const status = element("p", "small muted", $("book-status").textContent);
    status.setAttribute("role", "status");
    const file = button("Open EPUB", "text-button small", () => $("epub-file").click());
    content.append(status, file);
    return panel;
  }
  const loading = element("p", "small muted", "Loading all 26 chapters…");
  loading.setAttribute("role", "status");
  content.append(loading);
  void Promise.all(chaptersInOrder.map(async (chapter) => {
    const source = chapters[chapter].path;
    const body = await bookDocument(source);
    const footnoteSource = [1, 5].includes(chapter) ? source.replace(".xhtml", "_fn.xhtml") : null;
    const footnotes = footnoteSource ? await bookDocument(footnoteSource) : null;
    return { chapter, source, body, footnotes, footnoteSource };
  })).then((documents) => {
    if (!content.isConnected) return;
    const fragment = document.createDocumentFragment();
    for (const { chapter, source, body, footnotes, footnoteSource } of documents) {
      const section = element("section", "reader-chapter");
      section.id = `reader-chapter-${chapter}`;
      section.setAttribute("aria-label", chapterLabel(chapter));
      for (const node of body.children) {
        const child = readerNode(node, source);
        if (child) section.append(child);
      }
      if (footnotes) {
        const notes = element("aside", "reader-footnotes");
        notes.setAttribute("aria-label", `Chapter ${chapter} footnotes`);
        for (const node of footnotes.children) {
          const child = readerNode(node, footnoteSource);
          if (child) notes.append(child);
        }
        section.append(notes);
      }
      fragment.append(section);
    }
    content.replaceChildren(fragment);
    picker.disabled = false;
    if (state.readerTarget) jumpToReadingTarget(state.readerTarget.chapter, state.readerTarget.anchor);
  }).catch((error) => {
    if (content.isConnected) content.replaceChildren(element("p", "small muted", error.message));
  });
  return panel;
}

function renderErrata() {
  const panel = element("div", "errata-view");
  panel.append(element("p", "small muted", "This log records atlas corrections and other noticed discrepancies. Full text shows the EPUB wording. Chapter listings join line breaks within each half."));
  const frame = element("div", "errata-scroll");
  const table = element("table", "errata-table");
  table.setAttribute("aria-label", "EPUB corrections and discrepancies");
  const header = table.createTHead().insertRow();
  for (const label of ["Source location", "EPUB reading", "Atlas or suggested reading", "Handling"]) {
    const cell = element("th", "", label);
    cell.scope = "col";
    header.append(cell);
  }
  const body = table.createTBody();
  for (const [section, location, before, after, handling] of data.errata) {
    const row = body.insertRow();
    const [path, anchor] = location.split("#");
    row.id = `erratum-${anchor}`;
    row.tabIndex = -1;
    const source = row.insertCell();
    source.append(element("strong", "", section), element("code", "errata-locator", location));
    const chapter = bookChapter(path);
    if (chapter) source.append(button("Open source passage", "text-button small", () => openReader(chapter, anchor)));
    row.insertCell().textContent = before;
    row.insertCell().textContent = after;
    row.insertCell().textContent = handling;
  }
  frame.append(table);
  panel.append(frame);
  return panel;
}
