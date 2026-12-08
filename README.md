# Nagorik Protikar — Frontend

Frontend-only package for the Nagorik Protikar National AI Citizen Grievance & Redress Grid.
Built with React, TypeScript, Vite, and Tailwind CSS.

## Getting started

```bash
npm install
npm run dev
```

Then open the URL printed by Vite (usually http://localhost:5173).

## Build

```bash
npm run build      # production build into dist/
npm run preview    # preview the production build
```

## API note

The app calls the backend at same-origin paths such as `/api/auth/me`. During
local development you can either run the frontend behind the backend server,
or add a proxy entry for `/api` in `vite.config.ts` pointing to the backend
(for example `http://localhost:3000`).

## Structure

- `index.html` — entry HTML
- `src/main.tsx` — React bootstrap
- `src/App.tsx` — root app and routing
- `src/components/` — portal and UI views
- `src/lib/` — API client and i18n
- `src/shared/types.ts` — shared TypeScript types
- `src/assets/`, `public/` — images and static assets
