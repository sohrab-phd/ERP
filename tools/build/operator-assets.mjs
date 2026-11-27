import { copyFile, writeFile } from 'node:fs/promises';
import { JALALI_LEAP_YEARS } from '../../apps/backend/dist/src/modules/procurement/inbound-values.js';

const names = [
  'index.html',
  'styles.css',
  'jalali-picker.css',
  'vazirmatn.woff2',
  'vazirmatn-OFL.txt',
];
for (const name of names) {
  await copyFile(
    new URL('../../apps/backend/src/operator/' + name, import.meta.url),
    new URL('../../apps/backend/dist/src/operator/' + name, import.meta.url),
  );
}
await writeFile(
  new URL('../../apps/backend/dist/src/operator/jalali-profile.js', import.meta.url),
  `export const JALALI_LEAP_YEARS = Object.freeze(${JSON.stringify(JALALI_LEAP_YEARS)});\n`,
);
