# EMULSION — Film & Editorial Photo Editor Architecture & Roadmap

A fast, minimalist, VSCO-inspired photo editor built around real datasheet film color science, subtractive color density, and **1–2 click adaptive grading**—built first as a client-side WebGL2 web app for rapid visual tuning, and designed to port cleanly into a native desktop app via **Tauri**.

---

## 1. Visual & Color-Science Principles

Modern smartphone cameras flatten photos via HDR shadow-lifting, high median brightness (~50%), additive RGB saturation, and harsh oversharpening. The "unedited yet hyper-real / editorial" look relies on:

1. **Low-Key / Expose-for-Highlights Tone Mapping**
   - Grounded median luminance (~25%–40%) rather than washed-out HDR midtones.
2. **Subtractive Color Density (OKLab)**
   - Deepens chromatic hues while proportionally darkening luminance—mirroring real film dyes instead of neon RGB saturation.
3. **Soft White Ceiling & Matte Black Floor**
   - Smooth editorial highlight compression (~75%–95%) paired with either crisp anchored blacks or subtle ink-on-matte-paper toe lift.
4. **3-Way Split Tone & Palette Restraint**
   - Cool slate/cyan shadows paired with warm cream/gold highlights, plus selective per-hue density and restraint of noisy secondary hues.
5. **Exact `/restore` `dim` Treatment (`DM · Restore Dim`)**
   - Bit-accurate port of `/home/charlie/repos/Upscaler`'s `dim` pipeline: grey-anchor white balance (`0.5` strength at 200px probe), polychromy-gated desaturation (`t = 0.55`, 60° hue window), 3-pass chroma ceiling (`capC = 18`), and `×0.80` dim.

---

## 2. Implemented Film Emulation Engine (WebGL2 v1)

### Baked 33×33×33 Datasheet 3D LUTs (`public/luts/` via `scripts/bake_film_luts.py`)
- **Color Negative & Slide (81-wavelength Beer–Lambert spectral simulation from Andrea Volpato's CC BY-SA 4.0 `spektrafilm` digitized Kodak & Fujifilm datasheets):**
  - Kodak Portra 400 & Portra 160 (printed on Kodak Portra Endura)
  - Kodak Gold 200 (printed on Kodak Endura Premier)
  - Fujifilm Superia X-Tra 400 & Pro 400H (printed on Fujifilm Crystal Archive Type II)
  - CineStill 800T (Kodak Vision3 500T printed on Endura + red-orange halation)
  - Kodak Kodachrome 64 & Fujichrome Provia 100F (direct positive slide transmittance)
- **Black & White (digitized official manufacturer H&D & spectral sensitivity datasheets printed on silver-gelatin paper):**
  - **Fomapan 400 Action** (official Foma Bohemia PDF datasheet: Microphen Curve 2 `γ ≈ 0.70`, `RMS = 17.5`, red-peaked spectral response `R=0.444, G=0.327, B=0.229`, soft monochrome silver halation)
  - **Kodak Tri-X 400** (Kodak F-4017 curve, `RMS = 17`)
  - **Ilford HP5+** (wide-latitude curve, `RMS = 16`)
  - **Delta 3200+ / Pushed 3200+** (elevated pushed base fog, steep pushed midtones, popcorn silver grain clumps, Provoke/Daido Moriyama look)
- **Custom LUT Import:** Supports both `.cube` 3D LUTs and square RawTherapee **HaldCLUT `.png`** files.

### Real-Time Physical Optics & Grain (`src/engine/webglEngine.ts`)
- **Cellular Poisson Silver-Halide / C-41 Dye-Cloud Grain:** Two populations of jittered, slightly anisotropic overlapping crystals using Beer–Lambert multiplicative transmission (crisp opaque pebbles for B&W; softer, larger blue/yellow clouds for C-41 color), anchored to 35mm frame dimensions so preview matches full-res export 1:1.
- **Grain-Scale Stochastic Edge Breakup:** Samples source pixels near each crystal's jittered center so sharp digital lines fracture organically into silver-grain boundaries on high-ISO pushed stocks.
- **Gelatin MTF Micro-Diffusion & Optical Halation:** Subtle narrow-radius emulsion diffusion before grain + separable multi-pass halation (red-orange scatter on color stocks; luminous silver glow on B&W stocks).
- **1–2 Click Adaptive Workflow:** Image histogram/OKLab analyzer, 12 Adaptive Smart Looks, 1-click **WB Eyedropper** + Conservative Auto WB, **Match Reference** OKLab tone/color transfer, draggable **Light Shaping** gradients, saved **Recipes**, and full-res JPEG/PNG export.

---

## 3. Phase 2 — Porting to Native Desktop App (Tauri + Rust)

Because the React/TypeScript UI and WebGL2 shader engine are decoupled from file I/O, porting to a native desktop app reuses the entire frontend unchanged:

1. **Wrap in Tauri v2 (`src-tauri/`)**
   - Lightweight native desktop binary (~10 MB on Linux/macOS/Windows) with OS file dialogs, drag-and-drop folder filmstrip, non-destructive JSON sidecars, and batch export.
2. **16-Bit Linear RAW Decoding in Rust (`rawler` / `LibRaw`)**
   - Biggest realism jump (85% → 95%+): decode CR2/CR3/NEF/ARW/DNG/ProRAW directly into 16-bit linear `RGBA16F` textures—completely bypassing smartphone HDR shadow-lifting, baked sharpening, and 8-bit highlight clipping.
3. **Exact Newson–Delon–Gousseau Physical Silver-Halide Grain (Rust / WebGPU)**
   - Keep WebGL2 cellular grain for 60fps interactive preview, and run exact multi-threaded Monte Carlo Poisson silver-halide grain synthesis in Rust on export (and high-res desktop preview) so every density stop is physically exact without needing scanned PNG overlays.
4. **Next-Level Color Science & Optics (Optional Phase 3)**
   - Chemical **DIR coupler** inter-image inhibition (adjacent dye layers inhibiting each other at edges and high chroma).
   - Per-channel optical emulsion PSF (distinct red/green/blue scatter radii) + subtle vintage lens aberrations (lateral CA, veiling glare).
   - Real scanner emulation profiles (Frontier SP-3000 / Noritsu HS-1800) and Display P3 / ICC color-managed export.
