// Refreshes src/lib/hijri-months.json from JAKIM's e-Solat service.
//
//   node scripts/update-hijri.mjs 2026 2027
//
// Run it when JAKIM publishes a new year or corrects one, then rebuild. Years
// not named are kept as they are.
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('../src/lib/hijri-months.json', import.meta.url);
const SOURCE = 'https://www.e-solat.gov.my/index.php?r=esolatApi/takwimsolat&period=duration&zone=WLY01';
const MONTHS = ['jan', 'feb', 'mac', 'apr', 'mei', 'jun', 'jul', 'ogos', 'sep', 'okt', 'nov', 'dis'];
const ENGLISH = { mar: 2, may: 4, aug: 7, oct: 9, dec: 11 };

function isoDate(text) {
  const [day, name, year] = text.split('-');
  const key = name.toLowerCase();
  const month = MONTHS.includes(key) ? MONTHS.indexOf(key) : ENGLISH[key];
  if (month === undefined) throw new Error(`Unknown month in "${text}"`);
  return `${year}-${String(month + 1).padStart(2, '0')}-${day}`;
}

const years = process.argv.slice(2);
if (!years.length || !years.every((y) => /^20\d\d$/.test(y))) {
  console.error('Name the years to fetch, for example: node scripts/update-hijri.mjs 2026 2027');
  process.exit(1);
}

const months = JSON.parse(readFileSync(FILE, 'utf8'));
for (const year of years) {
  const response = await fetch(SOURCE, {
    method: 'POST',
    body: new URLSearchParams({ datestart: `${year}-01-01`, dateend: `${year}-12-31` }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`${year}: e-Solat answered ${response.status}`);
  const days = (await response.json()).prayerTime ?? [];
  if (days.length < 365) throw new Error(`${year}: expected a full year, got ${days.length} days`);
  for (const key of Object.keys(months)) if (months[key].startsWith(year)) delete months[key];
  for (const { hijri, date } of days) {
    if (hijri.endsWith('-01')) months[hijri.slice(0, 7)] = isoDate(date);
  }
}

const sorted = Object.entries(months).sort(([a], [b]) => a.localeCompare(b));
sorted.slice(1).forEach(([key, start], i) => {
  const length = (Date.parse(start) - Date.parse(sorted[i][1])) / 86_400_000;
  if (length !== 29 && length !== 30) throw new Error(`${sorted[i][0]} would last ${length} days before ${key}`);
});
writeFileSync(FILE, `${JSON.stringify(Object.fromEntries(sorted), null, 2)}\n`);
console.log(`${sorted.length} months, ${sorted[0][0]} to ${sorted.at(-1)[0]}`);
