import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { buzzerRef } from '../actions/buzzerState';
import { finalizeBuzz, reportEarlyBuzz, submitDirectBuzz } from '../actions/buzzerActions';
import { allSubmitted, EARLY_BUZZ_DELAY_MS, effectiveBuzzSettings } from '../utils/buzzerPolicy';
import { generateId } from '../utils/ids';
import useDeadlineClock from './useDeadlineClock';
import useRoomSubscription from './useRoomSubscription';

const now = () => performance.now();
function read(key) {
    try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; }
}
function save(key, value) {
    try { localStorage.setItem(key, String(value)); } catch { /* Session only */ }
}

function useResolution(roomRef, uid, raceId, due) {
    const [error, setError] = useState(null);
    const running = useRef(null);
    useEffect(() => {
        setError(null);
        if (!due) return;
        let disposed = false, timer;
        async function resolve() {
            if (disposed || !navigator.onLine) return;
            if (running.current === raceId) {
                clearTimeout(timer);
                timer = setTimeout(resolve, 1000);
                return;
            }
            running.current = raceId;
            try {
                await finalizeBuzz(roomRef, raceId, uid);
                if (!disposed) setError(null);
            } catch {
                if (!disposed) {
                    setError('buzzResolveFailed');
                    timer = setTimeout(resolve, 1000);
                }
            } finally {
                if (running.current === raceId) running.current = null;
            }
        }
        resolve();
        window.addEventListener('online', resolve);
        return () => { disposed = true; clearTimeout(timer); window.removeEventListener('online', resolve); };
    }, [roomRef, uid, raceId, due]);
    return error;
}

