# Graphical install

Rewrote 4 source files and wrote the project files in `graphical`.

## Use sites

| Family | Rewritten | Removed | Skipped | Tokens | Kept | Preserved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| border-width | 24 | 0 | 0 | 0 | 0 | 1 |
| color | 3 | 0 | 0 | 113 | 3 | 2 |
| font-family | 15 | 0 | 0 | 0 | 0 | 1 |
| font-size | 32 | 0 | 0 | 0 | 0 | 1 |
| font-weight | 10 | 0 | 0 | 0 | 0 | 0 |
| letter-spacing | 32 | 0 | 0 | 0 | 3 | 0 |
| line-height | 31 | 0 | 0 | 0 | 0 | 4 |
| radius | 3 | 0 | 0 | 20 | 0 | 2 |
| spacing | 38 | 0 | 0 | 23 | 0 | 20 |
| token | 47 | 0 | 0 | 0 | 0 | 0 |

Removed: line heights and tracking a text style carries instead. Tokens: uses of the app’s own tokens, such as `bg-background`, which follow the token once it aliases a Graphical one, and classes that already have Graphical’s name, such as `font-medium`. Kept: values the conversion keeps as authored. Preserved: values the analysis preserved, such as content colors, artwork, state recipes and dynamic values.

## Units

| Family | Values | Units | Multiples | Kept |
| --- | ---: | ---: | ---: | ---: |
| Colors | 16 | 14 | 0 | 0 |
| Text sizes | 10 | 6 | 0 | 0 |
| Font weights | 2 | 2 | 0 | 0 |
| Letter spacing | 5 | 2 | 0 | 2 |
| Spacing | 12 | 7 | 1 | 0 |
| Corners | 5 | 3 | 0 | 0 |
| Borders | 2 | 2 | 0 | 0 |

## Font classes

- `font-sans` → `font-body`
- `font-mono` → `font-data`

## Skipped sites

None.

## Text style overrides

0 already present in source; 4 retained during this conversion.

These stay beside their text style, so the inspector shows each as an override of it.

- `src/styles/app.css:407` `line-height: 1;` on Body XL: leading that sets a box’s height
- `src/styles/app.css:427` `letter-spacing: 0.06em;` on Body M: a value kept as authored
- `src/styles/app.css:854` `letter-spacing: 0.06em;` on Body S: a value kept as authored
- `src/styles/app.css:912` `letter-spacing: 0.04em;` on Body S: a value kept as authored

## Spacing multiples

Spacing past the largest step is written as a multiple of it. Name the large ones in a few places for what they are, such as `--page-gutter` or `--toolbar-clearance`: a custom property in a CSS rule beside the layout, with its responsive values, that the layout reads through `var(--page-gutter)`. A multiple used widely is ordinary spacing the scale doesn’t reach: raise it rather than naming it. Steps such as `gap-m` and `px-l` stay as classes.

| Multiple | Value | Uses | Files | Most used as |
| --- | ---: | ---: | ---: | --- |
| XXL × 4/3 | 30.67px | 1 | 1 | `--space-8: calc(var(--space-xxl) * 4 / 3)` (1) |
| XXL × 1 | 23px | 1 | 1 | `--space-6: calc(var(--space-xxl) * 1)` (1) |

## Kept values

- `0.04em` (letter-spacing): range
- `0.06em` (letter-spacing): range

## Warnings

- Install found no Prettier, so the files it rewrote keep its own formatting. Run the project’s formatter on them.

## Left to the agent

- Load `graphical/generated/theme.css` before the app’s styles. Install rewrote the token definitions written in CSS as aliases. Semantic names such as `bg-background` stay as aliases.
- Resolve the skipped sites, install the theme’s fonts and mount the editor.
- Check the running app. This report and `graphical-install --check` read source, so they show the conversion is complete, not that the app runs. Load the home page and one other page with the dev server: each renders with the editor mounted, and the browser console and the framework’s error overlay show no errors. A page can answer HTTP 200 while a client error stops the editor from loading.
