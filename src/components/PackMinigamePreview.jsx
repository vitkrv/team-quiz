import { useLayoutEffect, useRef, useState } from 'react';
import { parseMinigameUrl, readMinigameAnswer } from '../utils/minigame';
import MinigameFrame from './MinigameFrame';

const buttonClass = 'min-h-11 rounded-lg border border-slate-600 px-3 text-sm font-bold text-blue-200 hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-blue-400';

function MinigameTrial({ game, t }) {
    const frame = useRef(null);
    const [reload, setReload] = useState(0);
    const [result, setResult] = useState(null);
    const origin = game.origin;
    useLayoutEffect(() => {
        const receive = (event) => {
            const answer = readMinigameAnswer(event, frame.current?.contentWindow, origin);
            if (answer) setResult(answer);
        };
        window.addEventListener('message', receive);
        return () => window.removeEventListener('message', receive);
    }, [origin]);

    return <>
        <button type="button" className={buttonClass} onClick={() => {
            setResult(null);
            setReload((count) => count + 1);
        }}>{t('minigameReload')}</button>
        <MinigameFrame key={reload} frameRef={frame} url={game.href} title={t('minigameTitle')} />
        {result && (result.text === null
            ? <p role="alert" className="text-sm text-red-300">{t('minigameInvalidAnswer')}</p>
            : <p role="status" className="break-words text-sm text-green-300">{t('previewMinigameResult', { result: result.text })}</p>)}
    </>;
}

export default function PackMinigamePreview({ url, t }) {
    const [opened, setOpened] = useState(false);
    const game = parseMinigameUrl(url);
    if (!game) return null;

    return <section aria-label={t('minigameTitle')} className="mt-4 w-full min-w-0 space-y-3 rounded-xl border border-slate-700 theme-border p-4">
        <p className="break-all text-sm text-slate-300 theme-muted">{game.href}</p>
        <p className="text-sm text-slate-300 theme-muted">{t('previewMinigameNote')}</p>
        <button type="button" className={buttonClass} aria-expanded={opened} onClick={() => setOpened(!opened)}>
            {t(opened ? 'minigameHide' : 'previewMinigameOpen')}
        </button>
        {opened && <MinigameTrial key={game.href} game={game} t={t} />}
    </section>;
}
