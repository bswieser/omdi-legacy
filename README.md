# Octavian & Legacy Codebase Modernization Archive

This workspace reorganizes and modernizes the legacy 1997–2015 software collection (`Hudson`, `omdi`, `omdi2`, `octavian`, `WineRate`, `Risk Analysis Toolkit`, and `Work`) into **9 clean project-level packages**, **4 ready-to-use agent skills**, a searchable **Index Portal**, and a binary-free **`turf\` source archive**.

## Quick Start

### 1. Launch the Index Portal & All Interactive Web Demos
```powershell
py serve.py --open
```
Or visit `http://127.0.0.1:8000/index.html` after starting `py serve.py`.

### 2. Run Every Test Suite (Python + Node.js)
```powershell
py run_all_tests.py
```

---

## Modernized Projects (`projects/`)

Themes are stored as metadata in `projects.json` for interactive filtering in `index.html`.

| Project | Theme | Stack | Spec & Docs |
| :--- | :--- | :--- | :--- |
| **`projects/kinetql`** | Aquatic Chemistry | HTML5/JS Workbench · Python `kinetql` · Agent Skill | `SPEC.md` · `README.md` · `skills/kinetql/SKILL.md` |
| **`projects/chem-thermo`** | Chemistry & Thermodynamics | HTML5/JS Explorer · Python `omdi_chem` · Agent Skill | `SPEC.md` · `README.md` · `skills/chem-thermo/SKILL.md` |
| **`projects/numerical-imaging`** | Numerical & Imaging | HTML5/JS Lab · Python `omdi_math` · Agent Skill | `SPEC.md` · `README.md` · `skills/numerical-imaging/SKILL.md` |
| **`projects/risk-hse`** | Risk & HSE | HTML5/JS App · Node Tests | `SPEC.md` · `README.md` |
| **`projects/jsnakes`** | Games & Demos | HTML5 Canvas Arcade (11 original maps, 284 GIF sprites) | `SPEC.md` · `README.md` |
| **`projects/jworld-domination`** | Games & Demos | HTML5 Hex Strategy (15 original sprites) | `SPEC.md` · `README.md` |
| **`projects/winerate`** | Games & Demos | HTML5/JS Wine Calculator & MicroBartender Stocking Planner | `SPEC.md` · `README.md` |
| **`projects/bazeq`** | Games & Demos | HTML5/JS EverQuest Bazaar INI/Log Studio & PGSC Converter | `SPEC.md` · `README.md` |
| **`projects/dev-utilities`** | Developer Utilities | HTML5/JS Workbench · Python `omdi_utils` · Agent Skill | `SPEC.md` · `README.md` · `skills/dev-utilities/SKILL.md` |

---

## Agent Skills (`skills/`)

- `skills/kinetql/SKILL.md` — Aquatic chemical equilibrium, solid-phase precipitation, 1D/2D sweeps, and coupled kinetics
- `skills/chem-thermo/SKILL.md` — 618 RPP pure-component thermodynamics, TBS cubic EOS, 105-element periodic table, molar mass, SI dimensional units & `[unit]` expressions
- `skills/numerical-imaging/SKILL.md` — Splines, calculus, Simplex LP, real/complex matrices, 2D FFT image processing & GIF89a LZW codec
- `skills/dev-utilities/SKILL.md` — Solium stock-vesting calculator, genealogy trees, DES/KeyUtil/UU/µ-law codecs, Date/XML/GUID parsers & SQLite portfolio inspector

---

## Legacy Archive (`turf/`)

All original source code, documentation, spreadsheets, maps, sprites, audio files, and personal/site archives from the 7 original folders are preserved under `turf\`. Obsolete compiled binaries, bytecode, IDE caches (`.xll`, `.dll`, `.exe`, `.class`, `.jar`, `.obj`, `.pch`, CodeWarrior/VS metadata), and the stripped stock `jakarta-tomcat-5.5.4` directory were removed (**1,044 files / 329.74 MB reclaimed**; **3,948 source/doc/data files preserved**).
