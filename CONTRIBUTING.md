# Contributing to DX35

Contributions, bug reports, shader improvements, and film-science refinements are very welcome!

## Local Setup

```bash
npm install
npm run dev
```

## Before Opening a Pull Request

Make sure all checks pass cleanly:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

You can auto-format your changes with `npm run format`.

## Helpful Entry Points

- **Adding or tuning an Adjust slider:** Check `src/types/editor.ts` (state & sanitization), `src/config/controls.ts` (bounds, defaults, badges, control resolution), and `src/components/dock/adjust/adjustIcons.tsx`.
- **Editing GLSL shaders:** Shaders live in `src/engine/shaders/`. Shared helpers belong in `common.glsl`. Uniform lists in `src/engine/gl/uniforms.ts` are verified against the GLSL source by `src/engine/shaders/shaders.test.ts`.
- **Adding a film stock:** Define its physical profile in `src/engine/filmStocks.ts`, its tile styling in `src/config/controls.ts`, and (if using a baked 33³ LUT) place the `.bin` file in `public/luts/` with proper licensing attribution.

## Licensing

By contributing code to DX35, you agree that your contributions will be licensed under the project's **GNU GPL v3.0** license (see `LICENSE`). Any LUT profiles derived from `spektrafilm` must retain their **CC BY-SA 4.0** attribution and be documented in `public/luts/CHANGELOG.txt`.
