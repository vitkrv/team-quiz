import { useEffect, useRef, useState } from 'react';
import { invalidatePackStats, loadPackStats, requestStats, statsEnabled } from '../services/packStats';
import { validStatsId } from '../utils/packStatistics';

export function usePackStats(packs, collapsed) {
    const [state, setState] = useState(null);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (!statsEnabled || collapsed || !packs.length) return;
        const controller = new AbortController();
        const { signal } = controller;
        const load = async () => {
            const stats = new Map();
            const ids = packs.map(pack => pack.id).filter(validStatsId);
            for (let i = 0; i < ids.length && !signal.aborted; i += 40) {
                const batch = ids.slice(i, i + 40);
                const data = await loadPackStats(batch);
                for (const [id, value] of data) stats.set(id, value);
            }
            if (!signal.aborted) setState({ packs, stats, failed: stats.size !== packs.length });
        };
        load().catch(() => {
            if (!signal.aborted) setState({ packs, failed: true });
        });
        return () => controller.abort();
    }, [packs, collapsed, attempt]);
    return { ...(state?.packs === packs ? state : {}), retry: () => setAttempt(n => n + 1) };
}

export function useGameStats(gameId, mode, packId, confirmed = true) {
    const [attempt, setAttempt] = useState(0);
    const [state, setState] = useState(null);
    const active = useRef(null);
    const path = 'games/' + gameId + '/';
    const enabled = statsEnabled && mode && validStatsId(gameId);
    // Once the finish is confirmed, metadata-only sync changes must not restart the request.
    const [started, setStarted] = useState(null);
    const ready = enabled && (confirmed || started === path);
    useEffect(() => {
        if (!ready) return;
        setStarted(path);
        if (mode !== 'lobby') invalidatePackStats(packId);
        const controller = new AbortController();
        active.current = controller;
        const { signal } = controller;
        let timer;
        let notifyHostFinish = mode === 'finish';
        let retryFinish = false;
        let failures = 0;
        let polls = 0;
        const load = async () => {
            try {
                const data = notifyHostFinish
                    ? await requestStats(path + 'finish', signal, 'POST')
                    : await requestStats(path + (mode === 'record' ? 'record' : 'status'), signal);
                if (signal.aborted) return;
                failures = 0;
                if (data.pending) {
                    // Scheduled recovery runs once a minute if the finish notification was missed.
                    notifyHostFinish = retryFinish;
                    retryFinish = false;
                    if (polls < 12) {
                        timer = setTimeout(load, Math.min(600 * (2 ** polls), 8000));
                        polls++;
                    } else setState({ mode, path, pending: true });
                    return;
                }
                setState({ data, mode, path });
            } catch (error) {
                if (signal.aborted) return;
                // The finish may have committed even if its response failed. Read the receipt.
                if (notifyHostFinish) retryFinish = polls === 0 && (!error.status || error.status >= 500 || error.status === 409);
                notifyHostFinish = false;
                if (mode !== 'lobby' && failures < 4) {
                    timer = setTimeout(load, 600 * (2 ** failures));
                    failures++;
                } else setState({ mode, path, failed: true });
            }
        };
        load();
        return () => {
            controller.abort();
            clearTimeout(timer);
            active.current = null;
        };
    }, [ready, path, mode, attempt, packId]);

    const current = enabled && state?.mode === mode && state.path === path ? state : null;
    const toggle = async () => {
        const signal = active.current?.signal;
        if (mode === 'record' || !current?.data?.eligible || current.saving || !signal) return;
        invalidatePackStats(packId);
        setState({ ...current, saving: true, error: false, burst: false });
        try {
            const { liked } = await requestStats(path + 'like', signal, 'PUT', { liked: !current.data.liked });
            if (!signal.aborted) setState({ path, mode, data: { ...current.data, liked }, burst: liked });
        } catch {
            if (!signal.aborted) setState({ ...current, error: true, burst: false });
        }
    };
    return { ...current, enabled, toggle, retry: () => { setState(null); setAttempt(n => n + 1); } };
}
