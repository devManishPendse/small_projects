// DEMO MODE extraction.
//
// There is no OCR available offline, so demo mode does NOT read the pixels. Instead it picks one of six
// realistic fixture receipts, deterministically:
//   1. the SHA-256 of the image bytes matches one of the bundled sample images (docs/samples/*.png)
//   2. the file name mentions a fixture ("receipt-gas.png", "my_pharmacy_scan.jpg", ...)
//   3. otherwise the first bytes of the SHA-256 digest choose a fixture (same image -> same result)
// The bundled sample images were drawn to match their fixture exactly, so "Try a sample receipt" is coherent.
// Every demo result is labelled "Demo extraction (sample data)" in the API and the UI.
import crypto from 'node:crypto';

/** Fixture data. `printedTotal` is what is drawn on the sample image (used by the image generator + tests). */
export const FIXTURES = [
  {
    id: 'grocery',
    merchant: 'Green Basket Market',
    date: '2026-11-22',
    currency: 'USD',
    payment_method: 'Mastercard ••5543',
    category: 'Groceries',
    items: [
      { description: 'Organic Bananas (lb)', quantity: 1.42, unit_price: 0.69, total: 0.98 },
      { description: 'Whole Milk 1 gal', quantity: 1, unit_price: 4.29, total: 4.29 },
      { description: 'Sourdough Loaf', quantity: 1, unit_price: 5.49, total: 5.49 },
      { description: 'Free-Range Eggs (dozen)', quantity: 2, unit_price: 4.79, total: 9.58 },
      { description: 'Baby Spinach 5 oz', quantity: 1, unit_price: 3.99, total: 3.99 },
      { description: 'Roma Tomatoes (lb)', quantity: 2.1, unit_price: 1.99, total: 4.18 },
      { description: 'Greek Yogurt Cup', quantity: 4, unit_price: 1.25, total: 5.0 },
      { description: 'Chicken Breast (lb)', quantity: 1.86, unit_price: 6.49, total: 12.07 },
      { description: 'Olive Oil 500 ml', quantity: 1, unit_price: 9.99, total: 9.99 },
    ],
    tax: 1.68,
    tip: 0,
    total: 57.25,
    confidence: 0.96,
    notes: '',
  },
  {
    id: 'cafe',
    merchant: 'Corner Brew Café',
    date: '2026-11-26',
    currency: 'USD',
    payment_method: 'Visa ••1190',
    category: 'Dining',
    items: [
      { description: 'Oat Milk Latte 12 oz', quantity: 2, unit_price: 5.25, total: 10.5 },
      { description: 'Almond Croissant', quantity: 1, unit_price: 4.5, total: 4.5 },
      { description: 'Blueberry Muffin', quantity: 1, unit_price: 3.75, total: 3.75 },
    ],
    tax: 1.59,
    tip: 3.0,
    total: 23.34,
    confidence: 0.94,
    notes: '',
  },
  {
    id: 'gas',
    merchant: 'Northway Fuel & Go',
    date: '2026-11-19',
    currency: 'USD',
    payment_method: 'Visa ••4821',
    category: 'Transport',
    items: [
      { description: 'Regular Unleaded 11.482 gal', quantity: 11.482, unit_price: 3.459, total: 39.72 },
      { description: 'Sparkling Water 20 oz', quantity: 1, unit_price: 1.89, total: 1.89 },
    ],
    tax: 0.13,
    tip: 0,
    total: 41.74,
    confidence: 0.93,
    notes: '',
  },
  {
    id: 'pharmacy',
    merchant: 'Wellspring Pharmacy',
    date: '2026-10-14',
    currency: 'USD',
    payment_method: 'Debit ••7302',
    category: 'Health',
    items: [
      { description: 'Ibuprofen 200 mg 100 ct', quantity: 1, unit_price: 11.99, total: 11.99 },
      { description: 'Vitamin D3 2000 IU', quantity: 1, unit_price: 14.49, total: 14.49 },
      { description: 'Allergy Relief 24 hr', quantity: 1, unit_price: 18.99, total: 18.99 },
      { description: 'Hand Sanitizer 2 oz', quantity: 2, unit_price: 2.49, total: 4.98 },
      { description: 'Rx Copay - Amoxicillin', quantity: 1, unit_price: 10.0, total: 10.0 },
    ],
    tax: 3.03,
    tip: 0,
    total: 63.48,
    confidence: 0.91,
    notes: '',
  },
  {
    id: 'restaurant',
    merchant: 'Olive & Ember Trattoria',
    date: '2026-10-18',
    currency: 'USD',
    payment_method: 'Amex ••3009',
    category: 'Dining',
    items: [
      { description: 'Burrata & Heirloom Tomato', quantity: 1, unit_price: 14.0, total: 14.0 },
      { description: 'Wild Mushroom Risotto', quantity: 1, unit_price: 22.0, total: 22.0 },
      { description: 'Margherita Pizza', quantity: 1, unit_price: 17.5, total: 17.5 },
      { description: 'Tagliatelle Bolognese', quantity: 1, unit_price: 21.0, total: 21.0 },
      { description: 'Tiramisu', quantity: 2, unit_price: 9.0, total: 18.0 },
      { description: 'Sparkling Water 750 ml', quantity: 1, unit_price: 6.5, total: 6.5 },
      { description: 'Pinot Noir (glass)', quantity: 2, unit_price: 13.0, total: 26.0 },
    ],
    tax: 11.09,
    tip: 25.0,
    total: 161.09,
    confidence: 0.95,
    notes: '',
  },
  {
    id: 'hardware',
    merchant: 'Bolt & Board Hardware',
    date: '2026-10-03',
    currency: 'USD',
    payment_method: 'Visa ••6618',
    category: 'Shopping',
    items: [
      { description: 'Drill Bit Set 29 pc', quantity: 1, unit_price: 24.99, total: 24.99 },
      { description: 'Wood Screws #8 x 2in (box)', quantity: 3, unit_price: 6.49, total: 19.47 },
      { description: 'Interior Paint Eggshell 1 gal', quantity: 1, unit_price: 38.99, total: 38.99 },
      { description: 'Paint Roller Kit', quantity: 1, unit_price: 12.49, total: 12.49 },
      { description: "Painter's Tape", quantity: 2, unit_price: 5.79, total: 11.58 },
      { description: 'LED Bulbs 4-pack', quantity: 1, unit_price: 9.99, total: 9.99 },
    ],
    tax: 8.52,
    tip: 0,
    // The receipt prints 126.03. This fixture deliberately "misreads" the 6 as an 8, the classic OCR slip,
    // so first-time visitors can see the validation badge and the one-click fix in action.
    total: 128.03,
    printedTotal: 126.03,
    confidence: 0.78,
    notes: 'Low confidence: the total may be misread. Check it against the photo.',
  },
];

