import { getStandingsEntries } from './gameResults.js';

export const SCORE_DURATION = 2000;

export function scoreAt({ from, to, start }, now) {
    const progress = Math.max(0, Math.min(1, (now - start) / SCORE_DURATION));
    if (progress === 1) return to;
    return from + Math.trunc((to - from) * (1 - (1 - progress) ** 3));
}

export function soleLeader(players) {
    const [first, second] = getStandingsEntries(players);
    return second && first[1].score > second[1].score ? first[0] : null;
}

// A verdict and a point change are independent. A correction isn't a verdict,
// and a wrong answer in Standard has no deduction.
export function gameMoments(before, room) {
    if (!before || before === room) return null;
    const changes = new Map();
    const question = room.activeQuestionId;
    const same = question && question === before.activeQuestionId;
    const buzz = room.buzzedPlayerId && !room.answerRevealed &&
        (!same || before.buzzedPlayerId !== room.buzzedPlayerId || before.buzzerRoundId !== room.buzzerRoundId)
        ? room.buzzedPlayerId : null;
    for (const [id, player] of Object.entries(room.players || {})) {
        if (player.isHost || !before.players?.[id]) continue;
        const delta = player.score - before.players[id].score;
        let verdict = null;
        if (same) {
            if (room.incorrectBuzzedIds?.includes(id) && !before.incorrectBuzzedIds?.includes(id)) verdict = 'miss';
            if (room.answerRevealed && !before.answerRevealed && room.buzzedPlayerId === id) verdict = 'hit';
            const surprise = room.surpriseRound;
            if (surprise?.answererId === id && surprise.judgeResult && !before.surpriseRound?.judgeResult) {
                verdict = surprise.judgeResult === 'correct' ? 'hit' : 'miss';
            }
            const textPoints = room.textAnswerRound?.scoreDeltas?.[id];
            if (textPoints && before.textAnswerRound?.scoreDeltas?.[id] == null) {
                verdict = textPoints > 0 ? 'hit' : 'miss';
            }
        }
        if (verdict || delta) changes.set(id, { delta, verdict });
    }
    const leader = changes.size && soleLeader(room.players);
    const crown = leader && leader !== soleLeader(before.players) ? leader : null;
    const entered = room.status !== before.status ? room.status : null;
    return changes.size || buzz || entered ? { changes, crown, buzz, entered } : null;
}
