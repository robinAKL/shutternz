# Interior shutters — 3D website

A static, scroll-driven 3D website for an interior shutters supplier, built with
Three.js (WebGL), GSAP ScrollTrigger and Lenis.

## Run locally

Any static file server works, for example:

```
python -m http.server 4321
```

Then open http://localhost:4321.

## Files

- `index.html` — page structure and copy
- `style.css` — layout and typography
- `main.js` — 3D scene, lighting, materials and scroll animation

Three.js, GSAP, Lenis and the fonts load from public CDNs, so there is no build step.

## Online store (preview)

`design.html` is the retail configurator: measure a window step by step in 3D,
design the shutter, add it to a cart and check out.

- `rules.js` — size limits, pricing and the order format. Pure functions, no DOM.
  The limits marked "industry" are placeholders until `docs/expert-questions.md` is answered.
- `viewer.js` — the to-scale 3D window and shutter.
- `design.js`, `design.css` — the seven-step wizard, cart and checkout.
- `tests/rules.test.mjs` — run with `node tests/rules.test.mjs`.

Checkout is in demo mode: `submitOrder()` in `design.js` is the single place an
order leaves the page, and it is not connected to anything yet.

## Installation guide

`install.html` + `install.js` — a six-step 3D animation of fitting a hinged,
inside-mount shutter. It is a general method; supplier-specific hardware is
listed as open questions in `docs/install-video-script.md`.
