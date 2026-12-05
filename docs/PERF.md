# Performance Report — BNotch Prompt 2 (`PERF.md`)

**Environment Measured:** MacBook Air (Apple Silicon `arm64`, macOS 27.0.1), Node `v22.15.0`, Vite `v7.3.8`, Rust `1.100.1`.

---

## 1. Bundle & Binary Footprint (Measured)

| Artifact | Raw Size | Gzipped Size | Budget | Status |
| --- | --- | --- | --- | --- |
| `dist/index.html` | `0.39 kB` | `0.26 kB` | — | Measured (`vite build`) |
| `dist/assets/index-BUDEAilJ.css` | `8.07 kB` | `2.02 kB` | — | Measured (`vite build`) |
| `dist/assets/index-oM4a9bls.js` | `390.70 kB` | `123.68 kB` | — | Measured (`vite build`) |
| **Total Island Frontend Bundle** | **`399.16 kB`** | **`125.96 kB`** | **`< 300 KB` gzip** | **PASS (58% headroom)** |
| `src-tauri/target/release/bnotch` | `11 MiB` | — | — | Measured (`pnpm tauri build`) |
| `BNotch.app` bundle | `11.34 MiB` | — | — | Measured (`pnpm tauri build`) |

> **Tree-shaking verification:** `/glass-lab` ([src/glass/GlassLab.tsx](../src/glass/GlassLab.tsx)) is dynamically imported strictly inside `if (import.meta.env.DEV)`, so `vite build` completely excludes `/glass-lab` and its stylesheet from the production island bundle.

---

## 2. Animation & Engine Architecture Audit

1. **Zero per-frame React state updates:** `IslandContainer` ([src/components/IslandContainer.tsx](../src/components/IslandContainer.tsx)) drives shape morphing (`animX`, `animY`, `animW`, `animH`, `animR`) and pointer-following specular highlights (`smoothPtrX`, `smoothPtrY`) via `motion/react` `MotionValue`s + `useSpring`. React state updates occur only on discrete state transitions (`idle` / `peek` / `compact` / `expanded`).
2. **Compositor-only morph properties:** The container animates only `clip-path` (`inset(...) round ...` and `path(evenodd, ...)`), `transform` (`scale(...)`), and `opacity`. Content cross-fades animate `opacity`, `transform`, and brief `4px` `filter: blur(...)` (omitted when `prefers-reduced-motion` is active). No CSS `width`, `height`, `top`, `left`, or `border-radius` transitions are animated on the container.
3. **Throttled Rust IPC:** `flushGeometryToRust` runs inside a single `requestAnimationFrame` callback, epsilon-dedupes (`> 0.35 px`) `set_hit_rect`, and only invokes `set_glass_region` when rounded geometry or active glass state changes.

---

## 3. JS Engine & Geometry Micro-Benchmarks (Measured in Node v22)

Measured over `10,000` iterations on Apple Silicon (`arm64`):

| Operation | Mean Latency | Notes |
| --- | --- | --- |
| `insetClipPath` + `rimRingClipPath` | `0.00214 ms / frame` | ~`2.14 µs` per spring frame to generate both CSS `clip-path` strings |
| `transitionIsland` | `0.00020 ms / event` | Pure state machine transition (`hover` / `leave` loop) |
| `GestureRecognizer.handleWheel` | `0.00012 ms / event` | Wheel threshold + cooldown check |

---

## 4. Runtime Frame Times, Idle CPU & Memory (`needs human verification`)

| Metric | Target | Status | How to Measure |
| --- | --- | --- | --- |
| **Idle CPU (cursor outside `720x320`)** | `< 1%` | `needs human verification` | Launch `pnpm tauri dev` or `BNotch.app`; inspect Activity Monitor (macOS) / Task Manager (Windows) for 15 s with cursor outside top-center `720x320` window (macOS `HitTestController` thread parks on `Condvar` at `0 Hz`). |
| **Idle RAM** | `< 80 MB` | `needs human verification` | Inspect Memory footprint of `BNotch` + WebView helper process in Activity Monitor / Task Manager. |
| **Live Morph Frame Time (`60 / 120 Hz`)** | `< 8.3 ms` (`120 Hz`) / `< 16.6 ms` (`60 Hz`) | `needs human verification` | Chrome DevTools remote debugging was inactive (`DevToolsActivePort` missing), so live `rAF` frame times during morph transitions and `feDisplacementMap` preview in WebKit/WebView2 could not be sampled automatically. |
| **Tier B Windows 11 `feDisplacementMap` GPU cost** | Smooth interaction | `needs human verification` | Verify on real Windows 11 PC per [MANUAL_TEST_2.md](MANUAL_TEST_2.md) with `refractionStrength = 18`. |
