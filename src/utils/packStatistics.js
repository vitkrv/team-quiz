export const validStatsId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
export const isMember = (room, uid) => uid === room.hostId ||
    (Object.hasOwn(room.players || {}, uid) && room.players[uid]?.isHost === false);

function completedBoard(room, states) {
    const rounds = room.pack?.rounds || (room.pack?.categories && [room.pack]);
    if (rounds) {
        if (!Array.isArray(rounds) || !rounds.length || !rounds.every(round =>
            Array.isArray(round?.categories) && round.categories.length && round.categories.every(category =>
                Array.isArray(category?.questions) && category.questions.length &&
                category.questions.every(q => q?.id && states[q.id] === 'done')))) return false;
    } else if (room.dataVersion !== 2) return false;
    const count = room.roundCount ?? rounds?.length ?? 1;
    return Number.isSafeInteger(count) && count > 0 && (room.currentRoundIndex ?? 0) === count - 1 &&
        !room.activeQuestionId && Object.values(states).every(state => state === 'done');
}

// Original question states span all rounds. Never compare with a later edit of the pack.
export function evaluateGame(room) {
    const skip = reason => ({ play: false, reason });
    if (room?.status !== 'finished') return skip('unfinished');
    if (!validStatsId(room.packId)) return skip('invalidPack');
    const players = Object.entries(room.players || {}).filter(([id, p]) =>
        id !== room.hostId && p && !p.isHost);
    if (!players.length || !room.hostId) return skip('missingPlayers');
    const states = room.questionStates;
    if (!states || Array.isArray(states) || !Object.values(states).includes('done')) return skip('emptyBoard');
    if (!completedBoard(room, states)) return { play: true, reason: 'partialBoard' };
    if (players.some(([, p]) => !Number.isSafeInteger(p.score))) return { play: true, reason: 'invalidScore' };
    const score = Math.max(...players.map(([, p]) => p.score));
    const top = players.filter(([, p]) => p.score === score);
    const winner = top.length === 1 ? top[0] : top.find(([id]) => id === room.tieBreaker?.championId);
    if (!winner) return { play: true, reason: 'unresolvedTie' };
    const name = typeof winner[1].name === 'string' && winner[1].name.trim();
    if (!name || name.length > 80) return { play: true, reason: 'missingNickname' };
    return { play: true, reason: 'complete', candidate: { score, name } };
}

// Use a normalized UTC timestamp so even sub-millisecond ties survive a replay.
export function projectGame(stats, eligibility, gameId, finishedAt) {
    const previous = stats.record;
    const candidate = eligibility.candidate;
    const improved = Boolean(candidate && (!previous || candidate.score > previous.score));
    const earlierTie = candidate && previous && candidate.score === previous.score &&
        ((finishedAt || '~') < (previous.finishedAt || '~') ||
            (finishedAt === previous.finishedAt && gameId < previous.gameId));
    const record = improved || earlierTie ? { ...candidate, gameId, finishedAt } : previous;
    return {
        totals: { ...stats, plays: stats.plays + Number(eligibility.play), record },
        outcome: { improved, previousScore: previous?.score ?? null, score: candidate?.score ?? null }
    };
}

export const emptyStats = () => ({ plays: 0, likes: 0, record: null });
