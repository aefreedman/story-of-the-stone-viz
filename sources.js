// Read source excerpts only from the verified local EPUB.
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

function erratumExcerpt(location) {
  const details = element("details", "errata-excerpt");
  const content = element("div", "errata-excerpt-text");
  const [path, anchor] = location.split("#");
  details.append(element("summary", "", "EPUB excerpt"), content);
  let requested = false;

  function load() {
    if (requested) return;
    requested = true;
    if (!state.book) {
      content.append(element("p", "small muted", $("book-status").textContent),
        button("Open EPUB", "text-button small", () => $("epub-file").click()));
      return;
    }
    const status = element("p", "small muted", "Loading excerpt…");
    content.append(status);
    void bookDocument(path).then((body) => {
      const source = body.ownerDocument.getElementById(anchor);
      if (!source || !body.contains(source)) throw new Error("The excerpt was not found in this EPUB.");
      status.replaceWith(element("blockquote", "", flattenParagraph(source).trim()));
    }).catch((error) => { status.textContent = error.message; });
  }

  details.addEventListener("toggle", () => {
    if (!details.isConnected) return;
    if (details.open) {
      state.errataOpen.add(location);
      load();
    } else state.errataOpen.delete(location);
  });
  details.open = state.errataOpen.has(location);
  if (details.open) load();
  return details;
}

function renderErrata() {
  const panel = element("div", "errata-view");
  panel.append(element("p", "small muted", "This log records atlas corrections and other noticed discrepancies. EPUB excerpts preserve the book’s wording. Chapter listings join line breaks within each half."));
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
    const anchor = location.split("#")[1];
    row.id = `erratum-${anchor}`;
    row.tabIndex = -1;
    const source = row.insertCell();
    source.append(element("strong", "", section), element("code", "errata-locator", location));
    const original = row.insertCell();
    original.append(element("div", "", before), erratumExcerpt(location));
    row.insertCell().textContent = after;
    row.insertCell().textContent = handling;
  }
  frame.append(table);
  panel.append(frame);
  return panel;
}