export default function useDirectBuzzer({ room, roomRef, uid, isHost, isSpectator, visible = true }) {
    const enabled = room.buzzerPolicyVersion === 2 && !room.textAnswerRound && Boolean(room.buzzerRoundId);
    const ref = useMemo(() => enabled ? buzzerRef(roomRef) : null, [enabled, roomRef]);
    const sync = useRoomSubscription(ref, uid, { probeIdle: false, recoveryGroup: roomRef.path });
    const [online, setOnline] = useState(navigator.onLine);
    const [timing, setTiming] = useState(null);
    const [result, setResult] = useState(null);
    const attempt = useRef(null);
    const busy = useRef(false);
    const raceId = room.buzzerRoundId;
    const key = ['buzz2', roomRef.id, uid, room.activeQuestionId].join(':');
    const pendingWrite = sync.snapshot?.metadata.hasPendingWrites;
    const race = enabled && sync.status === 'synced' && !pendingWrite
        && sync.data?.raceId === raceId && sync.data.questionId === room.activeQuestionId ? sync.data : null;
    const active = (isHost || visible) && online && room.status === 'playing' && !room.buzzedPlayerId && !room.answerRevealed
        && ['open', 'collecting'].includes(race?.phase);
    const collecting = active && race.phase === 'collecting';
    const eligible = active && !isHost && !isSpectator && room.players[uid]?.isHost === false
        && !(room.incorrectBuzzedIds || []).includes(uid);
    const start = useRef(null);
    const initialized = useRef(null);
    const [collection, setCollection] = useState(null);
    const currentRace = useRef(null);
    const latestEnd = useRef(Infinity);
    const configuredDelay = effectiveBuzzSettings(room).openingDelayMs;
    useLayoutEffect(() => {
        currentRace.current = raceId;
        if (enabled && (isHost || visible) && start.current?.key !== key) {
            const saved = read(key);
            const lock = saved || Date.now() + configuredDelay;
            start.current = { key, lock, saved, penalty: read(key + ':penalty'), first: true };
            save(key, lock);
        }
    }, [enabled, key, raceId, configuredDelay, isHost, visible]);

    useEffect(() => {
        if (!enabled) return undefined;
        const update = () => setOnline(navigator.onLine);
        update();
        window.addEventListener('online', update);
        window.addEventListener('offline', update);
        return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
    }, [enabled]);
    useLayoutEffect(() => {
        attempt.current = null;
        busy.current = false;
        setResult(null);
    }, [key, raceId]);

    // Persist the lock, never the reaction duration. Reconnecting starts a new local origin.
    const delay = race?.openingDelayMs;
    useLayoutEffect(() => {
        if (!active) {
            initialized.current = null;
            setTiming(null);
            return;
        }
        // Receiving another player's first press must not reset our origin.
        if (initialized.current === raceId) return;
        initialized.current = raceId;
        const clock = now(), wall = Date.now();
        if (start.current.first && collecting && !start.current.saved) {
            start.current.lock = wall;
            save(key, wall);
        }
        start.current.first = false;
        const { lock, penalty } = start.current;
        const ready = clock + (delay ? Math.max(0, lock - wall) : 0);
        setTiming({ raceId, ready, unlock: Math.max(ready, clock + penalty - wall), penalty: penalty > wall });
    }, [active, collecting, delay, key, raceId]);

    useLayoutEffect(() => {
        if (collecting && collection?.raceId !== raceId) {
            const storageKey = key + ':collection:' + raceId;
            const wall = Date.now();
            const firstSeen = read(storageKey) || wall;
            save(storageKey, firstSeen);
            const elapsed = Math.max(0, wall - firstSeen);
            setCollection({ raceId, end: now() + Math.max(0, race.collectionMs - elapsed) });
        }
    }, [collecting, raceId, race?.collectionMs, collection, key]);
    const end = collecting && collection?.raceId === raceId ? collection.end : Infinity;
    useLayoutEffect(() => {
        if (Number.isFinite(end) || !pendingWrite) latestEnd.current = end;
    }, [end, pendingWrite]);
    const clock = useDeadlineClock([timing?.unlock, end], now);
    const closed = clock >= end;
    const resolutionError = useResolution(roomRef, uid, raceId, Boolean(isHost && collecting && (closed || allSubmitted(room, race))));
    const pending = result === 'pending';
    const submitted = Boolean(race?.attempts[uid]) || ['accepted', 'already-submitted'].includes(result);
    const unlocked = eligible && timing?.raceId === raceId && clock >= timing.unlock;
    const penalized = eligible && timing?.penalty && !unlocked;
    const canClick = eligible && timing?.raceId === raceId && !pending && !submitted && !closed
        && (!result || result === 'failed') && (unlocked || (!collecting && room.trueCompetitiveMode && !penalized));

    async function press() {
        const clicked = now();
        if (!canClick || currentRace.current !== raceId || busy.current || clicked >= end || !navigator.onLine) return;
        if (clicked < timing.unlock) {
            if (clicked >= timing.ready || start.current.penalty) return;
            const penalty = start.current.lock + EARLY_BUZZ_DELAY_MS;
            start.current.penalty = penalty;
            save(key + ':penalty', penalty);
            setTiming({ ...timing, penalty: true, unlock: timing.ready + EARLY_BUZZ_DELAY_MS });
            const report = () => reportEarlyBuzz(roomRef, race, uid, room.players[uid].name);
            report().catch(async error => {
                if (['unavailable', 'aborted', 'deadline-exceeded'].includes(error.code)) await report();
                else throw error;
            }).catch(error => console.warn('Early Buzz report failed', error.code));
            return;
        }
        busy.current = true;
        setResult('pending');
        const submission = attempt.current ??= { uid, raceId, reactionMs: clicked - timing.ready,
            operationId: generateId(), expired: () => now() >= Math.min(end, latestEnd.current) };
        try {
            const outcome = await submitDirectBuzz(roomRef, submission);
            if (attempt.current === submission) setResult(outcome);
        } catch {
            if (attempt.current === submission) setResult('failed');
        } finally {
            if (attempt.current === submission) busy.current = false;
        }
    }

    const error = ['failed', 'blocked'].includes(sync.status) ? 'buzzSyncFailed'
        : resolutionError || (result === 'failed' && !submitted ? 'buzzNotAccepted' : null);
    const status = error || (pending ? 'buzzSubmitting' : result === 'collection-closed' ? 'buzzArrivedTooLate'
        : result === 'race-ended' ? 'buzzRaceEnded' : result === 'ineligible' ? 'buzzIneligible'
        : closed ? 'buzzWaitingHost' : submitted && active ? 'buzzSubmitted'
        : collecting ? (canClick ? 'buzzCollectingOpen' : 'buzzCollecting') : unlocked ? 'buzzReady' : null);
    return { enabled, race, unlocked, canClick, press, pending, error, status, online, penalized,
        collecting, waitingForHost: closed, reconnect: sync.reconnect };
}
