import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  organization,
  localBusiness,
  breadcrumbList,
  service,
  offer,
  event,
  webSite,
  serializeJsonLd,
  ORGANIZATION_ID,
  BUSINESS_ID,
} from '../src/lib/seo.ts';
import { CONTACT_TELEPHONE, CONTACT_EMAIL } from '../src/lib/contact.ts';
import { firm } from '../src/lib/firm.js';

const read = (p) => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), 'utf8');

const PLACE = { name: 'Sala de exemplu', address: { streetAddress: 'Str. Exemplu 1', addressLocality: 'Oraș Exemplu', addressCountry: 'RO' } };
const EV = { name: 'Eveniment de exemplu', startDate: '2026-12-31T20:00:00+02:00', location: PLACE };

test('@id stabili', () => {
  assert.equal(ORGANIZATION_ID, 'https://ai17hub.ro/#organization');
  assert.equal(BUSINESS_ID, 'https://ai17hub.ro/#business');
  assert.equal(organization()['@id'], ORGANIZATION_ID);
  assert.equal(localBusiness('ro', { enEnabled: true })['@id'], BUSINESS_ID);
  assert.equal(localBusiness('en', { enEnabled: true })['@id'], BUSINESS_ID);
});

test('organization: operatorul juridic din firm.js', () => {
  const o = organization();
  assert.equal(o['@type'], 'Organization');
  assert.equal(o.name, firm('FIRMA_DENUMIRE'));
  assert.equal(o.vatID, firm('FIRMA_CUI'));
  assert.equal(o.address.streetAddress, firm('FIRMA_SEDIU'));
  assert.equal(organization('en').address.streetAddress, firm('FIRMA_SEDIU', 'en'));
});

test('localBusiness: telefon și email din config, parentOrganization, fără @id cu EN închis', () => {
  const ro = localBusiness('ro', { enEnabled: false });
  assert.equal(ro['@type'], 'LocalBusiness');
  assert.equal(ro['@id'], undefined);
  assert.equal(ro.knowsLanguage, 'ro');
  assert.equal(ro.telephone, CONTACT_TELEPHONE);
  assert.equal(ro.email, CONTACT_EMAIL);
  assert.deepEqual(ro.parentOrganization, { '@type': 'Organization', name: firm('FIRMA_DENUMIRE') });
  assert.equal(ro.url, 'https://ai17hub.ro/');
  const en = localBusiness('en', { enEnabled: true });
  assert.equal(en.url, 'https://ai17hub.ro/en/');
  assert.deepEqual(en.knowsLanguage, ['ro', 'en']);
  assert.deepEqual(Object.keys(en), Object.keys(localBusiness('ro', { enEnabled: true })));
});

test('layout-ul nu scrie telefonul și emailul de mână', () => {
  const layout = read('src/layouts/BaseLayout.astro');
  assert.ok(!layout.includes('+40 746'), 'telefon scris în layout');
  assert.ok(!layout.includes('office@ai17hub.ro'), 'email scris în layout');
  assert.ok(layout.includes('localBusiness('), 'layout-ul folosește seo.ts');
});

test('breadcrumbList: poziții de la 1, respinge lista goală', () => {
  const b = breadcrumbList([
    { name: 'Acasă', url: 'https://ai17hub.ro/' },
    { name: 'Pagină', url: 'https://ai17hub.ro/pagina/' },
  ]);
  assert.equal(b['@type'], 'BreadcrumbList');
  assert.deepEqual(b.itemListElement.map((i) => i.position), [1, 2]);
  assert.equal(b.itemListElement[1].item, 'https://ai17hub.ro/pagina/');
  assert.throws(() => breadcrumbList([]), /goală/);
  assert.throws(() => breadcrumbList([{ name: '', url: 'https://ai17hub.ro/' }]), /gol/);
});

