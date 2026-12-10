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
