# Easing studio

Multi-point easing curve editor with live stage and scroll previews. Exports CSS `linear()`, `@keyframes`, Tailwind v4, Tailwind v3, Motion, GSAP, Anime.js, After Effects keyframe data, and Premiere Pro XML. Imports curves from the same formats and stores saved curves in `localStorage`.

```bash
bun install
bun run dev
```

## Docker

```bash
docker compose -f docker-compose.yml -f docker-compose.local.yml up --build
```

Open `http://localhost:8080`. If that port is busy, set `PORT` to a free host port before starting Compose.

For Coolify, use `docker-compose.yml` and route the domain to port `80` on the `easing-studio` service.

Stack: Vite, React 19, TypeScript, Tailwind v4 (`@tailwindcss/vite`).

## Files

- `src/components/easing.ts`: curve math, presets, property registry, and export generators.
- `src/components/fxCode.ts`: Motion, GSAP, and Anime.js generators for text and SVG demos.
- `src/components/importers.ts`: boundary parsers for CSS, Tailwind, Motion, GSAP, Anime.js, After Effects, Premiere Pro, and JSON.
- `src/components/storage.ts`: `localStorage` persistence for saved curves.
- `src/components/CurveEditor.tsx`: SVG Bezier editor. Double-click the canvas to add an anchor, right-click an interior anchor to delete it.
- `src/components/FxDemos.tsx`: split text, scramble text, SVG morph, SVG draw, and motion path previews.
- `src/components/EasingStudio.tsx`: three-panel studio layout (`Demo`, `Graph`, `Props`).
