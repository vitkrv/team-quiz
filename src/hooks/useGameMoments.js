import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { gameMoments, scoreAt, SCORE_DURATION } from '../utils/gameMoments';

export default function useGameMoments(room, confirmation) {
    const previous = useRef(null);
    const sequence = useRef(0);
    const [moment, setMoment] = useState(null);
    const [scores, setScores] = useState(() => new Map());
    useLayoutEffect(() => {
        if (confirmation === 'reset') {
            previous.current = null;
            setMoment(null);
            setScores(current => current.size ? new Map() : current);
            return;
        }
        if (confirmation !== 'live') return;
        const event = gameMoments(previous.current, room);
        previous.current = room;
        if (!event) return;
        const key = ++sequence.current;
        setMoment({ ...event, key });
        const start = performance.now();
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        setScores(current => {
            let next = current;
            for (const [id, { delta }] of event.changes) {
                if (!delta) continue;
                if (next === current) next = new Map(current);
                const to = room.players[id].score;
                const prior = current.get(id);
                const from = prior && !prior.reduced ? scoreAt(prior, start) : to - delta;
                next.set(id, { key, start, from, to, delta, reduced });
            }
            return next;
        });
    }, [confirmation, room]);
    useEffect(() => {
        if (!scores.size) return;
        const deadline = Math.min(...Array.from(scores.values(), score => score.start + SCORE_DURATION));
        const timer = setTimeout(() => {
            const now = Math.max(deadline, performance.now());
            setScores(current => new Map([...current].filter(([, score]) => score.start + SCORE_DURATION > now)));
        }, deadline - performance.now());
        return () => clearTimeout(timer);
    }, [scores]);
    useEffect(() => {
        if (!moment || moment.entered === 'finished') return;
        const id = setTimeout(() => setMoment(null), 1450);
        return () => clearTimeout(id);
    }, [moment]);
    return { moment, scores };
}
