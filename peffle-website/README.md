# Peffy

Demo site for [Peffle](https://github.com/Sai-Vidyut/Peffle). Chat with Peffy, a pretend support agent, and try to get a refund past its rules.

## Run it
```bash
npm ci
npm run dev      # local site
npm test         # rules, including a check against the real peffle package
npm run build    # static files in dist/
```
No environment variables or secrets are needed.

## Deploy
Vercel builds this folder. Set **Root Directory** = `peffle-website`, and keep "Include files outside the root directory" on, because the model and its code come from `../peffy-server`; `vercel.json` sets the Vite preset and response headers.
Pushes to other branches get a preview, and `main` goes to production.

## What is real and what is not
- Orders and money are made up.
- The AI model is real: our own small classifier from [`../peffy-server`](../peffy-server/README.md), about 3 MB, running in the visitor's browser. If it can't load, `propose()` in `src/engine/session.ts` matches phrases instead, and the page says so.
- Peffy's replies are fixed text, not written by the model.
- The browser runs a small copy of the rule logic (`src/engine/rules.ts`), not the Peffle library.
- Everything runs in the visitor's browser, so this is a demonstration, not a security boundary.

## Next
A hosted bot server running the real Peffle library. Adding it means allowing its address in the `connect-src` rule in `vite.config.ts`.

## Credits

Design tokens follow the Linear-inspired `DESIGN.md` from VoltAgent/awesome-design-md (MIT). `src/components/vendor/` holds components from Motion Primitives (MIT, licence included).
