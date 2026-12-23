import { Check, X } from 'lucide-react';
import { useLayoutEffect, useState } from 'react';
import { useLanguage } from '../useLanguage';
import { SCORE_DURATION, scoreAt } from '../utils/gameMoments';

export function LeaderboardScore({ score, transition, confirmation, t }) {
    const [display, setDisplay] = useState(score);
    useLayoutEffect(() => {
        if (!transition) {
            if (confirmation !== 'waiting') setDisplay(score);
            return;
        }
        if (transition.reduced) {
            setDisplay(transition.to);
            return;
        }
        let frame;
        const tick = () => {
            const now = performance.now();
            setDisplay(scoreAt(transition, now));
            if (now < transition.start + SCORE_DURATION) frame = requestAnimationFrame(tick);
        };
        tick();
        return () => cancelAnimationFrame(frame);
    }, [score, transition, confirmation]);
    return <div className="font-mono text-sm tabular-nums text-yellow-400 theme-accent">
        {t('scorePts', { score: display })}
    </div>;
}

export function PersonalPoints({ transition }) {
    const { t } = useLanguage();
    const gain = transition.delta > 0;
    return <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center overflow-hidden [container-type:size]">
        <span role="status" className={'rush-personal rounded-full border px-7 py-3 text-3xl font-black tabular-nums shadow-xl md:px-10 md:py-4 md:text-5xl ' +
            (gain ? 'border-emerald-300 bg-emerald-950/95 text-emerald-300' : 'border-red-300 bg-red-950/95 text-red-300')}>
            {t('scorePts', { score: (gain ? '+' : '') + transition.delta })}
        </span>
    </div>;
}

export function PointsFlash({ change }) {
    const { t } = useLanguage();
    if (!change) return null;
    const { delta, verdict } = change;
    const tone = verdict === 'hit' ? 'bg-emerald-300' : verdict === 'miss' ? 'bg-rose-300' : 'bg-sky-200';
    return <span className={'rush-points inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-black tabular-nums text-slate-950 shadow-lg ' + tone}>
        {verdict === 'hit' && <Check size={15} strokeWidth={3} aria-label={t('correctAnswer')} />}
        {verdict === 'miss' && <X size={15} strokeWidth={3} aria-label={t('rushIncorrect')} />}
        {delta ? (delta > 0 ? '+' : '') + delta : null}
    </span>;
}

const colors = ['#fde047', '#34d399', '#c4b5fd', '#fb7185', '#7dd3fc'];
export function WinnerConfetti() {
    return <div className="rush-confetti pointer-events-none fixed inset-0 z-10 overflow-hidden" aria-hidden>
        {Array.from({ length: 36 }, (_, index) => <i key={index} style={{
            left: (index * 37 % 100) + '%', backgroundColor: colors[index % colors.length],
            '--drift': (index * 71 % 240 - 120) + 'px',
            animationDelay: (index * 113 % 510) + 'ms',
            animationDuration: (1300 + index * 97 % 800) + 'ms'
        }} />)}
    </div>;
}
