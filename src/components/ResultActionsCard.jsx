import { useState } from 'react';
import { ExternalLink, QrCode } from 'lucide-react';
import { useLanguage } from '../useLanguage';
import DonationQr from './DonationQr';
import { useGameStats } from '../hooks/usePackStats';
import { PackLike, RecordPanel } from './PackStatistics';

export default function ResultActionsCard({ gameId, packId, mode, confirmed, live, donation }) {
    const stats = useGameStats(gameId, mode, packId, confirmed);
    const record = stats.data?.record;
    const showLike = stats.enabled && mode !== 'record' && stats.data?.eligible !== false;
    return <>
        {record && <div className="mb-6 w-full max-w-2xl">
            <RecordPanel record={record} live={live} />
        </div>}
        {(showLike || donation) && (
            <section className="mb-6 w-full max-w-sm rounded-2xl border border-slate-700 theme-border bg-slate-800 theme-surface p-4 text-center text-white theme-text">
                {showLike && <div className="flex min-h-[5rem] flex-col items-center justify-center gap-2">
                    <PackLike stats={stats} />
                </div>}
                {showLike && donation && <hr className="my-4 border-slate-700 theme-border" />}
                {donation && <DonationActions key={donation.href} {...donation} />}
            </section>
        )}
    </>;
}

function DonationActions({ href, label }) {
    const { t } = useLanguage();
    const [expanded, setExpanded] = useState(false);
    return (
        <>
            <h3 className="font-bold">{t(label)}</h3>
            <p className="mt-1 break-all text-sm text-slate-400 theme-muted" dir="ltr">{new URL(href).hostname}</p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-sm font-bold">
                <a href={href} target="_blank" rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full bg-blue-600 theme-primary px-4 py-3 text-white hover:brightness-110">
                    {t('donate')} <ExternalLink size={16} aria-hidden />
                </a>
                <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}
                    className="inline-flex items-center gap-2 rounded-full border border-slate-500 theme-border px-4 py-3 hover:bg-white/10">
                    <QrCode size={16} aria-hidden /> {t(expanded ? 'hideDonationQr' : 'showDonationQr')}
                </button>
            </div>
            {expanded && <DonationQr href={href} label={label} />}
        </>
    );
}
