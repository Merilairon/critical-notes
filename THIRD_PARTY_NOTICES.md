# Third-party notices

Critical Notes includes, adapts or ships third-party material. This file lists it with the notices its licenses
require. The license of Critical Notes' own code is described in the [README](README.md#licensing).

## 1. Included in this repository

### AI agent definitions (agency-agents)

The 35 agent files below in `.claude/agents/` come unmodified from
[msitarzewski/agency-agents](https://github.com/msitarzewski/agency-agents), commit `4bce55aa8b97`
(installed 2026-10-13). `.claude/agents/project-assistant.md` is the project's own and not part of it.

<details>
<summary>The 35 files</summary>

- `agents-orchestrator.md`
- `design-ui-designer.md`
- `design-ux-architect.md`
- `design-ux-researcher.md`
- `engineering-backend-architect.md`
- `engineering-code-reviewer.md`
- `engineering-data-visualization-engineer.md`
- `engineering-database-reliability-engineer.md`
- `engineering-devops-automator.md`
- `engineering-frontend-developer.md`
- `engineering-git-workflow-master.md`
- `engineering-i18n-engineer.md`
- `engineering-identity-access-engineer.md`
- `engineering-knowledge-graph-engineer.md`
- `engineering-minimal-change-engineer.md`
- `engineering-realtime-collaboration-engineer.md`
- `engineering-software-architect.md`
- `engineering-technical-writer.md`
- `game-designer.md`
- `narrative-designer.md`
- `product-manager.md`
- `product-sprint-prioritizer.md`
- `project-manager-senior.md`
- `security-appsec-engineer.md`
- `security-architect.md`
- `security-penetration-tester.md`
- `specialized-developer-advocate.md`
- `specialized-mcp-builder.md`
- `support-legal-compliance-checker.md`
- `testing-accessibility-auditor.md`
- `testing-api-tester.md`
- `testing-evidence-collector.md`
- `testing-performance-benchmarker.md`
- `testing-reality-checker.md`
- `testing-test-automation-engineer.md`

</details>

```
MIT License

Copyright (c) 2025 AgentLand Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 2. 5etools and game content

**Game content is not included.** Critical Notes contains no rules text, statblocks or art. At run time it
reads the 5etools clones the user provides (`FIVETOOLS_SRC_PATH`, `FIVETOOLS_IMG_PATH`). That content and art
belong to Wizards of the Coast and the credited artists; the portions from the System Reference Documents 5.1
and 5.2 are available under CC-BY-4.0.

**5etools code.** Parts of `packages/fivetools` are adapted from 5etools code: the edition matching table
(`expand/items.ts`), the tag registry (`tags/registry.ts`, from `Renderer.tag.*`) and the source-name maps read
from `js/parser.js` (`node/loader.ts`). The rest follows how 5etools works: the `_copy`/`_mod` inheritance of its
data, the `{@tag}` syntax, and how it decides a source's edition. 5etools is MIT-licensed:

```
MIT License

Copyright (c) 2017 TheGiddyLimit and contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

**5etools-utils** ([TheGiddyLimit/5etools-utils](https://github.com/TheGiddyLimit/5etools-utils), MIT) is a
run-time dependency: it supplies the homebrew schemas and the edition source lists. Its npm package declares
`"license": "MIT"` but contains no license file (reviewed 2026-10-16 for version 0.17.21), so the image carries
no copyright line for it; the 5etools notice above is the closest text. See
[docs/legal/license-options.md](docs/legal/license-options.md).

## 3. Dependencies shipped in builds and the Docker image

The server bundle, the web app and the Docker image contain npm packages under their own licenses. None of
them are stored in this repository; they are installed from `pnpm-lock.yaml`.

| License | Notable packages |
|---|---|
| MIT (most packages) | Angular, TipTap and ProseMirror, ngx-tiptap, Hono, zod, better-sqlite3, @node-rs/argon2, fflate, the mdast and micromark Markdown libraries, 5etools-utils |
| Apache-2.0 | sharp, @img/sharp-linux-x64, drizzle-orm, @modelcontextprotocol/server and core, rxjs, uuidv7, detect-libc |
| LGPL-3.0-or-later | libvips and part of the libraries bundled with it (`@img/sharp-libvips-*`), see below |
| BSD-2-Clause, BSD-3-Clause, ISC, 0BSD, BlueOak-1.0.0, CC0-1.0 | smaller packages, e.g. fractional-indexing (CC0-1.0), tslib (0BSD), minimatch (BlueOak-1.0.0) |

**libvips.** sharp loads libvips as a separate shared library from the `@img/sharp-libvips-<platform>` package,
so it can be replaced with another build. That package bundles about 25 libraries; its README lists the license
of each (LGPL-3.0, MPL-1.1, BSD, MIT and others). Sources: [lovell/sharp-libvips](https://github.com/lovell/sharp-libvips)
and [libvips/libvips](https://github.com/libvips/libvips).

**Where the full license texts are:**
- Web app: `3rdpartylicenses.txt`, written by the Angular build to `apps/web/dist/web/`; in the Docker image at
  `/app/licenses/web-3rdpartylicenses.txt`.
- Server bundle: `apps/server/dist/THIRD_PARTY_LICENSES.txt` (in the image at
  `/app/licenses/server-THIRD_PARTY_LICENSES.txt`) holds the full license text of every package bundled into
  `main.mjs` and `index.mjs`, plus any NOTICE files. `apps/server/scripts/licenses.mjs` generates it from
  esbuild's metafile on every `pnpm --filter @cn/server build`. `main.mjs.LEGAL.txt` (in the image at
  `/app/main.mjs.LEGAL.txt`) still collects the license comments esbuild found in the code. The packages kept
  outside the bundle (better-sqlite3, @node-rs/argon2, sharp with libvips) keep their license files under
  `/app/node_modules/`; 5etools-utils has none (see above).
- This file is in the image at `/app/licenses/THIRD_PARTY_NOTICES.md`.
- A complete list of packages and licenses: `pnpm licenses list --prod --filter @cn/server --filter @cn/web`.

Two bundled packages ship no license file in their npm package: `@hono/zod-validator` (MIT) and `drizzle-orm`
(Apache-2.0). The generated file says so and, for Apache-2.0, adds the standard license text. No bundled package
carries an Apache-2.0 NOTICE file (checked 2026-10-16). `@modelcontextprotocol/server` is mid-way through a
relicense from MIT to Apache-2.0 and says so in its LICENSE file; the generated file reproduces that text.

## 4. Fonts (SIL Open Font License 1.1)

The character-sheet PDF export embeds and subsets three OFL fonts, vendored in this repository at
`apps/server/src/pdf/fonts/` and shipped in builds and the Docker image (the build copies them to
`dist/fonts/`, the image carries them at `/app/fonts/`). Embedding and subsetting inside a document is
permitted use under the SIL Open Font License 1.1; each font's full license text travels with the files
(`OFL-SourceSans3.txt`, `OFL-NotoSansSC.txt` in the same folder) and the license text follows.

### Source Sans 3 (Regular and Semibold)

- Copyright (verbatim from the shipped `OFL-SourceSans3.txt`): "Copyright 2010-2024 Adobe
  (http://www.adobe.com/), with Reserved Font Name 'Source'. All Rights Reserved. Source is a trademark
  of Adobe in the United States and/or other countries."
- License: SIL Open Font License 1.1; release/version **3.052** (the `3.052R` static TTFs of
  [adobe-fonts/source-sans](https://github.com/adobe-fonts/source-sans), files `SourceSans3-Regular.ttf`
  and `SourceSans3-Semibold.ttf`). "Source" is a Reserved Font Name of Adobe; this project’s modified
  (subset) instances are not distributed under the Source Sans name.
- Used as: the body and label faces of every PDF the server renders (C0.6 §3.1).

### Noto Sans SC (Regular)

- Copyright (verbatim from the shipped `OFL-NotoSansSC.txt`): "Copyright 2014-2021 Adobe
  (http://www.adobe.com/), with Reserved Font Name 'Noto'."
- License: SIL Open Font License 1.1; version **2.004** (the static `NotoSansSC-Regular.otf` instance of
  release `Sans2.004` from [notofonts/noto-cjk](https://github.com/notofonts/noto-cjk)). "Noto" is a
  Reserved Font Name; this project’s modified (subset) instances are not distributed
  under the Noto name.
- Used as: the CJK fallback face, embedded only when a render contains text Source Sans 3 does not
  cover (C0.6 §8); never the variable font (the C5.1 hazard: its default instance embeds as Thin).

### The SIL Open Font License 1.1

Both fonts are licensed under the SIL Open Font License, Version 1.1. The license text is reproduced
verbatim below and ships with the font files (`OFL-SourceSans3.txt`, `OFL-NotoSansSC.txt`); the
copyright and reserved-font-name statements of each font precede it in those files and above.

```
This Font Software is licensed under the SIL Open Font License,
Version 1.1.

This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL

-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font
creation efforts of academic and linguistic communities, and to
provide a free and open framework in which fonts may be shared and
improved in partnership with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply to
any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software
components as distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to,
deleting, or substituting -- in part or in whole -- any of the
components of the Original Version, by changing formats or by porting
the Font Software to a new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed,
modify, redistribute, and sell modified and unmodified copies of the
Font Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components, in
Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the
corresponding Copyright Holder. This restriction only applies to the
primary font name as presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created using
the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```
