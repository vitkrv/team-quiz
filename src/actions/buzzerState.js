import { getRoundCategories } from '../utils/packRounds';
import { doc, serverTimestamp } from 'firebase/firestore';
import { generateId } from '../utils/ids';
import { BUZZ_OPEN_DELAY_MS, effectiveBuzzSettings } from '../utils/buzzerPolicy';

export const buzzerRef = (roomRef) => doc(roomRef, 'buzzer', 'current');

// Prepare all reads before the storage/recap helpers begin writing.
export async function prepareBuzzerLifecycle(transaction, roomRef, room, update, readPack) {
    if (![1, 2].includes(room.buzzerPolicyVersion)) return () => {};
    const newQuestion = update.activeQuestionId && update.activeQuestionId !== room.activeQuestionId;
    const reopen = update.history?.some((event) => event.type === 'answer_incorrect');
    const cancel = update.status === 'finished' || update.answerRevealed === true
        || (Object.hasOwn(update, 'activeQuestionId') && update.activeQuestionId === null);
    if (!newQuestion && !reopen && !(cancel && room.buzzerRoundId)) return () => {};
    const ref = buzzerRef(roomRef);
    const previous = (await transaction.get(ref)).data();
    if (cancel) return () => {
        if (previous) transaction.update(ref, { phase: 'cancelled' });
    };
    const pack = await readPack(transaction, roomRef, room);
    const questionId = newQuestion ? update.activeQuestionId : room.activeQuestionId;
    const categories = getRoundCategories(pack, room.currentRoundIndex || 0);
    const categoryIndex = categories.findIndex((c) => c.questions.some((q) => q.id === questionId));
    const questionIndex = categories[categoryIndex]?.questions.findIndex((q) => q.id === questionId);
    const question = categories[categoryIndex]?.questions[questionIndex];
    if (!question) throw new Error('Question is unavailable');
    if (question.isSurpriseQuestion || question.isTextAnswerQuestion) {
        update.buzzerRoundId = null;
        return () => { if (previous) transaction.update(ref, { phase: 'cancelled' }); };
    }
    const raceId = generateId();
    update.buzzerRoundId = raceId;
    if (room.buzzerPolicyVersion === 2) {
        const { openingDelayMs, collectionMs } = effectiveBuzzSettings(room);
        return () => transaction.set(ref, {
            raceId, questionId, categoryIndex, questionIndex, phase: 'open', openedAt: serverTimestamp(),
            openingDelayMs: reopen ? 0 : openingDelayMs, collectionMs, attempts: {}, submissionOrder: []
        });
    }
    return () => transaction.set(ref, {
        raceId, questionId, categoryIndex, questionIndex, phase: 'open',
        openedAt: serverTimestamp(), openingDelayMs: reopen ? 0 : BUZZ_OPEN_DELAY_MS,
        firstAcceptedAt: null, attempts: {}, earlyOperations: reopen ? (previous?.earlyOperations || {}) : {}, penalties: reopen ? (previous?.penalties || {}) : {}
    });
}
