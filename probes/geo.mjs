// Geographic area named by Microsoft in an incident ("Scope of impact", or the title when the scope section is silent).
// The result is published with the issue: key, Polish name shown in the portal and in mail, and a box [west, south, east, north]
// used to mark the area on the globe and the map. A new area is added here only; the portal reads everything from the data.
// English names of the same areas for the portal's translation layer are in dev/i18n/hand.txt.

const A = (k, n, b, re, cs = false, shape = {}) => ({ k, n, b, re, cs, ...shape });

// Outlines [longitude, latitude] for areas where a plain box would take in a neighbouring country (the data centres of Toronto and
// Quebec lie south of the 49th parallel). "p" is the outline of the area itself; "c" limits a box to the country it belongs to.
const USA = [[-124.7, 48.4], [-123, 49], [-95.2, 49], [-89.5, 48], [-84.8, 46.5], [-82.5, 45.3], [-82.4, 43], [-83.1, 42], [-79, 42.5], [-79, 43.3], [-76.5, 43.6], [-75, 45], [-71.5, 45], [-69.2, 47.4], [-67, 45],
  [-70, 41.5], [-74, 40.5], [-75.5, 35.2], [-81, 31], [-80, 25.2], [-82, 26], [-84, 30], [-90, 29], [-97, 26], [-99.5, 27.5], [-101.5, 29.8], [-104.5, 29.5], [-106.5, 31.8], [-111, 31.3], [-114.8, 32.5], [-117.1, 32.5], [-120.6, 34.5], [-124.4, 40.4]];
const USA_NORTH = [[-124.7, 48.4], [-123, 49], [-95.2, 49], [-89.5, 48], [-84.8, 46.5], [-82.5, 45.3], [-82.4, 43], [-83.1, 42], [-79, 42.5], [-79, 43.3], [-76.5, 43.6], [-75, 45], [-71.5, 45], [-69.2, 47.4], [-67, 45], [-70, 41.5], [-74, 41], [-124.2, 41]];
const CANADA = [[-141, 69], [-141, 60], [-130, 54.5], [-123.3, 48.3], [-123, 49], [-95.2, 49], [-89.5, 48], [-84.8, 46.5], [-82.5, 45.3], [-82.4, 43], [-83.1, 42], [-79, 42.5], [-79, 43.3], [-76.5, 43.6], [-75, 45], [-71.5, 45], [-69.2, 47.4], [-67, 45],
  [-66, 43.5], [-52.5, 46.5], [-55, 53], [-61, 60], [-65, 69]];

