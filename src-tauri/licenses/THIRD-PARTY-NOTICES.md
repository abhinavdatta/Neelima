# Third-party notices

Neelima is distributed under the MIT + No Capture License (MITNC-1.1) (see
`LICENSE` in the repository root; a copy ships as `LICENSE-Neelima.txt`). This
file records the third-party components that are **distributed with the
application** and whose licences require an accompanying notice, plus the full
licence texts that must travel with them.

It is packaged with the installer. Files referenced below are installed next to
this notice in the application's `licenses` directory.

Scope of this notice: fonts, MPL-2.0-licensed Rust crates, Unicode-3.0-licensed
Rust crates and the Material Icons-derived glyph. A generated, complete
inventory of every dependency and licence (including MIT and Apache-2.0
packages) is a separate, later deliverable and is not claimed here.

---

## 1. Bundled fonts

The application bundles five WOFF2 font files. They are served locally from
`ui/public/fonts/` and are embedded in the packaged build; no font is loaded
from a network source.

| Bundled file | Family | Licence | Copyright notice | Upstream project |
| --- | --- | --- | --- | --- |
| `inter-latin.woff2` | Inter | SIL Open Font License 1.1 | Copyright (c) 2016 The Inter Project Authors | https://github.com/rsms/inter |
| `jetbrains-mono-latin.woff2` | JetBrains Mono | SIL Open Font License 1.1 | Copyright 2020 The JetBrains Mono Project Authors | https://github.com/JetBrains/JetBrainsMono |
| `plus-jakarta-sans-latin.woff2`, `plus-jakarta-sans-latin-ext.woff2` | Plus Jakarta Sans | SIL Open Font License 1.1 | Copyright 2020 The Plus Jakarta Sans Project Authors | https://github.com/tokotype/PlusJakartaSans |
| `space-grotesk-latin.woff2` | Space Grotesk | SIL Open Font License 1.1 | Copyright 2020 The Space Grotesk Project Authors | https://github.com/floriankarsten/space-grotesk |

Full licence text for each family:

- Inter — `OFL-Inter.txt`
- JetBrains Mono — `OFL-JetBrainsMono.txt`
- Plus Jakarta Sans — `OFL-PlusJakartaSans.txt`
- Space Grotesk — `OFL-SpaceGrotesk.txt`

Notes on these fonts:

- The bundled files are the Latin (and, for Plus Jakarta Sans, Latin Extended)
  subsets prepared for web delivery. The subsets are unmodified in content
  beyond subsetting; no glyphs were added and no family was renamed.
- None of the four upstream licence files declares a Reserved Font Name, so the
  Reserved Font Name provision is not triggered for these files.
- The two Plus Jakarta Sans files are currently not referenced by any
  `@font-face` rule in the application's stylesheets. They are still distributed
  in the frontend bundle and are therefore covered by this notice.
- The exact upstream release version of each subset is not recorded in the
  repository. Provenance above is identified by the bundled filename and the
  `@font-face` family declarations in `ui/src/fonts.css`; the copyright lines
  and licence texts are taken verbatim from each project's canonical licence
  file.

---

## 2. Rust crates under the Mozilla Public License 2.0

The following crates are compiled into the application. Each is used
**unmodified**, as published on crates.io.

| Crate | Version | Copyright / authors | Upstream repository |
| --- | --- | --- | --- |
| `cssparser` | 0.37.0 | Simon Sapin | https://github.com/servo/rust-cssparser |
| `cssparser-macros` | 0.7.1 | Simon Sapin | https://github.com/servo/rust-cssparser |
| `dtoa-short` | 0.3.5 | Xidorn Quan | https://github.com/upsuper/dtoa-short |
| `option-ext` | 0.2.0 | Simon Ochsenreither | https://github.com/soc/option-ext |
| `selectors` | 0.38.0 | The Servo Project Developers | https://github.com/servo/stylo |

