# The Stone Atlas

Open **`index.html`** in a current browser. It is a self-contained offline page, built from the David Hawkes EPUB in Calibre (Penguin, ISBN 9780141935164). To read passages or Hawkes’s verse translations in the atlas, click **Open EPUB** and select the same Calibre file. It is verified and read in browser memory, not uploaded or copied. **Page width** sets the maximum width; **Full width** removes the cap and **Reset** restores the default.

## First things to try

- **Chapters 2 and 3 side by side.** Lin Dai-yu 林黛玉 is named in **2** indexed paragraphs in Chapter 2 and **62** in Chapter 3. Open the Chapter 2 note about her pronunciation, then the Chapter 3 note about her arrival to see the difference between being discussed and being present.
- **Whole volume.** Under **Timeline** or **Pair matrix**, set **Scope** to **Whole volume** for all 26 chapters. The continuous timeline allots equal width to each indexed paragraph and marks chapter boundaries. The pair matrix sums exact paragraph counts over the volume. You can narrow the linked passages to a chapter without narrowing the visualization.
- **By chapter.** See all 26 chapters in equal-width columns and characters in first-mention chapter order. Compare raw named-paragraph counts or rates per 100 paragraphs on one shared scale. Hover or use the arrow keys on a focused cell for exact counts; select it to open the matching chapter timeline. A blank cell means no tracked alias matched, not that the person was absent.
- **Chapter echoes.** Choose a chapter to compare the distribution of names with another chapter. For each character, the denominator is all character–paragraph matches in that chapter, with a character counted at most once per paragraph. The overlap score sums the smaller of each character’s two shares; it describes name distributions, not similarity of plot.
- **Pair matrix.** Select two characters, then open **Co-mentions across chapters** for compact bars on a shared zero baseline. Select a bar to open that chapter’s timeline with the pair preserved. **Column names** switches among English, Chinese, or both. The timeline uses bright diamond ticks for shared paragraphs. None of these counts measures how many times a pair meets.
- **Name combinations.** Choose two to four characters to count exact combinations of those names, not just pairs. Click a bar to inspect matching passages. A hollow dot means only that the selected name did not match in those paragraphs; other, unselected names are not counted by this view.
- **Reading notes.** Search 2,259 catalogue entries across all 26 chapters. Pick a chapter or use **Whole volume**, then filter by name, text, or entry type. The catalogue distinguishes directed speech and action from spoken-about references. Untracked or ambiguous participants are not assigned, and one entry may cover repeated turns in an exchange.
- **Cast.** Browse the atlas roster without changing the chapter selection. Search for `熙鳳`, `襲人`, or `Aroma`. Hover over a name or focus it with the keyboard for a short description. Main characters, the four Chuns, and personal attendants are browsing categories, not replacements for household groupings. Personal tags are saved separately.
- **Family tree.** Read left to right, with one column per generation. Like the other panels, the tree expands vertically and scrolls with the page. The sidebar stays in view on wide layouts when it fits. Pan horizontally only where needed, or use **Find [name]**. Fifteen reference-only entries fill out some branches without changing the mention counts.
- **Chapter titles and errata.** Browse both halves of Hawkes’s 26 headings. Corrected titles link to **Errata**, which records the EPUB reading, the atlas reading or suggested correction, and how each was handled. Use **EPUB excerpt** to view the original wording after opening your copy. Titles can contain spoilers.
- **Poems.** Read seven selected poems and couplets in traditional Chinese. Set **List language** to English, Chinese, or both; it doesn’t change the verse on display. English labels use Hawkes’s headings where available, an opening line, or a descriptive label. Each entry links to its source; opening the EPUB shows the corresponding Hawkes translation alongside it.

## Data and rebuild

`python build.py` rebuilds the site with Python 3.11+ and no dependencies. It defaults to the original Calibre folder; pass an EPUB path to override it. The build checks the chapter headings, note locations, and quoted errata against the EPUB. The extracted index covers 26 chapters and 68 tracked characters. The cast directory also includes 15 genealogy reference entries that are not matched against the novel.

Git tracks the sources and generated offline page, so the charts can be opened without rebuilding. The EPUB is ignored and is not in the repository.

