# PDF engine spike (task C5.1)

| | |
|---|---|
| Task | C5.1 in [PROJECT.md §6c.1](../PROJECT.md); [1.5 plan §4 wave 1](../plans/1.5.md); PRD §3 (self-hosting, small image) |
| Date | 2026-12-16, tree at `970303e` (docs-only commits after 1.4) |
| Owner / QA | Backend Architect / DevOps Automator, Performance Benchmarker |
| Spike code | `/tmp/pdf-spike/` — a throwaway scratch npm package, **not** in the repository and **not** wired into the build (per the plan, the alternative home was `apps/server/scripts/`; nothing there was touched). This document is the only repository file the task created. |
| Status | Measured. Numbers below are measured unless marked *estimated* or *emulated*. |

**Verdict: (a) — a pure JavaScript server library. Confirmed with numbers, not assumptions.** A headless browser multiplies the image by three (+695 MB, +175 Debian packages) for no gain the character sheet needs, is ~7× slower per render, and cannot produce byte-stable files (the creation date is not settable). The browser's own printing produces no server-side file at all. Within (a), the spike recommends **pdf-lib** (with `@pdf-lib/fontkit`); the comparison and the honest case for pdfkit are in section 8.

## 1. Method

**What was built.** The same one-page sample sheet (name with accents and typographic quotes, subline, six ability boxes, combat row, attacks, features, languages line with `ç ü ñ é È Å ø`, the D14 play-tracking band printed blank, attribution footer) and the same three-page variant (page 2 background/story paragraphs, page 3 spellcasting) rendered three ways:

