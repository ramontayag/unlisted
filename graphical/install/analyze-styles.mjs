import { analyzeAppStyles } from '@graphical/editor/analyze-styles';
import { writeFile } from 'node:fs/promises';

const inventory = await analyzeAppStyles({
  root: process.cwd(),
  roots: ['src'],
  appName: 'Unlisted',
  classify({ path, property, value }) {
    if (path.includes('__tests__')) {
      return { preserve: true };
    }
    // Preserve optical QR code colors so codes stay scannable in both modes
    if (path.endsWith('src/sharing/qr.ts')) {
      return { preserve: true };
    }
    if (
      path.endsWith('src/styles/app.css') &&
      property === 'background' &&
      typeof value === 'string' &&
      value.trim().toLowerCase() === '#ffffff'
    ) {
      return { preserve: true };
    }
    return {};
  },
});

await writeFile(
  new URL('./style-inventory.json', import.meta.url),
  JSON.stringify(inventory, null, 2),
);
console.log('Wrote graphical/install/style-inventory.json');
