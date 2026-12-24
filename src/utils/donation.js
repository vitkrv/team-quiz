export function normalizeDonationUrl(value) {
    if (typeof value !== 'string') return null;
    const raw = value.trim();
    if (!/^https:\/\/[^/?#]/i.test(raw) || /[\s\\\p{Cc}]/u.test(raw)) return null;
    try {
        const url = new URL(raw);
        if (!url.hostname || url.username || url.password || url.href.length > 2048) return null;
        return url.href;
    } catch {
        return null;
    }
}

export function getDonationDestination(packUrl, platformUrl) {
    const pack = normalizeDonationUrl(packUrl);
    if (pack) return { href: pack, label: 'packDonation' };
    const platform = normalizeDonationUrl(platformUrl);
    return platform ? { href: platform, label: 'supportPlatform' } : null;
}
