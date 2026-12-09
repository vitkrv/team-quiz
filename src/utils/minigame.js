import { normalizeTextAnswer } from './textAnswerPolicy.js';

// The editor can select Minigame before a URL is entered. Saved questions use the URL.
export function usesMinigame(question) {
    return Boolean(question.isTextAnswerQuestion && !question.isSurpriseQuestion
        && (question.textAnswerMode === 'minigame'
            || (question.textAnswerMode !== 'default' && question.minigameUrl)));
}

export function parseMinigameUrl(value, quizOrigin = globalThis.location?.origin) {
    if (typeof value !== 'string' || !/^https:\/\//i.test(value.trim())) return null;
    try {
        const url = new URL(value.trim());
        return url.username || url.password || url.origin === quizOrigin ? null : url;
    } catch {
        return null;
    }
}

export function readMinigameAnswer(event, frameWindow, origin) {
    if (!frameWindow || event.source !== frameWindow || event.origin !== origin) return null;
    const data = event.data;
    if (!data || typeof data !== 'object' || data.type !== 'answer') return null;
    const requestId = typeof data.requestId === 'string' && data.requestId.length <= 64
        ? data.requestId : undefined;
    return { text: normalizeTextAnswer(data.text), ...(requestId !== undefined && { requestId }) };
}

// Serialize accepted reports so the last committed result follows arrival order.
export function createMinigameQueue(save, settled, limit = 8) {
    const pending = [];
    let running = false;
    let closed = false;

    async function drain() {
        running = true;
        while (!closed && pending.length) {
            const attempt = pending.shift();
            let status;
            try {
                status = await save(attempt);
            } catch {
                status = 'failed';
            }
            if (!closed) settled(attempt, status);
        }
        running = false;
    }

    return {
        enqueue(attempt) {
            if (closed || pending.length >= limit) return false;
            pending.push(attempt);
            if (!running) void drain();
            return true;
        },
        close() {
            closed = true;
            pending.length = 0;
        }
    };
}