test('offer: UnitPriceSpecification lunar, fără TVA', () => {
  const o = offer({ name: 'Pachet de exemplu', price: 100 });
  const spec = o.priceSpecification;
  assert.equal(o['@type'], 'Offer');
  assert.equal(spec['@type'], 'UnitPriceSpecification');
  assert.equal(spec.price, 100);
  assert.equal(spec.priceCurrency, 'EUR');
  assert.equal(spec.valueAddedTaxIncluded, false);
  assert.equal(spec.unitCode, undefined, 'unitCode doar pe referenceQuantity');
  assert.deepEqual(spec.referenceQuantity, { '@type': 'QuantitativeValue', value: 1, unitCode: 'MON', unitText: 'month' });
  assert.throws(() => offer({ price: -1 }), /preț/);
  assert.throws(() => offer({ price: Number.NaN }), /preț/);
  assert.throws(() => offer({ price: 1, currency: 'euro' }), /moned/);
});

test('service: furnizor prin @id, oferte atașate', () => {
  const s = service({ name: 'Serviciu de exemplu', description: 'Descriere', id: 'https://ai17hub.ro/x/#service', offers: [offer({ price: 50 })] });
  assert.equal(s['@type'], 'Service');
  assert.equal(s['@id'], 'https://ai17hub.ro/x/#service');
  assert.deepEqual(s.provider, { '@id': BUSINESS_ID });
  assert.equal(s.offers.length, 1);
  assert.equal(s.offers[0].priceSpecification.valueAddedTaxIncluded, false);
  assert.throws(() => service({ name: ' ', description: 'x' }), /name/);
});

test('offer: unități (zi, oră, eveniment) și interval de preț', () => {
  const day = offer({ price: 30, unit: 'day' }).priceSpecification;
  assert.deepEqual(day.referenceQuantity, { '@type': 'QuantitativeValue', value: 1, unitCode: 'DAY', unitText: 'day' });
  const hour = offer({ price: 5, unit: 'hour' }).priceSpecification;
  assert.equal(hour.referenceQuantity.unitCode, 'HUR');
  const ev = offer({ price: 100, unit: 'event' }).priceSpecification;
  assert.equal(ev.referenceQuantity, undefined);
  assert.equal(ev.price, 100);
  const range = offer({ price: 950, priceMax: 1600 }).priceSpecification;
  assert.equal(range.minPrice, 950);
  assert.equal(range.maxPrice, 1600);
  assert.equal(range.price, undefined);
  assert.equal(offer({ price: 10 }).priceSpecification.minPrice, undefined);
  assert.throws(() => offer({ price: 10, priceMax: 5 }), /priceMax/);
  assert.throws(() => offer({ price: 10, unit: 'year' }), /unit/);
});

test('event: adresa se copiază explicit, fără chei străine', () => {
  const e = event({
    ...EV,
    location: {
      name: 'Sală',
      address: { streetAddress: 'Str. Exemplu 1', addressLocality: 'Oraș', postalCode: '000000', addressCountry: 'RO', '@type': 'VirtualLocation', url: 'https://exemplu.test' },
    },
  });
  assert.deepEqual(e.location.address, {
    '@type': 'PostalAddress',
    streetAddress: 'Str. Exemplu 1',
    addressLocality: 'Oraș',
    postalCode: '000000',
    addressCountry: 'RO',
  });
});

test('event: location cu doar url (fără @type) e un loc fizic legitim și păstrează url', () => {
  const e = event({ ...EV, location: { name: 'Sală', url: 'https://exemplu.test/sala', address: 'Str. Exemplu 1' } });
  assert.equal(e.location['@type'], 'Place');
  assert.equal(e.location.url, 'https://exemplu.test/sala');
});

test('event: ziua din lună există; 24:00 rămâne valid', () => {
  assert.throws(() => event({ ...EV, startDate: '2026-02-30T10:00:00Z' }), /ISO 8601/);
  assert.throws(() => event({ ...EV, startDate: '2026-04-31T10:00:00Z' }), /ISO 8601/);
  assert.throws(() => event({ ...EV, startDate: '2026-12-31T25:00:00Z' }), /ISO 8601/);
  assert.throws(() => event({ ...EV, startDate: '2026-12-31T24:30:00Z' }), /ISO 8601/);
  assert.equal(event({ ...EV, startDate: '2028-02-29T10:00:00Z' }).startDate, '2028-02-29T10:00:00Z');
  assert.throws(() => event({ ...EV, startDate: '2026-02-29T10:00:00Z' }), /ISO 8601/);
  assert.equal(event({ ...EV, startDate: '2026-12-31T24:00:00Z' }).startDate, '2026-12-31T24:00:00Z');
});