// Order matters: longer and more specific phrases first; a matched phrase is removed from the text before the next test.
// The abbreviation is matched in capitals only, so that the pronoun "us" is never read as a country.
const US = '(?:[Uu]nited [Ss]tates(?: of America)?|U\\.?S\\.?A?\\.?)';
export const AREAS = [
  A('us-north', 'Stany Zjednoczone – część północna', [-125, 41, -67, 49.5], `[Nn]orth(?:ern)?(?: part of the| region of the)? ${US}(?![A-Za-z])`, true, { p: USA_NORTH }),
  A('us-south', 'Stany Zjednoczone – część południowa', [-120, 25, -75, 36.5], `[Ss]outh(?:ern)?(?: part of the| region of the)? ${US}(?![A-Za-z])`, true, { c: USA }),
  A('us-east', 'Stany Zjednoczone – część wschodnia', [-90, 25, -67, 47.5], `[Ee]ast(?:ern)?(?: part of the| region of the)? ${US}(?![A-Za-z])`, true, { c: USA }),
  A('us-west', 'Stany Zjednoczone – część zachodnia', [-125, 32, -104, 49], `[Ww]est(?:ern)?(?: part of the| region of the)? ${US}(?![A-Za-z])`, true, { c: USA }),
  A('us-central', 'Stany Zjednoczone – część środkowa', [-104, 29, -87, 49], `[Cc]entral(?: part of the| region of the)? ${US}(?![A-Za-z])`, true, { c: USA }),
  A('north-america', 'Ameryka Północna', [-130, 15, -55, 62], 'north america|\\bnam\\b|\\bnoam\\b'),
  A('south-america', 'Ameryka Południowa', [-82, -56, -34, 13], 'south america|latin america|\\blatam\\b'),
  A('us', 'Stany Zjednoczone', [-125, 24.5, -67, 49.5], `\\b${US}(?![A-Za-z])`, true, { p: USA }),
  A('canada', 'Kanada', [-141, 42, -52, 69], '\\bcanada\\b', false, { p: CANADA }),
  A('mexico', 'Meksyk', [-117, 14.5, -86.5, 32.7], '\\bmexico\\b'),
  A('brazil', 'Brazylia', [-74, -34, -34, 5], '\\bbrazil\\b'),
  A('chile', 'Chile', [-76, -56, -66, -17.5], '\\bchile\\b'),
  A('emea', 'Europa, Bliski Wschód i Afryka', [-18, -35, 60, 71], '\\bemea\\b|europe,? (?:the )?middle east,? and africa'),
  A('europe-west', 'Europa Zachodnia', [-11, 42, 15, 54.5], 'west(?:ern)? europe'),
  A('europe-north', 'Europa Północna', [-11, 51, 32, 71], 'north(?:ern)? europe'),
  A('europe', 'Europa', [-11, 35, 40, 71], '\\beurope(?:an union)?\\b|\\beu\\b'),
  A('uk', 'Wielka Brytania', [-8.5, 49.8, 2, 59], 'united kingdom|great britain|\\bu\\.?k\\.?(?![a-z])'),
  A('ireland', 'Irlandia', [-10.6, 51.3, -5.9, 55.5], '\\bireland\\b'),
  A('germany', 'Niemcy', [5.8, 47.6, 15.1, 55.1], '\\bgermany\\b'),
  A('france', 'Francja', [-5, 42.3, 8.3, 51.1], '\\bfrance\\b'),
  A('netherlands', 'Holandia', [3.3, 50.7, 7.3, 53.6], '\\bnetherlands\\b'),
  A('switzerland', 'Szwajcaria', [5.9, 45.8, 10.5, 47.9], '\\bswitzerland\\b'),
  A('italy', 'Włochy', [6.6, 36.6, 18.6, 47.1], '\\bitaly\\b'),
  A('spain', 'Hiszpania', [-9.4, 36, 3.4, 43.8], '\\bspain\\b'),
  A('poland', 'Polska', [14.1, 49, 24.2, 54.9], '\\bpoland\\b'),
  A('norway', 'Norwegia', [4.5, 57.9, 31.2, 71.2], '\\bnorway\\b'),
  A('sweden', 'Szwecja', [11, 55.3, 24.2, 69.1], '\\bsweden\\b'),
  A('middle-east', 'Bliski Wschód', [34, 12, 60, 38], 'middle east'),
  A('uae', 'Zjednoczone Emiraty Arabskie', [51, 22.5, 56.5, 26.2], 'united arab emirates|\\bu\\.?a\\.?e\\.?(?![a-z])'),
  A('qatar', 'Katar', [50.7, 24.4, 51.7, 26.2], '\\bqatar\\b'),
  A('israel', 'Izrael', [34.2, 29.4, 35.9, 33.4], '\\bisrael\\b'),
  A('south-africa', 'Republika Południowej Afryki', [16, -35, 33, -22], 'south africa'),
  A('africa', 'Afryka', [-18, -35, 52, 37], '\\bafrica\\b'),
  A('asia-pacific', 'Azja i Pacyfik', [60, -47, 160, 55], 'asia[ -]pacific|\\bapac\\b'),
  A('southeast-asia', 'Azja Południowo-Wschodnia', [92, -11, 141, 23], 'south[ -]?east asia'),
  A('east-asia', 'Azja Wschodnia', [100, 20, 146, 46], 'east asia'),
  A('india', 'Indie', [68, 7, 97, 35.5], '\\bindia\\b'),
  A('japan', 'Japonia', [129, 31, 146, 45.6], '\\bjapan\\b'),
  A('korea', 'Korea Południowa', [125, 33, 130, 39], '(?:south )?korea\\b'),
  A('china', 'Chiny', [73, 18, 135, 53], '\\bchina\\b'),
  A('singapore', 'Singapur', [103.5, 1.1, 104.1, 1.5], '\\bsingapore\\b'),
  A('indonesia', 'Indonezja', [95, -11, 141, 6], '\\bindonesia\\b'),
  A('australia', 'Australia', [113, -44, 154, -10], '\\baustralia\\b'),
  A('new-zealand', 'Nowa Zelandia', [166, -47.5, 179, -34], 'new zealand'),
  A('asia', 'Azja', [60, -11, 150, 55], '\\basia\\b'),
].map((a) => ({ ...a, re: new RegExp(a.re, a.cs ? '' : 'i') }));

const MAX_AREAS = 4;

// Areas named in one text, in the order of the table above. A phrase counts once: "Northern United States" is not also "United States".
export function areasIn(text) {
  let t = ` ${String(text || '').replace(/\s+/g, ' ')} `;
  const out = [];
  for (const a of AREAS) {
    const m = a.re.exec(t);
    if (!m) continue;
    out.push({ k: a.k, n: a.n, b: a.b, ...(a.p ? { p: a.p } : {}), ...(a.c ? { c: a.c } : {}) });
    t = t.replace(new RegExp(a.re.source, a.cs ? 'g' : 'gi'), ' ~ ');
    if (out.length >= MAX_AREAS) break;
  }
  return out;
}

// Area of one issue: the scope section decides; the title is read only when the scope section names no area.
export function geoScope(scope, title) {
  const fromScope = areasIn(scope);
  return fromScope.length ? fromScope : areasIn(title);
}

// Polish text for mail and logs: "Stany Zjednoczone – część północna; Kanada".
export const geoText = (geo) => (Array.isArray(geo) ? geo.map((g) => g.n).filter(Boolean).join('; ') : '');