| File | What it contains |
| --- | --- |
| `roster.json`, `chinese-names.json` | Editable Hawkes aliases, roles, browsing groups, and traditional Chinese names and titles |
| `reading-notes.json` | Editable passage annotations, with a direction, type, anchor, and summary |
| `family.json` | Family units, tree branches, and genealogy-only people |
| `poems.json` | Chinese verse, source links, and Hawkes EPUB locators |
| `errata.json`, `data/errata.csv` | Recorded discrepancies and the complete display log, including the title corrections generated by `build.py` |
| `data/characters.csv` | Cast, alternate names, categories, and a reference-only flag |
| `data/chapters.csv` | Both halves of each chapter heading and its source document |
| `data/family.csv` | Parent–child and partner ties used by the tree |
| `data/mentions.csv` | One row per matched name occurrence, with a chapter, EPUB anchor, and offsets into normalized text |
| `data/pairs.csv` | Nonzero undirected counts, one row per pair per chapter |
| `data/reading-notes.csv` | Hand-checked speech, action, and spoken-about examples |
| `data/index.json` | The underlying index used by the explorer; no chapter prose is embedded |

Only top-level prose paragraphs in the 26 chapter files are indexed. Chapter couplets, footnotes, and blockquoted material are excluded. A timeline tick counts a named paragraph once per character; a repeated name can still yield multiple rows in `mentions.csv`. Pair counts are symmetric and count a paragraph only once per pair. Same-paragraph names are a proximity signal: pronouns, offstage references, context-dependent titles, and unresolved identities make this an incomplete record of both mentions and interactions. Neither the other family's counterpart boy (Zhen Bao-yu 甄寶玉) nor the Magic Jade is treated as a Jia Bao-yu alias. The traditional Chinese labels are for reference, not another matching corpus or a claim that every variant appears in every Chinese edition.

## Sources and design

- **Chapter titles:** the two-part italic headings at the opening of each chapter (`OPS/xhtml/chapter001.xhtml` through `chapter026.xhtml`). The build normalizes line breaks and corrects four obvious transcription errors: `Jia Bao-ju` (Ch. 6), `Jia Rut` (Ch. 11), `Jia Yuan-chm` (Ch. 16), and `A. brief` (Ch. 18). No titles enter the mention counts.
- **Editorial wording:** *The Stone Atlas* is the site’s name; *The Golden Days* is the book’s volume title. The earlier short chapter labels and tab subtitles were atlas copy and have been removed. Cast descriptions and reading-note summaries are paraphrases, not Hawkes quotations. Categories, matching aliases, and the partial genealogy are editorial selections.
- **Chinese verse:** the [1791 程甲本 at Chinese Wikisource](https://zh.wikisource.org/zh-hant/紅樓夢（程甲本）). The viewer preserves the transcription’s characters, including variants, and formats line breaks for reading. The English and Chinese versions are matched by passage, not word for word.
- **Hawkes cast and relationships:** the supplied EPUB’s *Characters in Vol I* (`OPS/xhtml/appendix002.xhtml`) and *Genealogical Tables* (`OPS/xhtml/appendix003.xhtml`), checked against the chapter text where practical. This EPUB has a few digital spelling errors in the appendix (e.g. “Jia Tu-cun” and “Ting-chun”); the roster follows “Jia Yu-cun” and “Ying-chun” in the narrative. [Penguin edition record](https://www.penguin.co.uk/books/35456/the-story-of-the-stone-by-xueqin-cao/9780141935164).
- **Chinese names:** [《紅樓夢》 at Chinese Wikisource](https://zh.wikisource.org/zh-hant/紅樓夢) and [Chinese cast reference](https://zh.wikipedia.org/zh-hant/红楼梦角色列表); for renamed or translated names, see [四兒 in Chapter 21](https://www.shidianguji.com/zh/book/GY025/chapter/1k9ojzn27ekv9) and [China Heritage on Euergesia and Xi-feng](https://chinaheritage.net/journal/wang-xi-fengs-guide-to-success-in-modern-china/). Titles such as 賈母 and 周瑞家的 are retained where the book identifies someone that way.
- **Interaction methods:** [Labatut and Bost’s survey of character networks](https://arxiv.org/abs/1907.02704) and [Moretti’s close readings of Chapters 7 and 24](https://litlab.stanford.edu/LiteraryLabPamphlet2.pdf) informed the distinction between co-mention and observed events.