test('event: structură fizică obligatorie', () => {
  const e = event(EV);
  assert.equal(e['@type'], 'Event');
  assert.equal(e.name, EV.name);
  assert.equal(e.startDate, '2026-12-31T20:00:00+02:00');
  assert.equal(e.eventAttendanceMode, 'https://schema.org/OfflineEventAttendanceMode');
  assert.equal(e.location['@type'], 'Place');
  assert.equal(e.location.address['@type'], 'PostalAddress');
  assert.equal(e.location.address.streetAddress, 'Str. Exemplu 1');
  assert.equal(event({ ...EV, startDate: '2026-12-31T18:00:00Z' }).startDate, '2026-12-31T18:00:00Z');
  assert.equal(event({ ...EV, location: { name: 'Sală', address: 'Str. Exemplu 2' } }).location.address.streetAddress, 'Str. Exemplu 2');
});

test('event: respinge date invalide, name gol, location lipsă, online/mixt', () => {
  assert.throws(() => event({ ...EV, startDate: '2026-12-31T20:00:00' }), /fus orar/);
  assert.throws(() => event({ ...EV, startDate: '2026-12-31' }), /fus orar/);
  assert.throws(() => event({ ...EV, startDate: '2026-13-45T20:00:00Z' }), /ISO 8601/);
  assert.throws(() => event({ ...EV, endDate: '2026-12-31T19:00:00+02:00' }), /endDate/);
  assert.throws(() => event({ ...EV, name: '  ' }), /name/);
  assert.throws(() => event({ ...EV, name: undefined }), /name/);
  assert.throws(() => event({ ...EV, location: undefined }), /location/);
  assert.throws(() => event({ ...EV, location: { name: 'Sală' } }), /address/);
  assert.throws(() => event({ ...EV, eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode' }), /fizice/);
  assert.throws(() => event({ ...EV, eventAttendanceMode: 'https://schema.org/MixedEventAttendanceMode' }), /fizice/);
  assert.throws(() => event({ ...EV, location: { '@type': 'VirtualLocation', url: 'https://exemplu.test/live' } }), /fizic/);
});

test('webSite: limba paginii, editor prin @id', () => {
  const ro = webSite('ro');
  const en = webSite('en');
  assert.equal(ro['@type'], 'WebSite');
  assert.equal(ro.url, 'https://ai17hub.ro/');
  assert.equal(en.url, 'https://ai17hub.ro/en/');
  assert.equal(en.inLanguage, 'en');
  assert.notEqual(ro['@id'], en['@id']);
  assert.deepEqual(ro.publisher, { '@id': ORGANIZATION_ID });
});

test('serializeJsonLd: escape „<”, JSON valid la round-trip', () => {
  const out = serializeJsonLd({ a: '</script><b>' });
  assert.ok(!out.includes('<'));
  assert.ok(out.includes('\\u003c/script>'));
  assert.deepEqual(JSON.parse(out), { a: '</script><b>' });
});

// `Date.parse` rulează peste zile inexistente (30 februarie devine 2 martie); `checkDate` verifică și ziua din lună.
test('event: respinge zile calendaristice inexistente (2026-02-30)', () => {
  assert.throws(() => event({ ...EV, startDate: '2026-02-30T10:00:00Z' }), /ISO 8601/);
});

test('localBusiness: cheia award apare doar cu premii, fără duplicate de Organization', () => {
  assert.ok(!('award' in localBusiness('ro', { enEnabled: true })));
  assert.ok(!('award' in localBusiness('ro', { awards: [] })));
  const ld = localBusiness('en', { enEnabled: true, awards: ['Premiu de test (2026)'] });
  assert.deepEqual(ld.award, ['Premiu de test (2026)']);
  assert.equal(ld['@type'], 'LocalBusiness');
  assert.ok(!('award' in ld.parentOrganization));
});