- **(a1)** `scripts/render-pdf-lib.mjs` — pdf-lib 1.17.1 + `@pdf-lib/fontkit` 1.1.1, `embedFont(..., { subset: true })`, creation/modification date fixed via `setCreationDate`/`setModificationDate`.
- **(a2)** `scripts/render-pdfkit.mjs` — pdfkit 0.21.0 (pulls fontkit 3.1.1, linebreak, png-js, fflate, @noble/*), `info: { CreationDate }` fixed (pdfkit derives its file ID from `info`, so this also fixes the ID).
- **(b)** `scripts/render.html` — the same layout as a print view (`@page A4`, `@font-face` Source Sans 3), printed through Chrome's own print pipeline (`chrome-headless-shell --print-to-pdf --no-pdf-header-footer`), which is the code path a user's `window.print()` → "Save as PDF" takes. This is an approximation: the user's print dialog, not the server, chooses paper size, margins, headers and background printing.
- **(c)** `scripts/render-playwright-core.mjs` — playwright-core 1.66.0 driving the OS Chromium (executablePath), `page.pdf()` on the print view.

All three embed the same OFL font, Source Sans 3 (SIL OFL 1.1, static TTFs from the adobe-fonts 3.052R release), so the font path is compared like for like.

**How measured.**

- *Image size.* A fresh baseline was built from the repository Dockerfile at the current tree (`pdfspike-baseline:amd64/arm64`), then each candidate was added the way the real build would add it (`npm install` into `/app`, or `apt-get install chromium` for (c)) in scratch Dockerfiles under `/tmp/pdf-spike/docker/`. Sizes are the unpacked root filesystem, `du -s -B1 /` inside each image — `docker image inspect .Size` was **not** used because this Docker setup reports inconsistent units across the two image stores (an uncompressed 467 MB layer sum for the amd64 image, a compressed 113 MB content size for the same image loaded for arm64); the in-container `du` is unambiguous. `docker save` tar sizes (≈ registry pull size) are given in brackets.
- *Unit bases (read before recomputing anything).* Rootfs sizes in section 3 are **MiB** (`du` bytes ÷ 2^20); the bracketed pull/compressed sizes and all file sizes (PDFs, fonts, bundles) are **decimal MB** (bytes ÷ 10^6). Memory figures in section 4 come from `/usr/bin/time -v` in KiB and are shown rounded, so they too are binary-based. A reader converting a rootfs MiB figure to decimal MB should therefore expect a systematic ~4.6% difference, not a discrepancy.
- *Render time.* Inside the images (Node 24.15.0, bookworm-slim, unprivileged `node` user): warm in-process median of 15 renders after 5 warm-ups, plus 5 cold single-process runs (`/usr/bin/time -v`, one render per process). The host runs used the same package versions in the scratch package.
- *Memory.* `/usr/bin/time -v` maximum resident set size of the cold runs. For (c) this is the **largest single process** of the node+chromium tree, not the sum — Chromium's real footprint is larger; noted as a lower bound.
- *Determinism.* Two renders in two separate processes, date fixed where the API allows it, SHA-256 compared; for Chromium the comparison was repeated with the date masked to see whether anything else moves.
- *Fonts and unusual characters.* Verified by `pdftotext` round-trip (does the text survive?) plus rasterising the text band with `pdftoppm` and measuring ink coverage with ImageMagick (is anything actually drawn?). CJK (`龍裔法師、稻妻の雷`) was run twice: with only Source Sans 3, and with Noto Sans SC (SIL OFL 1.1) embedded as well.
- *Licences.* The M1.1 way: the licence text shipped in each npm tarball was read, not just the `package.json` field.

**What is emulated or estimated.** arm64 runs under buildx + QEMU (qemu-aarch64 binfmt registered via `tonistiigi/binfmt --install arm64`) on an amd64 server — **emulated, not native hardware**. The build stage of the Dockerfile still runs natively on the build platform (the Dockerfile's `--platform=$BUILDPLATFORM` build stage), so only the deps-stage `npm install` and the variant layers executed under emulation. arm64 render times are indicative of nothing but QEMU overhead and are marked as such; arm64 memory was not measured (QEMU inflates it). The (b) print output is approximated by the headless print pipeline on this host; on a real user's machine the dialog settings and OS fonts differ — assessed, not measured.

## 2. Hardware and run conditions

16-core host, 62 GB RAM, load average ~3 during the runs, Docker server linux/amd64, Node v24.15.0 (host and image). Container measurements ran as the image's unprivileged `node` user. Nothing else heavy was running (checked with `uptime` before each batch). Host-side PDF inspection tools (`pdftoppm`, `pdftotext`, `magick`) need `env -u LD_LIBRARY_PATH` on this host — the same injected-libstdc++ issue the plan already records for better-sqlite3.

## 3. Image size

Baseline built fresh from the repository Dockerfile at `970303e`: **334.7 MB** unpacked rootfs (amd64), **353.7 MB** (arm64) [112.8 / 112.9 MB compressed]. For reference, the pre-existing `critical-notes:local` image gives the same 467 MB uncompressed layer sum as the fresh amd64 baseline.

| Variant | amd64 rootfs | delta | arm64 rootfs (emulated build) | delta |
|---|---|---|---|---|
| Baseline (current Dockerfile) | 334.7 MB | — | 353.7 MB | — |
| (a1) + pdf-lib + @pdf-lib/fontkit (`npm install`) | 366.5 MB | **+31.8 MB** | 385.6 MB | **+31.9 MB** |
| (a2) + pdfkit (`npm install`) | 348.5 MB | **+13.8 MB** | not built — the arm64 build pass was spent on the leading candidate, which sufficed to prove the arm64 pipeline; "same pure-JS packages, same size" is an inference from the amd64 build, not a measurement | — |
| (c) + chromium + fontconfig + playwright-core | 1029.4 MB | **+694.7 MB (3.1×)** | 1056.8 MB | **+703.1 MB** |
| (b) browser's own printing | no change (the print view is HTML/CSS in the web bundle that already ships) | 0 | — | — |

Compressed (pull) sizes: baseline 112.8 MB → +pdf-lib 120.1 MB (+7.2 MB), +pdfkit 116.0 MB (+3.2 MB), +chromium 387.9 MB (+275.1 MB).

Two honest qualifications on the (a) numbers:

1. **`npm install` overstates the real cost.** The server is esbuild-bundled; pure-JS libraries would be bundled, not npm-installed into the image. Measured with the repository's own esbuild (`--bundle --minify --platform=node`): pdf-lib + @pdf-lib/fontkit add **1.50 MB** to the bundle, pdfkit adds **474 KB**. The npm-installed pdf-lib package is 23 MB unpacked because it ships CJS+ESM builds and source maps; a real integration ships only the minified bundle. The realistic image delta for (a) is therefore **~1–2 MB**, not 14–32 MB.
2. **(c) is worse than the headline.** The chromium variant adds **175 Debian packages** (88 → 263; chromium 290 MB installed, libllvm15 115 MB, chromium-common 66 MB, libicu72 36 MB, plus GTK/Mesa font-rendering stacks) — a much larger security-update and CVE surface than the 2-package surface of (a). The 1.48 GB "image size" some tooling reports for it is the uncompressed layer sum including build metadata.

## 4. Three-page sheet: render time and memory (inside the amd64 image)

| Metric | (a1) pdf-lib | (a2) pdfkit | (c) playwright-core + chromium |
|---|---|---|---|
| Warm render, median of 15 (range) | **93.4 ms** (86–104) | 131.5 ms (124–151) | **627 ms** (619–633) |
| Cold process: render inside the process, median of 5 | 136.8 ms | 188.7 ms | 652.9 ms (launch included in the 1.02–1.06 s wall time) |
| Cold process: wall time | 0.25–0.31 s | ~0.26 s | 1.02–1.06 s |
| Peak RSS (single process) | ~107 MB | ~93 MB | ~220 MB (largest process only; the chromium tree is larger — lower bound) |
| PDF size (3 pages) | 25,946 B | 27,049 B | 39,080 B |

- (c) is **6.7× slower warm** than pdf-lib and needs a browser process per render (or a kept-open browser, which the warm number assumes).
- The playwright `page.pdf()` output is 1.5× the size of (a) at the same content (Chromium's structure overhead).
- CJK stress on (a1): loading the full 17.8 MB Noto Sans SC variable font and subsetting it costs +~50 ms (warm ~140–152 ms) and +~33 MB RSS; the subset adds only 4.3 KB to the PDF. Manageable, but per-render font loading of that size wants caching in the real pipeline.
- arm64, **emulated (QEMU)**: the same pdf-lib three-page render takes a median ~1.05 s (7 runs, 0.88–1.64 s) — a QEMU artefact, roughly 11× the native amd64 number, reported only to show the pipeline runs on arm64, not as a performance figure. arm64 memory: not measured (meaningless under emulation).

## 5. Fonts and unusual characters (measured with Source Sans 3 embedded, subset by every engine)

| Test | (a1) pdf-lib | (a2) pdfkit | (b) browser print / (c) chromium |
|---|---|---|---|
| Accented letters `ç ü ñ é È Å ø`, em dash `—`, ellipsis `…`, typographic quotes `“ ” ‘ ’` | pass (round-trips via `pdftotext`, ink verified) | pass | pass |
| Font embedding | CID TrueType, Identity-H, subset (26 KB PDF proves the subset; pdf-lib does not add the `ABCDEF+` prefix, so `pdffonts` reports "sub no") | CID TrueType, subset, `CZZZZZ+` prefix | CID TrueType, subset, `AAAAAA+` prefix |
| CJK with an embedded OFL CJK font (Noto Sans SC) | renders + extracts correctly; 11 KB test PDF | renders + extracts correctly | renders + extracts correctly, but via *machine* fonts (see next row) |
| CJK **without** a CJK font | **silent failure**: notdef boxes drawn, characters absent from the text layer, no error or warning | same silent failure (same fontkit core) | depends entirely on the machine's fonts: desktop with CJK fonts → silently substitutes (embedded a subset of the host's WenQuanYi); the server image has **zero** CJK fonts (`fc-list :lang=zh` = 0) → tofu, and the text layer already lost one of ten characters in the test line |

Two consequences for C0.6 and C0.2, proved rather than suspected:

- **(a) is the only path where the app controls the fonts.** Both JS engines embed exactly what the app ships; Chromium substitutes whatever the machine has. A self-contained PDF for the printing table requires (a)'s embedding.
- **Missing-glyph handling is a real hazard in (a) too**: both pdf-lib and pdfkit *silently* render notdef boxes and drop the characters from the text layer. C0.6's font-coverage fallback must be an explicit scan (coverage check per glyph run, then a "not checked" marker or a fallback font), never an absence of errors. Also: the variable-font Noto Sans SC default instance embeds as **Thin** — production needs a static weight instance, not the variable TTF.

## 6. Determinism (same input twice, date fixed)

| Engine | Result |
|---|---|
| (a1) pdf-lib | **byte-identical** (SHA-256 equal across processes) with `setCreationDate`/`setModificationDate` fixed. The date is fully controllable. |
| (a2) pdfkit | **byte-identical** with `info.CreationDate` fixed (the file ID is derived from `info`, so it is stable too). |
| (c) playwright `page.pdf()` | content identical **apart from** `/CreationDate` (verified by masking the date: zero other differing bytes), but the API **cannot set the date** — it is always the current time, so the file is never byte-stable. |
| (b) `window.print` | not a server artifact at all; whatever the user's dialog produces. The two same-second headless print runs happened to be identical, but nothing the server does can rely on it. |

Deterministic files matter for the gate: golden-file tests, revision de-duplication and cheap caching all fall out of (a)'s byte-stability. Evidence: `node --test scripts/test-determinism.mjs` (a plain browser-free test asserting byte-identity and page count of two renders) passes.

## 7. Testability without a browser, and native dependencies

- **(a)**: pure JavaScript, no `.node` binaries (checked with `find` over the three package trees), no install scripts — works with the Dockerfile's `--ignore-scripts` flow and needs no browser in CI. A unit test is a function call plus byte assertions (demonstrated, 731 ms including two full renders).
- **(b)**: the printed artifact is client-side; automated tests can only cover the print view's HTML, not the file a user saves.
- **(c)**: every test and every render needs a browser binary plus its system libraries (the +175 packages above); CI images get heavier and flakier (browser launch, fonts, sandbox flags — the spike needed `--no-sandbox` for the non-root container user).

## 8. Licences (M1.1 method: the shipped licence texts were read)

| Package | SPDX | Text shipped in tarball | Apache-2.0 compatibility |
|---|---|---|---|
| pdf-lib 1.17.1 | MIT | `LICENSE.md`, © 2019 Andrew Dillon | yes |
| @pdf-lib/fontkit 1.1.1 | MIT | **no licence file in the npm tarball** (field + README only; upstream fork of fontkit is MIT) — same gap class as 5etools-utils/@hono already recorded in M1.1; would need a THIRD_PARTY_NOTICES.md line | yes |
| its dep pako 1.0.11 | MIT AND Zlib | — | yes (both permissive) |
| pdfkit 0.21.0 | MIT | `LICENSE`, © 2014 Devon Govett | yes |
| pdfkit deps (fontkit 3.1.1, linebreak, png-js, fflate, @noble/ciphers, @noble/hashes) | all MIT | — | yes |
| playwright-core 1.66.0 | Apache-2.0 | `LICENSE` + `NOTICE` (Microsoft; derived from Puppeteer, Apache-2.0) | yes (same licence as this project) |
| Chromium (Debian `chromium`) | BSD-3-Clause + a large Debian-maintained third-party bundle (`/usr/share/doc/chromium/copyright`) | in the image | yes, but a big notice surface to carry |
| Source Sans 3, Noto Sans SC (the fonts to embed) | SIL-OFL-1.1 | OFL texts downloaded with the fonts | embedding and subsetting permitted; the reserved-font-name rules apply to modified (subset) versions — C0.2's footer/attribution note covers it |

**No licence problem appears** — nothing here is GPL/AGPL, nothing needs a NOTICE beyond what the project already produces, and the generated `THIRD_PARTY_LICENSES.txt` flow would pick the (a) libraries up automatically. The one genuine gap is @pdf-lib/fontkit's missing tarball licence file.

## 9. Comparison

| Criterion | (a1) pdf-lib + fontkit | (a2) pdfkit | (b) `window.print` | (c) headless browser |
|---|---|---|---|---|
| Image added (realistic) | **+1.5 MB bundled** (npm-install measurement: +31.8 MB) | +0.5 MB bundled (+13.8 MB npm) | 0 | **+695 MB** (3.1×), +175 packages |
| Three-page render (warm) | **93 ms** | 132 ms | n/a (client) | 627 ms |
| Memory (cold process) | ~107 MB | ~93 MB | n/a | ≥220 MB |
| Server-controlled file | yes | yes | **no file at all** | yes |
| Determinism | byte-identical, date fixed | byte-identical, date fixed | not controllable | date not settable |
| Fonts | app-embedded, subset; silent notdef hazard | app-embedded, subset; same hazard | user's machine fonts | machine fonts (server image has none for CJK) |
| Native deps | none | none | none (server) | browser + system libs |
| Testable without a browser | yes | yes | no | no |
| Licences | MIT (one tarball gap) | MIT | — | Apache-2.0 + Chromium bundle |

## 10. Recommendation

**(a), and within (a): pdf-lib with @pdf-lib/fontkit.** The plan expected (a) "because a headless browser doubles the image and (b) is not a file the server can control"; both halves are now measured, and stronger than expected — the browser does not double the image, it **triples** it (334.7 → 1029.4 MB), and (b) produces no file the server can name, store, attach, archive or test.

pdf-lib over pdfkit, for this project's layout:

1. **The C0.6 layout is a point-grid form.** pdf-lib positions every box and every string explicitly; pdfkit is a flowing-text model: text that lands outside the printable area is moved to the next page automatically rather than reported. That is a design risk for a fixed form, not a measured defect — every pdfkit sheet artifact in the spike has the expected page count; the behaviour was observed only in the side test `scripts/cjk-test.mjs`, where a single line placed at y=800 pt, below pdfkit's default 72 pt bottom margin, was silently moved to a second page. Overflow rules with a type floor and continuation pages are easier to implement — and to test — on an engine that makes every placement explicit.
2. **Faster** (93 vs 132 ms warm; 137 vs 189 ms cold) at the same output size, with first-party TypeScript types and a clean esbuild bundle (the pdfkit bundle failed at runtime in the spike with `TypeError: Invalid URL`, from the way pdfkit resolves its built-in font-metric URLs; the pdf-lib bundle ran standalone).
3. **Determinism is equal** (both byte-identical with the date fixed) and both are pure JS with zero native dependencies.

The honest case for pdfkit: it is actively maintained (0.21.0, Nov 2026; pdf-lib's last release was 1.17.1 in 2022 and @pdf-lib/fontkit last shipped in 2022), and it brings built-in line layout. The spike accepts pdf-lib's dormancy because the PDF-writing surface it needs is frozen (PDF 1.7 has not moved), the package is MIT with a readable 1.2 MB core, and the risk is visible rather than behavioural: if a pdf-lib bug ever blocks us, pdfkit is a drop-in alternative behind the same `PdfRenderer` seam that C0.4 should define. That seam — not the library — is what C5.2/C5.3 should build against.

Follow-ups this spike proved necessary (feed C0.4/C0.6/C5.4):

- Embed **static-weight** OFL fonts (the variable-font Noto default instance is Thin).
- Define the **font-coverage fallback** explicitly — missing glyphs fail silently in every engine; scan coverage per character run and emit the "not checked" marker or switch font.
- Pin and cache the CJK fallback font if non-Latin character support is wanted; a per-render 17.8 MB font load costs ~50 ms and ~33 MB RSS without caching.
- Fix the creation date in the pipeline (both pdf-lib and pdfkit allow it) so PDFs are byte-stable and testable as golden files.
- Keep the PDF route out of the MCP allowlist (spec C0.4 point 8) — rendering on request is cheap in (a), but it is still a rate-limited, resource-using endpoint.

## 11. Not measured / caveats

- **arm64 performance**: no native arm64 hardware; the arm64 numbers are image sizes plus one emulated render. The arm64 baseline and variants built cleanly under emulation.
- **(c) memory**: reported as the largest single process; the Chromium process tree's true total is higher (sum not measured — would need cgroup accounting inside a run).
- **(b) on real user machines**: dialog settings, OS/driver rendering and the user's font set were assessed, not measured; the headless-shell print is the closest reproducible approximation.
- **Concurrency**: single-render measurements only; N parallel renders (the rate-limit and queueing behaviour C0.4 must design) were not load-tested.
- **Angular print view**: the real app's print stylesheet was not built; the spike's HTML is a stand-in for layout-equivalence, not the shipped view.
- **PDF/A, tagged PDF, accessibility tree**: not part of the three candidate engines' default output, not measured; note for C0.6's accessibility section that none of the three engines produces a tagged PDF without extra work.
- **Playwright's own browser download** (instead of Debian chromium) was not built as a second variant; the mcr.microsoft.com/playwright reference image (3.63 GB) bounds it from above, and the Debian package is the smaller, standard bookworm path.
- `docker image inspect .Size` proved unreliable across image stores on this host (section 1); all sizes here are the in-container `du` and the `docker save` tar.
