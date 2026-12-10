# DX35

A fast, minimalist, 100% local film emulation and darkroom photo editor built with **WebGL2**, **React**, **TypeScript**, and **Zustand**.

**Try it live:** https://charlie42.github.io/dx35/

DX35 models real 35mm film color science, subtractive OKLab color density, physical dual-scale halation, per-layer optical emulsion softness, chemical DIR couplers, and 3-population Poisson silver-halide / C-41 dye-cloud grain — all running at 60fps in the browser with full-resolution export.

---

## Features

- **12 Datasheet 35mm Film Stocks** — Baked 33×33×33 spectral 3D LUTs covering Kodak Portra 400/160, Gold 200, Kodachrome 64, CineStill 800T, Fujifilm Superia 400, Pro 400H, Provia 100F, Fomapan 400, Kodak Tri-X 400, Ilford HP5+, and pushed Delta 3200+.
- **Custom 3D LUT Import** — Load `.cube` 3D LUTs and square RawTherapee HaldCLUT `.png` files.
- **6 Adaptive Editorial Looks** — Image-aware 1-click looks (`Original`, `Restore Dim`, `Dense Natural`, `Soft Editorial`, `Primary Pop`, `Matte Low-Key`) plus **Match Reference** OKLab tone/color transfer.
- **24 Precision Darkroom Controls** — Exposure, subtractive OKLab density, white ceiling, matte black floor, 3-way split tone, 8-band selective HSL + per-hue density, draggable linear/radial light shaping, physical grain, dual-scale halation, emulsion MTF softness, DIR color purity, and Restore Dim controls.
- **Zero-Memorization Spatial Keyboard Workflow** — Hold `Alt`/`Option` or press `?` at any time to reveal inline keycaps across the UI.
- **100% Local & Private** — Photos never leave your machine. Export full-resolution JPEG or lossless PNG directly from WebGL2.

---

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Scroll` or `Drag ↕` on photo | Adjust the active slider directly on the image (`Shift` for fine precision) |
| `1` / `2` or `Tab` | Switch between **Presets** and **Adjust** |
| `←` / `→` | Move across the active preset or adjust grid |
| `↑` / `↓` or `-` / `+` | Adjust the active vertical scrubber (`Shift` for fine steps) |
| `Enter` | Open Match Reference picker, or cycle tool sub-controls |
| `R` (or `Backspace` / `0`) | Reset active slider |
| Hold `Space` | Compare with original |
| `\` | Toggle live before/after split curtain |
| `Z` (or double-click photo) | Toggle Fit / 2× zoom (`⌘/Ctrl + Scroll` or pinch for continuous zoom) |
| `⌘Z` / `⌘⇧Z` (or `Ctrl`) | Undo / Redo |
| `⌘⇧C` (or `Ctrl+Shift+C`) | Copy graded image to clipboard |
| `⌘E` (or `Ctrl+E`) | Open Export menu |
| `⌘V` (or `Ctrl+V`) | Paste image from clipboard |
| Hold `Alt` or press `?` | Show / pin inline shortcut keycaps & legend |

---

## Getting Started

**Requirements:** Node.js 22.12+

```bash
npm install
npm run dev
```

Open `http://localhost:5173`, drop any photo (or click **Try Sample**), and start grading.

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite dev server on port 5173 |
| `npm run build` | Type-check and build production bundle to `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm test` | Run Vitest unit test suite |
| `npm run typecheck` | Run TypeScript strict type-checking |
| `npm run lint` | Run Biome lint & format checks |
| `npm run format` | Auto-format and apply safe lint fixes via Biome |

---

## Architecture

```text
src/
├── engine/
│   ├── shaders/          # GLSL ES 3.00 shaders (.vert / .frag + shared common.glsl)
│   ├── gl/               # Program compilation, uniform cache, blur pyramid FBOs, 3D LUT upload
│   ├── webglEngine.ts    # Multi-pass WebGL2 rendering & full-res export orchestrator
│   ├── filmStocks.ts     # Calibrated 35mm film stock physics & metadata
│   ├── adaptiveLooks.ts  # Image-aware editorial looks & Match Reference solver
│   ├── imageAnalysis.ts  # Histogram, OKLab, hue energy & WB eyedropper inverse math
│   ├── lutParser.ts      # .cube, HaldCLUT .png, and baked .bin 3D LUT loader
│   └── restoreDim.ts     # Grey-anchor WB, chroma cap, and dim solver
├── config/
│   └── controls.ts       # Declarative registry for all 24 Adjust tools & film parameters
├── state/
│   ├── history.ts        # Immutable undo/redo history helpers
│   ├── recipesStorage.ts # localStorage persistence & legacy migration for saved recipes
│   └── useEditorStore.ts # Zustand store for document, edit history, focus & recipes
├── hooks/
│   ├── usePhotoEngine.ts     # WebGL2 lifecycle, ResizeObserver, LUT loading & file I/O
│   └── useKeyboardShortcuts.ts
└── components/
    ├── layout/           # TopBar, ExportMenu
    ├── stage/            # CanvasStage, EmptyState, LightShapePin
    ├── dock/             # StudioDock, Presets grids, Adjust grid & contextual sub-controls
    ├── PrecisionScrubber.tsx
    └── Keycap.tsx
```

See [ROADMAP.md](./ROADMAP.md) for the color-science design notes and planned Tauri native desktop + 16-bit RAW roadmap.

---

## Licensing & Credits

### Source Code — GNU GPL v3.0
DX35's source code (`src/`, `scripts/`, configuration, and documentation) is licensed under the **GNU General Public License v3.0** — see [LICENSE](./LICENSE).

### Film LUT Assets (`public/luts/`) — CC BY-SA 4.0
The color negative and slide film LUTs in `public/luts/` (`portra400.bin`, `portra160.bin`, `gold200.bin`, `kodachrome64.bin`, `superia400.bin`, `pro400h.bin`, `provia100f.bin`, `cinestill800t.bin`) are derived from **spektrafilm** by **Andrea Volpato**:

> Derived from spektrafilm by Andrea Volpato
> https://github.com/andreavolpato/spektrafilm
> Licensed under CC BY-SA 4.0
> Baked into 33×33×33 `.bin` 3D LUTs for DX35 via `scripts/bake_film_luts.py`.

See [public/luts/SPEKTRAFILM_LICENSE.txt](./public/luts/SPEKTRAFILM_LICENSE.txt) and [public/luts/CHANGELOG.txt](./public/luts/CHANGELOG.txt) for full license terms and modification details. Photos you grade and export with DX35 are 100% yours with no license restrictions.
