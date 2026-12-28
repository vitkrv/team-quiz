import { getRoundCategories } from '../../utils/packRounds';
import { useCallback, useEffect, useRef, useState } from 'react';
import { HelpCircle, Loader2, Shuffle, X } from 'lucide-react';
import CategoryHintDialog from '../../components/CategoryHintDialog';
import {
    SURPRISE_PLAYER_DRAW_MS,
    SURPRISE_PLAYER_DRAW_RESULT_HOLD_MS,
    advanceTieBreakerMatch,
    beginSurprisePlayerDraw,
    completeSurprisePlayerDraw,
    createHistoryItem,
    grantTieBreakerBye,
    handleEndGame,
    handlePickQuestion,
    initializeTieBreaker,
    pulseQuestionSelection,
    resolveTieBreakerThrow,
    selectTieBreakerPair,
    submitTieBreakerChoice
} from '../../actions/gameActions';
import SurprisePlayerDraw from '../../components/SurprisePlayerDraw';
import HoldToConfirmButton from '../../components/HoldToConfirmButton';
import RockPaperScissorsManager from '../../components/RockPaperScissorsManager';
import { cancelBackgroundPreloads, preloadMediaImage } from '../../hooks/useRetryableImage';
import { getRoomAnalyticsSummary, trackEvent } from '../../services/analytics';
import { useLanguage } from '../../useLanguage';
import { areAllQuestionsDone, getTopTiedPlayerIds } from '../../utils/gameResults';

const getBoardPoints = (question) => (
    question.isSurpriseQuestion
        ? (question.surpriseDisplayPoints ?? question.points)
        : question.points
);

const getSurprisePlayerEntries = (players = {}) => (
    Object.entries(players).filter(([, player]) => !player.isHost)
);

const findQuestionContext = (categories, questionId) => {
    for (const category of categories || []) {
        const question = (category.questions || []).find((item) => item.id === questionId);
        if (question) return { category, question };
    }

    return { category: null, question: null };
};

function CategoryTile({ category, isHost, disabled, t }) {
    const [open, setOpen] = useState(false);
    const name = category.name || t('categoryFallback');
    const tileClass = 'flex h-16 items-center justify-center rounded-lg border-2 border-blue-500 theme-secondary-border bg-blue-900 theme-question-surface p-2 text-center shadow-md shadow-black/50 md:h-24 md:p-3';
    const label = (
        <span className="min-w-0 break-words text-xs font-bold uppercase leading-tight tracking-wide text-blue-100 drop-shadow-md md:text-base">
            {name}
        </span>
    );

    if (!isHost || typeof category.hostHint !== 'string' || !category.hostHint.trim()) {
        return <div className={tileClass}>{label}</div>;
    }

    return (
        <>
            <button
                type="button"
                disabled={disabled}
                aria-haspopup="dialog"
                onClick={() => setOpen(true)}
                className={`${tileClass} relative px-5 hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white md:px-6`}
            >
                {label}
                <span className="sr-only">{t('hostHint')}</span>
                <HelpCircle aria-hidden="true" size={15} className="absolute right-1 top-1 text-blue-100 theme-text" />
            </button>
            {open && !disabled && (
                <CategoryHintDialog name={name} hint={category.hostHint} onClose={() => setOpen(false)} t={t} />
            )}
        </>
    );
}

