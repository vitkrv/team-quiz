import { useLayoutEffect, useRef } from 'react';

export default function useTextAnswerClock(enabled, questionVisible) {
    const startedAt = useRef(null);

    useLayoutEffect(() => {
        if (!enabled || startedAt.current !== null) return undefined;
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        const start = () => {
            if (startedAt.current === null && !document.hidden && (questionVisible || reducedMotion.matches)) {
                startedAt.current = performance.now();
            }
        };
        start();
        if (startedAt.current !== null) return undefined;
        document.addEventListener('visibilitychange', start);
        reducedMotion.addEventListener('change', start);
        return () => {
            document.removeEventListener('visibilitychange', start);
            reducedMotion.removeEventListener('change', start);
        };
    }, [enabled, questionVisible]);

    return startedAt;
}
