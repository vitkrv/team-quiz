import { useLayoutEffect, useRef, useState } from 'react';
import { submitTextAnswer } from '../actions/textAnswerActions';
import useTextAnswerClock from '../hooks/useTextAnswerClock';
import { createMinigameQueue, parseMinigameUrl, readMinigameAnswer } from '../utils/minigame';
import MinigameFrame from './MinigameFrame';

const buttonClass = 'min-h-11 rounded-lg border border-slate-600 px-3 text-sm font-bold text-blue-200 focus-visible:ring-2 focus-visible:ring-blue-400';
const errorLabels = {
    invalid_answer: 'minigameInvalidAnswer',
    save_failed: 'textAnswerFailed',
    closed: 'textAnswerClosed',
    busy: 'minigameBusy'
};

export default function MinigameQuestion({ url, roomRef, round, uid, isHost, isSpectator, visible, t }) {
    const game = parseMinigameUrl(url);
    const answering = round.phase === 'answering';
    const eligible = !isHost && !isSpectator && round.playerIds.includes(uid);
    const [expanded, setExpanded] = useState(false);
    const [frozen, setFrozen] = useState(false);
    const [reload, setReload] = useState(0);
    const [status, setStatus] = useState(null);
    const frame = useRef(null);
    const enqueue = useRef(null);
    const latestAttempt = useRef(0);
    const startedAt = useTextAnswerClock(eligible && answering, visible);
    const showControls = isHost || (visible && (isSpectator || eligible));
    const opened = game && showControls && (!isHost || expanded);
    const origin = game?.origin;
    const sessionId = round.id;

    useLayoutEffect(() => {
        if (!answering) {
            if (eligible && origin) frame.current?.contentWindow?.postMessage({ type: 'freeze' }, origin);
            setFrozen(true);
            return undefined;
        }
        if (!eligible || !origin) return undefined;

        const reply = (attempt, message) => {
            if (attempt.source !== frame.current?.contentWindow) return;
            const { requestId } = attempt;
            attempt.source.postMessage({ ...message, ...(requestId !== undefined && { requestId }) }, origin);
        };
        const fail = (attempt, code) => {
            reply(attempt, { type: 'answerError', code });
            if (attempt.sequence === latestAttempt.current) setStatus({ code, attempt });
        };
        const queue = createMinigameQueue(
            (attempt) => submitTextAnswer(roomRef, sessionId, uid, attempt.text, attempt.elapsedMs),
            (attempt, result) => {
                if (result === 'saved') {
                    reply(attempt, { type: 'answerSaved' });
                    if (attempt.sequence === latestAttempt.current) setStatus(null);
                } else {
                    fail(attempt, result === 'stale' ? 'closed' : 'save_failed');
                }
            }
        );
        enqueue.current = (attempt) => {
            if (queue.enqueue(attempt)) setStatus({ code: 'saving' });
            else fail(attempt, 'busy');
        };
        const receive = (event) => {
            const answer = readMinigameAnswer(event, frame.current?.contentWindow, origin);
            if (!answer) return;
            const attempt = {
                ...answer,
                source: event.source,
                sequence: ++latestAttempt.current,
                elapsedMs: startedAt.current === null ? undefined : Math.round(performance.now() - startedAt.current)
            };
            if (answer.text === null) fail(attempt, 'invalid_answer');
            else enqueue.current(attempt);
        };
        window.addEventListener('message', receive);
        return () => {
            window.removeEventListener('message', receive);
            queue.close();
            enqueue.current = null;
        };
    }, [answering, eligible, origin, roomRef, sessionId, startedAt, uid]);

    if (frozen || (!answering && !opened) || !showControls) return null;
    const saved = round.answers[uid];
    return <section className="mt-4 w-full min-w-0 max-w-4xl space-y-3" hidden={!answering} aria-label={t('minigameTitle')}>
        {isHost && <button type="button" className={buttonClass} aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}>{t(expanded ? 'minigameHide' : 'minigamePractice')}</button>}
        {(!isHost || expanded) && !game && <p role="alert" className="text-red-300">{t('minigameInvalidUrl')}</p>}
        {opened && <>
            <div className={`flex flex-wrap items-center gap-2 ${isHost ? 'justify-between' : 'justify-end'}`}>
                {isHost && <span className="min-w-0 break-all text-sm text-slate-400">{game.href}</span>}
                <button type="button" className={buttonClass} onClick={() => setReload((count) => count + 1)}>
                    {t('minigameReload')}
                </button>
            </div>
            <MinigameFrame key={reload} frameRef={frame} url={game.href} title={t('minigameTitle')} />
            {eligible && <div className="space-y-2 break-words text-sm">
                {saved && <p role="status" className="text-green-300">{t('minigameSaved', { result: saved })}</p>}
                {status?.code === 'saving' && <p role="status">{t('minigameSaving')}</p>}
                {errorLabels[status?.code] && <p role="alert" className="text-red-300">{t(errorLabels[status.code])}</p>}
                {status?.code === 'save_failed' && <button type="button" className={buttonClass}
                    onClick={() => enqueue.current?.(status.attempt)}>{t('minigameRetry')}</button>}
            </div>}
        </>}
    </section>;
}