function SurprisePlayerModal({ players, question, onPick, onClose, isPending, error, t }) {
    const playerEntries = getSurprisePlayerEntries(players);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6">
            <div className="w-full max-w-md rounded-xl border border-yellow-500/50 bg-slate-900 theme-room-background shadow-2xl">
                <div className="flex items-center justify-between border-b border-slate-800 theme-border p-5">
                    <h2 className="text-xl font-bold text-white theme-text">{t('selectSurprisePlayer')}</h2>
                    <button onClick={onClose} disabled={isPending} className="text-slate-500 hover:text-white disabled:opacity-50">
                        <X size={22} />
                    </button>
                </div>
                <div className="space-y-3 p-5">
                    {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
                    <div className="rounded-lg border border-yellow-500/30 bg-yellow-950/20 p-3 text-sm font-bold text-yellow-200">
                        {t('surpriseMaxPoints', { points: question.points })}
                    </div>
                    <button
                        type="button"
                        onClick={() => onPick(null)}
                        disabled={isPending || playerEntries.length === 0}
                        className="flex w-full items-center justify-center gap-2 rounded-lg border border-yellow-500/50 bg-yellow-500 theme-primary px-4 py-3 font-black text-slate-950 transition-colors hover:bg-yellow-300 disabled:cursor-not-allowed disabled:border-slate-700 disabled:bg-slate-800 disabled:text-slate-500"
                    >
                        {isPending ? <Loader2 size={18} className="animate-spin" /> : <Shuffle size={18} />}
                        {t('surpriseRandomPlayer')}
                    </button>
                    {playerEntries.map(([playerId, player]) => (
                        <button
                            key={playerId}
                            onClick={() => onPick(playerId)}
                            disabled={isPending}
                            className="flex w-full items-center gap-3 rounded-lg border border-slate-800 theme-border bg-slate-950 theme-surface p-4 text-left font-bold text-slate-100 hover:border-yellow-500/60 hover:bg-slate-800 disabled:cursor-wait disabled:opacity-50"
                        >
                            <span className="text-2xl">{player.avatar}</span>
                            <span className="truncate">{player.name}</span>
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
}

export default function BoardView({ room, roomRef, user, isHost, isSpectator = false, serverNow = Date.now }) {
    const { t } = useLanguage();
    const [pendingSurpriseQuestion, setPendingSurpriseQuestion] = useState(null);
    const [pendingQuestionId, setPendingQuestionId] = useState(null);
    const [selectionError, setSelectionError] = useState(null);
    const selectionPendingRef = useRef(false);
    const isSelectionPending = pendingQuestionId !== null;
    const [isTieBreakerSetupOpen, setIsTieBreakerSetupOpen] = useState(false);
    const isMyTurn = room.currentTurn === user.uid;
    const categories = getRoundCategories(room.pack, room.currentRoundIndex || 0);
    const questionImagePreloadVariant = isHost ? 'host' : 'game';
    const maxQuestionCount = Math.max(0, ...categories.map((cat) => cat.questions?.length || 0));
    const actorName = room.players[user.uid]?.name || user.displayName || t('playerFallback');
    const surprisePlayerDraw = room.surprisePlayerDraw || null;

    // Check if all questions are done
    const allDone = areAllQuestionsDone(room.questionStates);
    const topTiedPlayerIds = getTopTiedPlayerIds(room.players);
    const hasTopScoreTie = topTiedPlayerIds.length > 1;
    const shouldShowTieBreaker = Boolean(room.tieBreaker?.status) || isTieBreakerSetupOpen;

    useEffect(() => {
        categories.forEach((category) => {
            (category.questions || []).forEach((question) => {
                if (room.questionStates?.[question.id] === 'available') {
                    preloadMediaImage(question.questionMedia, questionImagePreloadVariant, { priority: 0 }).catch(() => {});
                }
            });
        });
        return cancelBackgroundPreloads;
    }, [categories, questionImagePreloadVariant, room.questionStates]);

    const handleHostEndGame = async () => {
        try {
            await handleEndGame(roomRef, createHistoryItem({
                type: 'game_finished',
                actorId: user.uid,
                actorName,
                message: t('historyGameEnded', { actorName }),
                details: { actorName }
            }));
            trackEvent('game_finished', getRoomAnalyticsSummary(room));
        } catch { window.alert(t('recapFinishFailed')); }
    };
    const handleFinishTieBreakerGame = async () => {
        try {
            await handleEndGame(roomRef, createHistoryItem({
                type: 'game_finished',
                actorId: user.uid,
                actorName,
                message: t('historyGameEnded', { actorName }),
                details: {
                    actorName,
                    tieBreakerChampionName: room.players[room.tieBreaker?.championId]?.name || t('playerFallback')
                }
            }));
            trackEvent('game_finished', getRoomAnalyticsSummary(room));
        } catch { window.alert(t('recapFinishFailed')); }
    };
    const handleStartTieBreaker = async (mode) => {
        await initializeTieBreaker(roomRef, topTiedPlayerIds, mode, createHistoryItem({
            type: 'tie_breaker_started',
            actorId: user.uid,
            actorName,
            message: t('historyTieBreakerStarted', { actorName }),
            details: { actorName, mode }
        }));
        setIsTieBreakerSetupOpen(false);
    };
    const createQuestionPickedHistory = useCallback((cat, q, pickerName) => createHistoryItem({
        type: 'question_picked',
        actorId: user.uid,
        actorName: pickerName,
        message: t('historyQuestionPicked', {
            actorName: pickerName,
            categoryName: cat.name,
            points: q.points
        }),
        details: {
            actorName: pickerName,
            questionId: q.id,
            categoryId: cat.id,
            categoryName: cat.name,
            points: q.points
        }
    }), [t, user.uid]);
    const runQuestionSelection = async (q, select) => {
        if (selectionPendingRef.current || surprisePlayerDraw) return;
        selectionPendingRef.current = true;
        setPendingQuestionId(q.id);
        setSelectionError(null);
        try {
            const selected = await select();
            if (selected) setPendingSurpriseQuestion(null);
            else setSelectionError(t('questionSelectionFailed'));
        } catch {
            setSelectionError(t('questionSelectionFailed'));
        } finally {
            selectionPendingRef.current = false;
            setPendingQuestionId(null);
        }
    };

    const pickQuestion = (cat, q) => runQuestionSelection(q, () => {
        const pickerName = room.players[user.uid]?.name || actorName;
        return handlePickQuestion(roomRef, q.id, user.uid, createQuestionPickedHistory(cat, q, pickerName), {}, serverNow);
    });

    const beginSurpriseDraw = (q, requestedPlayerId = null) => runQuestionSelection(q, () => (
        beginSurprisePlayerDraw(roomRef, q.id, user.uid, requestedPlayerId, serverNow)
    ));

    const pulseQuestion = async (q) => {
        if (!isMyTurn) return;
        await pulseQuestionSelection(roomRef, q.id, user.uid);
    };

    useEffect(() => {
        if (!isHost || !surprisePlayerDraw?.id) return undefined;

        const completeAt = (Number(surprisePlayerDraw.startedAt) || serverNow())
            + (Number(surprisePlayerDraw.durationMs) || SURPRISE_PLAYER_DRAW_MS)
            + (Number(surprisePlayerDraw.resultHoldMs) || SURPRISE_PLAYER_DRAW_RESULT_HOLD_MS);
        const delayMs = Math.max(0, completeAt - serverNow());
        const timeoutId = window.setTimeout(() => {
            const { category, question } = findQuestionContext(categories, surprisePlayerDraw.questionId);
            if (!category || !question) return;

            const pickerName = room.players[surprisePlayerDraw.pickerId]?.name || actorName;
            completeSurprisePlayerDraw(
                roomRef,
                surprisePlayerDraw.id,
                user.uid,
                createQuestionPickedHistory(category, question, pickerName),
                serverNow
            );
        }, delayMs);

        return () => window.clearTimeout(timeoutId);
    }, [actorName, categories, createQuestionPickedHistory, isHost, room.players, roomRef, serverNow, surprisePlayerDraw, user.uid]);

    return (
        <div className="flex h-full min-h-0 flex-1 flex-col">
            {surprisePlayerDraw && (
                <SurprisePlayerDraw
                    key={surprisePlayerDraw.id}
                    draw={surprisePlayerDraw}
                    players={room.players}
                    serverNow={serverNow}
                    t={t}
                />
            )}
            {shouldShowTieBreaker && (
                <RockPaperScissorsManager
                    players={room.players}
                    participantIds={topTiedPlayerIds}
                    tieBreaker={room.tieBreaker || null}
                    userId={user.uid}
                    isHost={isHost}
                    isSpectator={isSpectator}
                    onClose={() => setIsTieBreakerSetupOpen(false)}
                    onStart={handleStartTieBreaker}
                    onSelectPair={(playerAId, playerBId) => selectTieBreakerPair(roomRef, room.tieBreaker, playerAId, playerBId)}
                    onGrantBye={(playerId) => grantTieBreakerBye(roomRef, room.tieBreaker, playerId)}
                    onSubmitChoice={(choice) => submitTieBreakerChoice(roomRef, room.tieBreaker, user.uid, choice)}
                    onResolveThrow={() => resolveTieBreakerThrow(roomRef, room.tieBreaker)}
                    onAdvanceMatch={() => advanceTieBreakerMatch(roomRef, room.tieBreaker)}
                    onFinish={handleFinishTieBreakerGame}
                    t={t}
                />
            )}
            {pendingSurpriseQuestion && (
                <SurprisePlayerModal
                    players={room.players}
                    question={pendingSurpriseQuestion.q}
                    isPending={isSelectionPending}
                    error={selectionError}
                    t={t}
                    onClose={() => { if (!selectionPendingRef.current) setPendingSurpriseQuestion(null); }}
                    onPick={(playerId) => beginSurpriseDraw(pendingSurpriseQuestion.q, playerId)}
                />
            )}
            {!allDone && (
                <div className="mb-4 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between md:mb-6">
                    <h2 className="text-xl font-black leading-tight text-slate-300 theme-muted md:text-2xl">
                        {isHost ? t('hostAwaitingSelection') : isSpectator ? t('spectatorWaitingForPick') : isMyTurn ? t('yourTurnPickQuestion') : t('waitingForPick')}
                    </h2>
                    {isHost && (
                        <HoldToConfirmButton
                            disabled={isSelectionPending || Boolean(surprisePlayerDraw)}
                            onConfirm={handleHostEndGame}
                            title={t('holdToConfirmAction', { action: t('endGameEarly') })}
                            className="w-full rounded border border-red-500/30 bg-red-600/20 px-4 py-2 text-sm font-bold text-red-400 transition-colors hover:text-white sm:w-auto"
                        >
                            {t('endGameEarly')}
                        </HoldToConfirmButton>
                    )}
                </div>
            )}

            {selectionError && !pendingSurpriseQuestion && <p role="alert" className="mb-3 text-sm text-red-400">{selectionError}</p>}
            {isSelectionPending && <p role="status" className="sr-only">{t('questionSelectionPending')}</p>}
            {allDone ? (
                <div className="flex flex-1 flex-col items-center justify-center text-center">
                    <h2 className="mb-6 text-2xl font-bold text-white theme-text md:text-4xl">
                        {isHost ? t('boardEmpty') : t('boardCompleteWaitingResults')}
                    </h2>
                    {isHost && (
                        <button
                            onClick={hasTopScoreTie ? () => setIsTieBreakerSetupOpen(true) : handleHostEndGame}
                            className="rounded-xl bg-purple-600 theme-primary px-6 py-3 text-lg font-black text-white theme-text shadow-lg shadow-purple-600/30 transition-transform hover:scale-105 hover:bg-purple-500 md:px-8 md:py-4 md:text-2xl"
                        >
                            {hasTopScoreTie ? t('determineWinner') : t('showFinalResults')}
                        </button>
                    )}
                </div>
            ) : (
                <div className="-mx-3 min-h-0 flex-1 overflow-x-auto overflow-y-hidden px-3 md:mx-0 md:px-0">
                    <div
                        className="grid h-full min-w-max gap-2 [grid-template-columns:repeat(var(--category-count),minmax(9rem,1fr))] md:min-w-0 md:gap-4 md:[grid-template-columns:repeat(var(--category-count),minmax(0,1fr))]"
                        style={{ '--category-count': categories.length }}
                    >
                        {categories.map((cat, i) => (
                            <div key={cat.id || i} className="flex min-h-0 flex-col gap-2 md:gap-4">
                                <CategoryTile category={cat} isHost={isHost} disabled={isSelectionPending || Boolean(surprisePlayerDraw)} t={t} />

                                <div
                                    className="grid min-h-0 flex-1 gap-2 md:gap-4"
                                    style={{ gridTemplateRows: `repeat(${maxQuestionCount}, minmax(0, 1fr))` }}
                                >
                                    {(cat.questions || []).map((q) => {
                                        const state = room.questionStates[q.id];
                                        const isAvailable = state === 'available';
                                        const canClickAvailableQuestion = isAvailable && !isSpectator && !surprisePlayerDraw && !isSelectionPending;
                                        const shouldShowAvailableQuestion = isAvailable && (canClickAvailableQuestion || isSpectator);
                                        const pulseId = room.questionPulse?.questionId === q.id ? room.questionPulse.id : 'idle';
                                        const isPulsed = pulseId !== 'idle';

                                        return (
                                            <button
                                                key={`${q.id}:${pulseId}`}
                                                disabled={!isAvailable || (!isSpectator && !canClickAvailableQuestion)}
                                                aria-busy={pendingQuestionId === q.id}
                                                onClick={() => {
                                                    if (!canClickAvailableQuestion || selectionPendingRef.current) return;

                                                    if (!isHost) {
                                                        pulseQuestion(q);
                                                        return;
                                                    }

                                                    if (q.isSurpriseQuestion && isHost) {
                                                        setSelectionError(null);
                                                        setPendingSurpriseQuestion({ cat, q });
                                                        return;
                                                    }

                                                    pickQuestion(cat, q);
                                                }}
                                                className={`
                                                    flex min-h-14 items-center justify-center rounded-lg font-mono text-xl font-black transition-all duration-200 md:min-h-0 md:text-4xl
                                                    ${isAvailable
                                                        ? (shouldShowAvailableQuestion
                                                            ? `bg-blue-800 theme-tile hover:bg-blue-700 text-yellow-400 theme-accent cursor-pointer shadow-[inset_0_-4px_0_0_rgba(0,0,0,0.3)] shadow-black hover:shadow-[0_0_18px_3px_rgba(59,130,246,0.55),inset_0_-4px_0_0_rgba(0,0,0,0.3)] ${isPulsed ? 'question-tile-pulse' : ''}`
                                                            : 'bg-blue-900/50 text-yellow-500/50 cursor-not-allowed border border-blue-800/30')
                                                        : 'bg-gray-400/10 border-2 border-slate-500/10 text-transparent cursor-default'
                                                    }
                                                `}
                                            >
                                                {pendingQuestionId === q.id
                                                    ? <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin md:h-7 md:w-7" />
                                                    : isAvailable && getBoardPoints(q)}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
