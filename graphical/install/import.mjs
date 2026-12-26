import { cssVariablesProfile } from '@graphical/editor/install';
import { writeFile } from 'node:fs/promises';

const def = { path: 'src/styles/tokens.css', selector: ':root' };

const roleMap = cssVariablesProfile({
  modes: { kind: 'media' },
  appearance: {
    initial: {
      navigation: 'blended',
      grouping: 'cards',
      surface: 'outlined',
    },
    navigation: {
      selector: '.app-header',
      background: '--bg-ground',
      border: '--line',
    },
    cards: {
      selector: '.task-list, .switcher-list, .relay-list, .telemetry-grid',
      background: '--bg-surface',
    },
    groups: {
      selector: '.task-section, .panel-section',
    },
  },
  tokens: [
    { variable: '--bg-ground', token: { light: 'neutral-2', dark: 'neutral-1' }, defined: def },
    { variable: '--bg-surface', token: { light: 'neutral-1', dark: 'neutral-2' }, defined: def },
    { variable: '--bg-well', token: { light: 'neutral-4', dark: 'neutral-3' }, defined: def },
    { variable: '--bg-hover', token: { light: 'neutral-3', dark: 'neutral-4' }, defined: def },
    { variable: '--ink-primary', token: 'neutral-10', defined: def },
    { variable: '--ink-secondary', token: 'neutral-9', defined: def },
    { variable: '--ink-muted', token: 'neutral-7', defined: def },
    { variable: '--ink-inverse', token: 'neutral-1', defined: def },
    { variable: '--line', token: 'neutral-5', defined: def },
    { variable: '--line-strong', token: 'neutral-6', defined: def },
    { variable: '--signal-orange', token: 'color-1', defined: def },
    {
      variable: '--signal-orange-hover',
      token: 'color-1',
      derive: { mix: 0.88, with: '#000000' },
      defined: def,
    },
    { variable: '--signal-emerald', token: 'success', defined: def },
    { variable: '--signal-amber', token: 'warning', defined: def },
    { variable: '--signal-slate', token: 'neutral-8', defined: def },
    { variable: '--signal-danger', token: 'error', defined: def },
    {
      variable: '--backdrop',
      token: { light: 'neutral-10-translucent', dark: 'neutral-10-translucent' },
      defined: def,
    },
    { variable: '--font-sans', token: 'font.body', defined: def },
    { variable: '--font-mono', token: 'font.data', defined: def },
    { variable: '--space-1', token: 'space.xxs', defined: def },
    { variable: '--space-2', token: 'space.xs', defined: def },
    { variable: '--space-3', token: 'space.s', defined: def },
    { variable: '--space-4', token: 'space.m', defined: def },
    { variable: '--space-5', token: 'space.l', defined: def },
    { variable: '--space-6', token: 'space.xl', defined: def },
    { variable: '--space-8', token: 'space.xxl', defined: def },
    { variable: '--radius-sm', token: 'radius.s', defined: def },
    { variable: '--radius-md', token: 'radius.m', defined: def },
    { variable: '--radius-lg', token: 'radius.l', defined: def },
    { variable: '--radius-pill', token: 'radius.full', defined: def },
  ],
  fixed: ['--container-max', '--touch-target'],
});

const document = {
  name: 'Unlisted',
  theme: {
    primaryActionColor: 'color-1',
    primaryForeground: {
      light: 'neutral-1',
      dark: 'neutral-10',
    },
    focusRing: {
      color: 'color-1',
      width: 'm',
      opacity: 1,
    },
    colors: {
      light: {
        'neutral-1': '#FFFFFF',
        'neutral-2': '#F5F4F0',
        'neutral-3': '#F0EFEA',
        'neutral-4': '#ECEAE4',
        'neutral-5': '#DCDAD3',
        'neutral-6': '#C5C2B8',
        'neutral-7': '#8A8882',
        'neutral-8': '#78766F',
        'neutral-9': '#666560',
        'neutral-10': '#1C1C1B',
        'color-1': '#E1521E',
        success: '#1B7F5C',
        warning: '#C47D0E',
        error: '#B42318',
      },
      dark: {
        'neutral-1': '#141413',
        'neutral-2': '#1C1C1B',
        'neutral-3': '#242422',
        'neutral-4': '#262624',
        'neutral-5': '#2E2E2B',
        'neutral-6': '#42423D',
        'neutral-7': '#76746E',
        'neutral-8': '#78766F',
        'neutral-9': '#9E9C95',
        'neutral-10': '#F2F1EC',
        'color-1': '#F06424',
        success: '#34B382',
        warning: '#E09B2D',
        error: '#F04438',
      },
    },
    fonts: {
      body: {
        family:
          '"Inter", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
        weights: { regular: 400, medium: 500, heavy: 600 },
      },
      display: {
        family:
          '"Inter", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
        weights: { regular: 400, medium: 500, heavy: 600 },
      },
      data: {
        family: 'ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, monospace',
        weights: { regular: 400, medium: 500, heavy: 600 },
      },
    },
  },
};

const source = {
  light: {
    '--bg-ground': '#F5F4F0',
    '--bg-surface': '#FFFFFF',
    '--bg-well': '#ECEAE4',
    '--bg-hover': '#F0EFEA',
    '--ink-primary': '#1C1C1B',
    '--ink-secondary': '#666560',
    '--ink-muted': '#8A8882',
    '--ink-inverse': '#FFFFFF',
    '--line': '#DCDAD3',
    '--line-strong': '#C5C2B8',
    '--signal-orange': '#E1521E',
    '--signal-orange-hover': '#C94616',
    '--signal-emerald': '#1B7F5C',
    '--signal-amber': '#C47D0E',
    '--signal-slate': '#78766F',
    '--signal-danger': '#B42318',
    '--backdrop': 'rgba(28, 28, 27, 0.36)',
    '--font-sans':
      '"Inter", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
    '--font-mono': 'ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, monospace',
    '--space-1': '4px',
    '--space-2': '8px',
    '--space-3': '12px',
    '--space-4': '16px',
    '--space-5': '20px',
    '--space-6': '24px',
    '--space-8': '32px',
    '--radius-sm': '4px',
    '--radius-md': '6px',
    '--radius-lg': '10px',
    '--radius-pill': '999px',
  },
  dark: {
    '--bg-ground': '#141413',
    '--bg-surface': '#1C1C1B',
    '--bg-well': '#242422',
    '--bg-hover': '#262624',
    '--ink-primary': '#F2F1EC',
    '--ink-secondary': '#9E9C95',
    '--ink-muted': '#76746E',
    '--ink-inverse': '#141413',
    '--line': '#2E2E2B',
    '--line-strong': '#42423D',
    '--signal-orange': '#F06424',
    '--signal-orange-hover': '#FF7538',
    '--signal-emerald': '#34B382',
    '--signal-amber': '#E09B2D',
    '--signal-slate': '#78766F',
    '--signal-danger': '#F04438',
    '--backdrop': 'rgba(0, 0, 0, 0.58)',
  },
};

await writeFile(
  new URL('./import.json', import.meta.url),
  `${JSON.stringify({ document, roleMap, source }, null, 2)}\n`,
);
console.log('Wrote graphical/install/import.json');
