# Interior shutters — 3D website

A static, scroll-driven 3D website for an interior shutters supplier, built with
Three.js (WebGL), GSAP ScrollTrigger and Lenis.

## Run locally

```
npm install
npm start
```

Then open http://localhost:8080.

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

`submitOrder()` in `design.js` is the single place an order leaves the page;
it posts the cart to the server, which returns a Stripe payment page.

## Installation guide

`install.html` + `install.js` — a six-step 3D animation of fitting a hinged,
inside-mount shutter. It is a general method; supplier-specific hardware is
listed as open questions in `docs/install-video-script.md`.

## Server and payments

`server.js` serves the site and takes payment with Stripe Checkout. Prices are
always recomputed on the server from `rules.js`.

Orders are kept in Stripe, not on the server: each Checkout Session carries the
order in its metadata (the customer's measurements and choices, plus the size
and price charged). The thank-you page and `/admin` read them back from Stripe,
so there is no database, disk or webhook.

```
npm install
npm test
npm start            # http://localhost:8080
```

Environment: `STRIPE_SECRET_KEY` (a restricted `rk_` key with Checkout
Sessions: Write is enough), `PUBLIC_URL`, `PORT`. Without `STRIPE_SECRET_KEY`
the site works but checkout is switched off.

## Sign-in

Customers and admins sign in with a 6-digit code sent to their email
(`auth.js`); there are no passwords and no user database. An account is an
email address: `/account.html` lists the paid orders Stripe holds for it.
Signing in is optional at checkout. `/admin` is open to the emails in
`ADMIN_EMAILS`.

Environment: `AUTH_SECRET` (signs the sign-in cookie), `ADMIN_EMAILS`
(comma-separated), `RESEND_API_KEY` (sends the codes through Resend),
`MAIL_FROM` (default `Shutter NZ <no-reply@shutternz.com>`). Without
`RESEND_API_KEY`, codes are printed to the log in development and sign-in is
off in production.

## Search (SEO and AI search)

Guide pages (`/plantation-shutters-auckland`, `/plantation-shutters-cost-nz`,
`/how-to-measure-for-shutters`, `/shutters-faq`, `/zh`) are built by
`python tools/build-guides.py`; edit the text there, rebuild, and commit the
HTML. Prices quoted in them come from `rules.js`, so update both together.
`robots.txt`, `sitemap.xml` and `llms.txt` are hand-written. The server keeps
one address per page: `www` and `shutternz.fly.dev` redirect to
`https://shutternz.com`, and guide pages' `.html` addresses redirect to the
clean URL.