/** Which file name keywords select which fixture. */
const NAME_HINTS = FIXTURES.map((f) => [f.id, new RegExp(`(^|[^a-z])${f.id}([^a-z]|$)`, 'i')]);

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest();

/**
 * Choose the fixture for an image.
 * @param {{filename?: string, bytes: Buffer, sampleDigests?: Map<string,string>}} input
 * @returns {{fixture: object, reason: 'sample-image'|'filename'|'hash'}}
 */
export function pickFixture({ filename = '', bytes, sampleDigests }) {
  const digest = sha256(bytes);
  const hex = digest.toString('hex');
  const known = sampleDigests?.get(hex);
  if (known) return { fixture: FIXTURES.find((f) => f.id === known), reason: 'sample-image' };

  const base = String(filename).toLowerCase();
  const byName = NAME_HINTS.find(([, re]) => re.test(base));
  if (byName) return { fixture: FIXTURES.find((f) => f.id === byName[0]), reason: 'filename' };

  return { fixture: FIXTURES[digest.readUInt32BE(0) % FIXTURES.length], reason: 'hash' };
}

export const DEMO_LABEL = 'Demo extraction (sample data)';

/** Produce a raw (not yet normalised) extraction for the chosen fixture. Deep-copied so callers can't mutate fixtures. */
export function demoExtract(input) {
  const { fixture, reason } = pickFixture(input);
  const { id, printedTotal, ...data } = fixture;
  return { raw: structuredClone(data), fixtureId: id, reason };
}
