import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QRCodeSVG } from 'qrcode.react';
import { getDonationDestination, normalizeDonationUrl } from '../src/utils/donation.js';

const pack = 'https://example.org/give?campaign=quiz&ref=a%2Fb#amount';
const platform = 'https://support.example.org/';

test('donation URLs require absolute, credential-free HTTPS and preserve payment parameters', () => {
    assert.equal(normalizeDonationUrl('  ' + pack + '  '), pack);
    assert.equal(normalizeDonationUrl('HTTPS://SUPPORT.EXAMPLE.ORG'), platform);
    for (const value of [null, undefined, 42, {}, '', '  ', '/give', '//host', 'https:///gift',
        'javascript:alert(1)', 'data:text/plain,x', 'http://host', 'https://me:secret@host',
        'https://example.org/te\nst', 'https://bad\\host/', 'https://host/\u0000']) {
        assert.equal(normalizeDonationUrl(value), null);
    }
});

test('results choose one recipient, preferring the frozen pack URL', () => {
    for (const fallback of [null, platform, 'invalid']) {
        assert.deepEqual(getDonationDestination(pack, fallback), { href: pack, label: 'packDonation' });
    }
    for (const missing of [undefined, '', 'invalid']) {
        assert.deepEqual(getDonationDestination(missing, platform), { href: platform, label: 'supportPlatform' });
        assert.equal(getDonationDestination(missing, missing), null);
    }
});

test('the local SVG encoder handles both destinations and the maximum URL length', () => {
    const longest = pack.padEnd(2048, 'a');
    assert.equal(normalizeDonationUrl(longest + 'a'), null);
    for (const value of [pack, platform, longest]) {
        assert.equal(normalizeDonationUrl(value), value);
        const svg = renderToStaticMarkup(createElement(QRCodeSVG, { value, marginSize: 4 }));
        assert.match(svg, /<svg .*<path/);
        assert.doesNotMatch(svg, /<image/);
    }
});