The full text of the Mozilla Public License 2.0 is in `MPL-2.0.txt`. That file
is the canonical licence text including its Exhibit A and Exhibit B templates;
Exhibit B is not applied here, because none of the crates above is marked
"Incompatible With Secondary Licenses".

**How to obtain the Source Code Form.** These crates are distributed in
executable form only. The Source Code Form for each is the exact crate version
published on crates.io, obtainable from:

- https://crates.io/crates/cssparser/0.37.0
- https://crates.io/crates/cssparser-macros/0.7.1
- https://crates.io/crates/dtoa-short/0.3.5
- https://crates.io/crates/option-ext/0.2.0
- https://crates.io/crates/selectors/0.38.0

and from the upstream repositories listed above. Because these crates are used
without modification, this notice accompanies the executable distribution; it
is not a claim that a licence text alone discharges every possible
source-distribution obligation for modified copies.

---

## 3. Rust crates under the Unicode License V3

The following crates are compiled into the application and are licensed under
the Unicode License Agreement V3 (SPDX: `Unicode-3.0`). The full text is in
`Unicode-3.0.txt`.

ICU4X crates (copyright: The ICU4X Project Developers, except where noted;
upstream: https://github.com/unicode-org/icu4x):

| Crate | Version | Notes |
| --- | --- | --- |
| `icu_collections` | 2.3.0 | |
| `icu_locale_core` | 2.3.0 | |
| `icu_normalizer` | 2.3.0 | |
| `icu_normalizer_data` | 2.3.0 | generated Unicode data tables |
| `icu_properties` | 2.3.0 | |
| `icu_properties_data` | 2.3.0 | generated Unicode data tables |
| `icu_provider` | 2.3.1 | |
| `litemap` | 0.8.3 | |
| `potential_utf` | 0.1.6 | |
| `tinystr` | 0.8.4 | |
| `writeable` | 0.6.4 | |
| `yoke` | 0.8.3 | author: Manish Goregaokar |
| `yoke-derive` | 0.8.4 | author: Manish Goregaokar |
| `zerofrom` | 0.1.8 | |
| `zerofrom-derive` | 0.1.8 | author: Manish Goregaokar |
| `zerotrie` | 0.2.5 | |
| `zerovec` | 0.11.8 | |
| `zerovec-derive` | 0.11.6 | author: Manish Goregaokar |

One additional crate carries a combined licence expression that includes the
Unicode License V3:

| Crate | Version | Licence expression | Copyright / author | Upstream |
| --- | --- | --- | --- | --- |
| `unicode-ident` | 1.0.27 | `(MIT OR Apache-2.0) AND Unicode-3.0` | David Tolnay | https://github.com/dtolnay/unicode-ident |

The copyright line in the Unicode License V3 text supplied by Unicode, Inc.
("Copyright (c) 1991-2026 Unicode, Inc.") refers to the licence text and the
Unicode data files it covers, not to the individual crates above.

---

## 4. Material Icons-derived glyph

`ui/src/components/Icon.tsx` contains a `history` glyph whose outline is derived
from Google Material Icons. The icon set itself is otherwise drawn for this
application.

- Upstream: https://github.com/google/material-design-icons
- Licence: Apache License 2.0
- Full text: `Apache-2.0.txt`

The upstream `LICENSE` file is the unmodified Apache License 2.0 text and does
not carry a separate copyright line, so none is asserted here.

Apache License 2.0, section 4 requires that recipients of a derivative work
receive a copy of the licence and any NOTICE file distributed with the work.
The upstream repository's `LICENSE` contains no NOTICE content for this icon.

---

## 5. Not covered by this notice

- External services (AI providers, GitHub, Microsoft WebView2) are not
  distributed software and are not listed here. Provider terms and privacy
  policies are the user's responsibility to review.
- MIT- and Apache-2.0-licensed crates and npm packages that do not require a
  separate notice beyond the licence text will be enumerated by the generated
  inventory deliverable.
- Git, when used for workspace checkpoints, is a separate executable invoked by
  the application and is not linked or redistributed by it.
