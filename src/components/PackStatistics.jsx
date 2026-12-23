import { ArrowRight, Heart, Play, Trophy } from 'lucide-react';
import { useGameStats } from '../hooks/usePackStats';
import { useLanguage } from '../useLanguage';

function formatPackScore(score) {
    return score.toLocaleString('en-US').replaceAll(',', '\u00a0');
}

export function StatsRetry({ retry }) {
    const { t } = useLanguage();
    return <p className="my-2 text-sm text-amber-200" role="status">
        {t('statsUnavailable')}{' '}
        <button type="button" className="font-bold underline underline-offset-4" onClick={retry}>{t('gameDataRetry')}</button>
    </p>;
}

export function PackNumbers({ data, variant = 'card' }) {
    const { t } = useLanguage();
    if (!data) return null;
    const spacing = variant === 'preview' ? 'mt-3 border-t border-slate-700 pt-3' : 'mb-3 mt-1';
    return <div className={spacing + ' flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold'}>
        {variant !== 'lobby' && <>
            <span className="inline-flex items-center gap-1.5 text-slate-300">
                <Play size={14} aria-hidden /> {t('statsPlays', { count: data.plays })}
            </span>
            {data.likes > 0 && <span className="inline-flex items-center gap-1.5 text-rose-300">
                <Heart size={14} aria-hidden /> {t('statsLikes', { count: data.likes })}
            </span>}
        </>}
        <span className="inline-flex w-full min-w-0 items-center gap-1.5 text-slate-300">
            <Trophy className="shrink-0 text-amber-300" size={15} aria-hidden />
            {data.record ? <span className="min-w-0 break-words">
                {t('packRecord')} · {t('scorePts', { score: formatPackScore(data.record.score) })}
                {variant === 'preview' && data.record.name && <> · <bdi>{data.record.name}</bdi></>}
            </span> : t('noPackRecord')}
        </span>
    </div>;
}

export function LobbyRecord({ gameId }) {
    const stats = useGameStats(gameId, 'lobby');
    if (stats.failed) return <StatsRetry retry={stats.retry} />;
    return stats.data && Object.hasOwn(stats.data, 'record')
        ? <div className="mx-auto mt-3 w-fit"><PackNumbers data={stats.data} variant="lobby" /></div> : null;
}

export function ResultStatistics({ gameId, packId, mode, confirmed, live }) {
    const { t } = useLanguage();
    const stats = useGameStats(gameId, mode, packId, confirmed);
    if (mode === 'record') {
        return stats.data?.record ? <div className="mb-6 w-full max-w-2xl">
            <RecordPanel record={stats.data.record} live={live} />
        </div> : null;
    }
    if (!stats.enabled || stats.data?.eligible === false) return null;
    return <div className="mb-6 flex min-h-[9.25rem] w-full max-w-2xl flex-col items-center justify-center gap-4">
        {stats.failed ? <StatsRetry retry={stats.retry} /> : !stats.data?.eligible ? (
            <p role="status" className="text-sm text-slate-300 theme-muted">
                {t('statsProcessing')}{' '}
                {stats.pending && <button type="button" className="font-bold underline" onClick={stats.retry}>{t('gameDataRetry')}</button>}
            </p>
        ) : <ResultActions stats={stats} live={live} />}
    </div>;
}

function RecordPanel({ record, live }) {
    const { t } = useLanguage();
    return <div role="status" className={'w-full rounded-xl border border-amber-400/50 bg-amber-400/10 p-4 text-center text-amber-200 theme-accent ' + (live ? 'rush-record' : '')}>
        <p className="text-sm font-black uppercase tracking-widest">{t(record.previousScore == null ? 'firstRecord' : 'newRecord')}</p>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-3 text-xl font-bold tabular-nums">
            {record.previousScore != null && <><span className="opacity-75">{formatPackScore(record.previousScore)}</span><ArrowRight aria-hidden /></>}
            <Trophy aria-hidden /> {t('scorePts', { score: formatPackScore(record.score) })}
        </div>
    </div>;
}

function ResultActions({ stats, live }) {
    const { t } = useLanguage();
    const { record, liked } = stats.data;
    return <>
        {record && <RecordPanel record={record} live={live} />}
        <button type="button" aria-pressed={liked} disabled={stats.saving} onClick={stats.toggle}
            className="inline-flex items-center gap-2 rounded-full border border-rose-300/40 bg-rose-400/10 px-5 py-2.5 font-bold text-rose-200 disabled:opacity-60 hover:bg-rose-400/20">
            <span className={stats.burst ? 'rush-heart' : ''}>
                <Heart aria-hidden size={20} fill={liked ? 'currentColor' : 'none'} />
            </span>
            {t(liked ? 'likedPack' : 'likePack')}
        </button>
        {stats.error && <p className="text-sm text-amber-200" role="alert">{t('likeFailed')}</p>}
    </>;
}
