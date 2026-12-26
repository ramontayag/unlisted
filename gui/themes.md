# Installed Theme Reference — Unlisted

This project uses Graphical (`@graphical/editor@1.0.4`, development-only) with one active theme: **Unlisted** (`graphical/project.json` → `themes/graphical.json`).

## Files & Ownership

| File | Role |
| --- | --- |
| `graphical/project.json` | Project registry (`active: "graphical"`, theme name `"Unlisted"`) |
| `graphical/themes/graphical.json` | Active Graphical theme document |
| `graphical/role-map.json` | App token aliases, `modes`, and Appearance region selectors |
| `graphical/generated/theme.css` | Generated CSS custom properties imported once in `src/main.tsx` |
| `src/styles/tokens.css` | App semantic aliases (`--bg-*`, `--ink-*`, `--line*`, `--signal-*`, `--font-*`, `--radius-*`) pointing to Graphical variables |
| `src/styles/app.css` | Component styles consuming Graphical tokens and app aliases |

Do not edit `graphical/generated/theme.css` directly; update `graphical/themes/graphical.json` and run `npx graphical-install --theme graphical`.

## Color Modes

- **Strategy:** `modes: { "kind": "media" }` (`@media (prefers-color-scheme: dark)`).
- `graphical/generated/theme.css` defines light tokens on `:root` and overrides them in `@media (prefers-color-scheme: dark)`.
- App aliases in `src/styles/tokens.css` point to Graphical variables once at `:root` and switch automatically with mode.

## Color Tokens

- **Neutrals (`--neutral-1` … `--neutral-10`):**
  - Light: `#FFFFFF`, `#F5F4F0`, `#F0EFEA`, `#ECEAE4`, `#DCDAD3`, `#C5C2B8`, `#8A8882`, `#78766F`, `#666560`, `#1C1C1B`
  - Dark: `#141413`, `#1C1C1B`, `#242422`, `#262624`, `#2E2E2B`, `#42423D`, `#76746E`, `#78766F`, `#9E9C95`, `#F2F1EC`
- **Palette & Status:**
  - `--color-1` (`--signal-orange`): `#E1521E` (light) / `#F06424` (dark)
  - `--success` (`--signal-emerald`): `#1B7F5C` (light) / `#34B382` (dark)
  - `--warning` (`--signal-amber`): `#C47D0E` (light) / `#E09B2D` (dark)
  - `--error` (`--signal-danger`): `#B42318` (light) / `#F04438` (dark)
- **Preserved Optical Contrast:**
  - `.qr-frame` background (`#FFFFFF`) and QR code SVG colors in `src/sharing/qr.ts` (`#1C1C1B` / `#FFFFFF`) stay fixed across modes so QR codes remain scannable.

## Typography & Font Sources

All fonts are 100% offline system stacks (no external webfont downloads):

- `--font-body` / `--font-display`: `"Inter", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif` (weights: regular `400`, medium `500`, heavy `600`)
- `--font-data`: `ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, monospace` (weights: regular `400`, medium `500`, heavy `600`)
- Body scale: `--size-xxs` (`7px`) … `--size-xxl` (`21px`) with matching `--line-*` and `--letter-spacing-*`.
- Display scale: `--display-size-xxs` (`25px`) … `--display-size-xxl` (`78px`) with matching `--display-line-*` and `--display-letter-spacing-*`.

## Spacing, Radii, Strokes & Focus

- **Spacing:** `--space-zero` (`0px`), `--space-xxs` (`2px`), `--space-xs` (`4px`), `--space-s` (`6px`), `--space-m` (`8px`), `--space-l` (`12px`), `--space-xl` (`16px`), `--space-xxl` (`23px`).
- **Radii:** `--radius-zero` (`0px`), `--radius-xs` (`4px`), `--radius-s` (`6px`), `--radius-m` (`8px`), `--radius-l` (`10px`), `--radius-xl` (`13px`), `--radius-full` (`9999px`).
- **Borders:** `--border-none` (`0px`), `--border-s` (`0.8px`), `--border-m` (`1px`), `--border-l` (`1.5px`).
- **Focus Ring:** `--focus-ring-outline` derived from `--color-1`.

## Shared Component Owners & Appearance Regions

- **Navigation (`blended`):** `.app-header` (background `--bg-ground`, border `--line`) in `src/components/Header.tsx`
- **Bottom composer dock:** `.composer-dock` (sticky thumb-zone bar using `--bg-ground`, `--line`, `--space-*`, and `--touch-target`)
- **Action/state foregrounds:** `.composer-submit` and `.btn-primary` use `--on-color-1`; `.task-check--done` uses `--on-success` (safe across light and dark modes)
- **Cards (`outlined`):** `.task-list`, `.switcher-list`, `.relay-list`, `.status-summary`, `.comment-list` (background `--bg-surface`)
- **Groups:** `.task-section`, `.panel-section`
- **Privacy boundary:** `.share-url-box` (`ShareDrawer.tsx`) and `#open-secret-input` (`ListsDrawer.tsx`) carry `data-graphical-private` so `#secret` links are excluded from editor inspection/handoff text.
- **No Tailwind:** Styling uses plain CSS custom properties directly in `src/styles/tokens.css` and `src/styles/app.css`.
