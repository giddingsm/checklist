# Checklist

A simple, dark-mode, mobile-first checklist PWA built with plain HTML, CSS, and JavaScript — no frameworks or build steps required.

## Features
- Clean dark-mode UI designed for one-handed phone use with ≥44px tap targets
- Bottom thumb-zone input bar supporting both **Enter** and the **Add** button
- Interactive checkboxes with animated strikethrough that smoothly move items into a collapsible **Completed** section
- Per-item delete button, **Clear completed**, and an **Undo** toast
- Automatic `localStorage` persistence for tasks and UI state
- Web app manifest (`manifest.json`), iOS/Android standalone meta tags, custom app icons, and a lightweight offline-first service worker (`sw.js`)

## Live App
Once GitHub Pages is enabled (**Settings → Pages → Deploy from a branch → `main` / `(root)`**), the app is served at:

`https://giddingsm.github.io/checklist/`

## Local Usage
Serve the directory with any static HTTP server (required for service worker / PWA install), for example:

```bash
python3 -m http.server 8000
```
