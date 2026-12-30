import BuzzSettings from '../../components/BuzzSettings';
import HostHint from '../../components/HostHint';
import useGameMoments from '../../hooks/useGameMoments';
import { soleLeader } from '../../utils/gameMoments';
import { LeaderboardScore, PersonalPoints, PointsFlash } from '../../components/GameEffects';
import { LobbyRecord } from '../../components/PackStatistics';
import useDeadlineClock from '../../hooks/useDeadlineClock';
import PlayerScoreDialog from '../../components/PlayerScoreDialog';
import { HistoryMessage } from '../../components/historyMessage';
import { compareHistoryEvents, validScore } from '../../utils/scoreHistory';
import PackThemeScope from '../../components/PackThemeScope';
import { getRoundCategories } from '../../utils/packRounds';
import { ANSWER_WINDOW_MS, LATE_BUZZ_WINDOW_MS, timestampMillis } from '../../utils/buzzerPolicy';
import { startGame } from '../../actions/roomActions';
import useGamePack from '../../hooks/useGamePack';
import useGameHistory from '../../hooks/useGameHistory';
import { updateRoom } from '../../actions/gameStorage';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { deleteField, doc } from 'firebase/firestore';
import { ArrowLeft, ArrowRight, Check, Copy, Crown, Gift, Link, Minus, Play, Pencil, Plus, Users, SlidersHorizontal, ScrollText, Swords, Trophy, X } from 'lucide-react';
import { HOST_AVATAR } from '../../constants';
import { appId, db } from '../../firebase';
import PackTitle from '../../components/PackTitle';
import HostRpsModal from '../../components/HostRpsModal';
import RetryableImage from '../../components/RetryableImage';
import useServerClock from '../../hooks/useServerClock';
import { getRoomAnalyticsSummary, trackEvent } from '../../services/analytics';
import { useLanguage } from '../../useLanguage';
import { closeHostRps, closePrizeModal, createHistoryItem, openPrizeModal, resolveHostRpsThrow, revealPrizeModal, startHostRps, submitHostRpsChoice } from '../../actions/gameActions';
import { getMediaKind, getMediaUrl, MEDIA_KINDS } from '../../services/imageStorage';
import { getStandingsEntries, hasDefinedFinalResults } from '../../utils/gameResults';
import ActiveQuestionView from './ActiveQuestionView';
import BoardView from './BoardView';
import ResultsView from './ResultsView';
import RoundBreakView from './RoundBreakView';

const getPlayerEntries = (players) => Object.entries(players).filter(([, player]) => !player.isHost);

const hasDefinedPrize = (prize) => (
    getMediaKind(prize?.hiddenMedia) === MEDIA_KINDS.IMAGE
    && getMediaKind(prize?.revealedMedia) === MEDIA_KINDS.IMAGE
);

const CONFETTI_COLORS = ['#facc15', '#22c55e', '#38bdf8', '#fb7185', '#a78bfa', '#f97316', '#f8fafc'];

function PrizeConfetti({ triggerKey }) {
    const canvasRef = useRef(null);

    useEffect(() => {
        if (!triggerKey) return undefined;

        const canvas = canvasRef.current;
        const context = canvas?.getContext('2d');
        if (!canvas || !context) return undefined;

        let frameId = 0;
        let isRunning = true;
        const pixelRatio = window.devicePixelRatio || 1;
        const resize = () => {
            canvas.width = Math.floor(window.innerWidth * pixelRatio);
            canvas.height = Math.floor(window.innerHeight * pixelRatio);
            canvas.style.width = `${window.innerWidth}px`;
            canvas.style.height = `${window.innerHeight}px`;
            context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        };

        resize();
        window.addEventListener('resize', resize);

        const particles = Array.from({ length: 150 }, () => {
            const angle = (-115 + Math.random() * 50) * (Math.PI / 180);
            const speed = 9 + Math.random() * 13;
            const drift = (Math.random() - 0.5) * 3.5;

            return {
                x: window.innerWidth / 2,
                y: window.innerHeight + 8,
                vx: (Math.cos(angle) * speed) + drift,
                vy: Math.sin(angle) * speed,
                width: 5 + Math.random() * 8,
                height: 8 + Math.random() * 14,
                color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
                rotation: Math.random() * Math.PI,
                rotationSpeed: (Math.random() - 0.5) * 0.36,
                gravity: 0.24 + Math.random() * 0.12,
                drag: 0.988 + Math.random() * 0.006,
                opacity: 1
            };
        });

        const startedAt = performance.now();
        const draw = (timestamp) => {
            if (!isRunning) return;

            const elapsed = timestamp - startedAt;
            context.clearRect(0, 0, window.innerWidth, window.innerHeight);

            particles.forEach((particle) => {
                particle.vx *= particle.drag;
                particle.vy = (particle.vy * particle.drag) + particle.gravity;
                particle.x += particle.vx;
                particle.y += particle.vy;
                particle.rotation += particle.rotationSpeed;
                particle.opacity = Math.max(0, 1 - Math.max(0, elapsed - 1800) / 1000);

                context.save();
                context.globalAlpha = particle.opacity;
                context.translate(particle.x, particle.y);
                context.rotate(particle.rotation);
                context.fillStyle = particle.color;
                context.fillRect(-particle.width / 2, -particle.height / 2, particle.width, particle.height);
                context.restore();
            });

            if (elapsed < 3000 || particles.some((particle) => particle.y < window.innerHeight + 40 && particle.opacity > 0)) {
                frameId = window.requestAnimationFrame(draw);
            } else {
                context.clearRect(0, 0, window.innerWidth, window.innerHeight);
            }
        };

        frameId = window.requestAnimationFrame(draw);

        return () => {
            isRunning = false;
            window.cancelAnimationFrame(frameId);
            window.removeEventListener('resize', resize);
            context.clearRect(0, 0, window.innerWidth, window.innerHeight);
        };
    }, [triggerKey]);

    return <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-[60]" aria-hidden="true" />;
}

const formatBuzzDelta = (deltaMs) => `+${(deltaMs / 1000).toFixed(2)}s`;

const getPlayerAvatar = (player) => (player.isHost ? HOST_AVATAR : player.avatar);

const getPlayerNameStyle = (name = '') => {
    const characterCount = Array.from(name).length;
    if (characterCount <= 14) return undefined;

    return {
        fontSize: `${Math.max(12, Math.min(16, 224 / characterCount))}px`
    };
};

const getBuzzDeltaLabel = (room, playerId, now) => {
    if (
        !room.activeQuestionId
        || room.answerRevealed
        || !room.buzzedPlayerId
        || !room.buzzTimestamp
        || room.buzzedPlayerId === playerId
    ) {
        return null;
    }

    const answerElapsed = now - timestampMillis(room.buzzTimestamp);
    if (answerElapsed < 0 || answerElapsed > ANSWER_WINDOW_MS) return null;

    const attempt = room.buzzAttempts?.[playerId];
    if (attempt?.questionId !== room.activeQuestionId) return null;

    const deltaMs = [1, 2].includes(room.buzzerPolicyVersion) ? attempt.deltaMs : Number(attempt.clickedAt) - room.buzzTimestamp;
    if (deltaMs <= 0 || deltaMs > LATE_BUZZ_WINDOW_MS) return null;

    return formatBuzzDelta(deltaMs);
};

function ScoreEditorModal({ players, roomRef, host, onClose, t }) {
    const playerEntries = getPlayerEntries(players);
    const [scores, setScores] = useState(() => Object.fromEntries(
        playerEntries.map(([playerId, player]) => [playerId, String(player.score || 0)])
    ));
    const [isSaving, setIsSaving] = useState(false);
    const hasInvalidScore = playerEntries.some(([playerId, player]) => !validScore(scores[playerId] ?? String(player.score || 0)));

    const changeScore = (playerId, value) => {
        if (/^-?\d*$/.test(value)) setScores((previous) => ({ ...previous, [playerId]: value }));
    };

    const handleSave = async () => {
        if (isSaving || hasInvalidScore) return;
        const update = {};
        const historyItems = [];

        playerEntries.forEach(([playerId, player]) => {
            const normalizedScore = Number(scores[playerId] ?? player.score ?? 0);
            const previousScore = player.score || 0;

            if (normalizedScore !== previousScore) {
                update[`players.${playerId}.score`] = normalizedScore;
                historyItems.push(createHistoryItem({
                    type: 'score_set',
                    actorId: host.id,
                    actorName: host.name,
                    message: t('historyScoreSet', {
                        actorName: host.name,
                        playerName: player.name,
                        previousScore,
                        nextScore: normalizedScore
                    }),
                    details: {
                        playerId,
                        actorName: host.name,
                        playerName: player.name,
                        previousScore,
                        nextScore: normalizedScore,
                        delta: normalizedScore - previousScore
                    }
                }));
            }
        });

        if (historyItems.length === 0) {
            onClose();
            return;
        }

        setIsSaving(true);
        await updateRoom(roomRef, {
            ...update,
            history: [...historyItems]
        });
        setIsSaving(false);
        onClose();
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 sm:p-6">
            <div className="w-full max-w-lg rounded-xl border border-slate-700 theme-border bg-slate-900 theme-room-background shadow-2xl">
                <div className="flex items-center justify-between border-b border-slate-800 theme-border p-5">
                    <h2 className="text-xl font-bold text-white theme-text">{t('advancedScoreEditor')}</h2>
                    <button onClick={onClose} className="text-slate-500 hover:text-white">
                        <X size={22} />
                    </button>
                </div>
                <div className="max-h-[60vh] space-y-3 overflow-y-auto p-3 sm:p-5">
                    {playerEntries.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-slate-700 theme-border p-8 text-center text-slate-500">
                            {t('noPlayersForScoreEditor')}
                        </div>
                    ) : (
                        playerEntries.map(([playerId, player]) => {
                            const value = scores[playerId] ?? String(player.score || 0);
                            const valid = validScore(value);
                            const score = Number(value);
                            return (
                                <div key={playerId} className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-slate-800 theme-border bg-slate-950 theme-surface p-2 sm:gap-4 sm:p-3">
                                    <label htmlFor={`all-player-score-${playerId}`} className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
                                        <span className="shrink-0 text-2xl">{player.avatar}</span>
                                        <span className="truncate font-bold text-slate-100" title={player.name}>{player.name}</span>
                                    </label>
                                    <div className="flex w-40 shrink-0 items-center overflow-hidden rounded-xl border border-slate-700 theme-border bg-slate-950 theme-surface focus-within:border-blue-500 sm:w-48">
                                        <button type="button" onClick={() => changeScore(playerId, String(score - 100))}
                                            disabled={isSaving || !valid || !Number.isSafeInteger(score - 100)}
                                            aria-label={`${t('scoreSubtract100')}: ${player.name}`}
                                            className="flex shrink-0 items-center justify-center self-stretch p-2.5 hover:bg-slate-800 disabled:opacity-50"><Minus size={18} /></button>
                                        <input id={`all-player-score-${playerId}`} type="number" step="1" value={value}
                                            onChange={(event) => changeScore(playerId, event.target.value)}
                                            onKeyDown={(event) => { if (['e', 'E', '.', '+'].includes(event.key)) event.preventDefault(); }}
                                            disabled={isSaving} aria-invalid={!valid} aria-describedby={hasInvalidScore ? 'all-player-score-validation' : undefined}
                                            className="min-w-0 w-full bg-transparent py-3 text-center font-mono font-bold text-yellow-400 theme-accent outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
                                        <button type="button" onClick={() => changeScore(playerId, String(score + 100))}
                                            disabled={isSaving || !valid || !Number.isSafeInteger(score + 100)}
                                            aria-label={`${t('scoreAdd100')}: ${player.name}`}
                                            className="flex shrink-0 items-center justify-center self-stretch p-2.5 hover:bg-slate-800 disabled:opacity-50"><Plus size={18} /></button>
                                    </div>
                                </div>
                            );
                        })
                    )}
                    {hasInvalidScore && <p id="all-player-score-validation" role="alert" className="text-sm text-red-300">{t('scoreEditInvalid')}</p>}
                </div>
                <div className="flex justify-end gap-3 border-t border-slate-800 theme-border p-5">
                    <button onClick={onClose} className="rounded-lg border border-slate-700 theme-border px-4 py-2 font-bold text-slate-300 theme-muted hover:bg-slate-800">
                        {t('cancel')}
                    </button>
                    <button
                        onClick={handleSave}
                        disabled={isSaving || hasInvalidScore || playerEntries.length === 0}
                        className="rounded-lg bg-blue-600 theme-primary px-5 py-2 font-bold text-white theme-text hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-500"
                    >
                        {isSaving ? t('saving') : t('saveScores')}
                    </button>
                </div>
            </div>
        </div>
    );
}

function HistoryModal({ room, gameId, onClose, t }) {
    const { items, loading, error, hasMore, loadMore, retry } = useGameHistory(gameId, room.dataVersion === 2);
    const sortedHistory = room.dataVersion === 2 ? items : [...(room.history || [])].sort(compareHistoryEvents);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6">
            <div className="w-full max-w-2xl rounded-xl border border-slate-700 theme-border bg-slate-900 theme-room-background shadow-2xl">
                <div className="flex items-center justify-between border-b border-slate-800 theme-border p-5">
                    <h2 className="text-xl font-bold text-white theme-text">{t('gameHistory')}</h2>
                    <button onClick={onClose} className="text-slate-500 hover:text-white">
                        <X size={22} />
                    </button>
                </div>
                <div className="max-h-[65vh] overflow-y-auto p-5">
                    {loading && <p className="mb-3 text-slate-400 theme-muted">{t('gameDataLoading')}</p>}
                    {error && <button onClick={retry} className="mb-3 text-red-300">{t('historyLoadFailed')} {t('gameDataRetry')}</button>}
                    {sortedHistory.length === 0 && !loading && !error ? (
                        <div className="rounded-lg border border-dashed border-slate-700 theme-border p-8 text-center text-slate-500">
                            {t('historyEmpty')}
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {sortedHistory.map((item) => (
                                <div key={item.id} className="rounded-lg border border-slate-800 theme-border bg-slate-950 theme-surface p-4">
                                    <div className="mb-1 flex items-center justify-between gap-4 text-xs uppercase tracking-widest text-slate-500">
                                        <span>{item.actorName || t('hostLabel')}</span>
                                        <time dateTime={new Date(item.timestamp || 0).toISOString()}>
                                            {new Date(item.timestamp || 0).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}
                                        </time>
                                    </div>
                                    <div className="text-sm font-medium text-slate-200"><HistoryMessage item={item} t={t} /></div>
                                </div>
                            ))}
                        </div>
                    )}
                    {hasMore && <button onClick={loadMore} disabled={loading} className="mt-4 rounded-lg bg-slate-800 theme-surface px-4 py-2 text-white theme-text disabled:opacity-50">{t('historyLoadMore')}</button>}
                </div>
            </div>
        </div>
    );
}

function LobbyLeaveConfirmModal({ isLeaving, onCancel, onConfirm, t }) {
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6" role="dialog" aria-modal="true" aria-labelledby="leave-lobby-title">
            <div className="w-full max-w-md rounded-xl border border-slate-700 theme-border bg-slate-900 theme-room-background shadow-2xl">
                <div className="flex items-center justify-between border-b border-slate-800 theme-border p-5">
                    <h2 id="leave-lobby-title" className="text-xl font-bold text-white theme-text">{t('leaveLobbyConfirmTitle')}</h2>
                    <button onClick={onCancel} disabled={isLeaving} className="text-slate-500 hover:text-white disabled:opacity-50" aria-label={t('cancel')}>
                        <X size={22} />
                    </button>
                </div>
                <div className="p-5 text-slate-300 theme-muted">
                    {t('leaveLobbyConfirmDescription')}
                </div>
                <div className="flex justify-end gap-3 border-t border-slate-800 theme-border p-5">
                    <button onClick={onCancel} disabled={isLeaving} className="rounded-lg border border-slate-700 theme-border px-4 py-2 font-bold text-slate-300 theme-muted hover:bg-slate-800 disabled:opacity-50">
                        {t('cancel')}
                    </button>
                    <button onClick={onConfirm} disabled={isLeaving} className="rounded-lg bg-red-600 px-5 py-2 font-bold text-white theme-text hover:bg-red-500 disabled:bg-slate-700 disabled:text-slate-500">
                        {isLeaving ? t('leavingLobby') : t('leave')}
                    </button>
                </div>
            </div>
        </div>
    );
}

function LeaderboardContent({ room, isHost, viewerId, now, onEditScore, t, moment, scores, confirmation }) {
    const list = useRef(null);
    const positions = useRef(new Map());
    const leader = soleLeader(room.players);
    useLayoutEffect(() => {
        if (confirmation === 'waiting') return;
        const animate = confirmation === 'live' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const rows = Array.from(list.current.children, node => [node, node.offsetTop]);
        for (const [node, top] of rows) {
            const previous = positions.current.get(node);
            if (animate && previous != null && previous !== top) {
                node.animate?.([{ transform: 'translateY(' + (previous - top) + 'px)' }, { transform: 'translateY(0)' }],
                    { duration: 320, easing: 'cubic-bezier(.2,.8,.25,1)' });
            }
        }
        positions.current = new Map(rows);
    }, [room.players, confirmation]);
    return (
        <div ref={list} className="relative space-y-1 p-2">
            {getStandingsEntries(room.players)
                .map(([pid, player]) => {
                    const buzzDeltaLabel = getBuzzDeltaLabel(room, pid, now);
                    const playerNameStyle = getPlayerNameStyle(player.name);
                    const isSelf = !isHost && pid === viewerId;
                    const change = moment?.changes.get(pid);
                    const transition = scores.get(pid);

                    return (
                        <div key={pid} className={`group relative flex items-center justify-between rounded-lg border p-3 ${room.currentTurn === pid ? 'theme-current-player bg-blue-900/30 border-blue-500/50 shadow-[inset_2px_0_0_0_#3b82f6]' : 'bg-slate-800/50 theme-surface border-transparent'}`}>
                            {transition && <span key={'tint-' + transition.key} aria-hidden
                                className={'rush-score-tint pointer-events-none absolute inset-0 rounded-[inherit] border-2 ' +
                                    (transition.delta > 0 ? 'border-emerald-400 bg-emerald-500/25' : 'border-red-400 bg-red-500/25')} />}
                            {leader === pid && <Crown size={16} fill="currentColor" aria-label={t('rushLeader')}
                                className={'absolute left-1 top-1 z-10 text-yellow-300 ' + (moment?.crown === pid ? 'rush-crown' : '')} />}
                            {change && <span key={moment.key} className={'pointer-events-none absolute right-10 top-1 z-10 rush-' + (change.verdict || 'edit')}>
                                <PointsFlash change={change} />
                            </span>}
                            <div className="relative flex min-w-0 items-center gap-2 pr-2">
                                <span className={'relative flex h-8 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-transparent ' + (moment?.buzz === pid ? 'rush-buzz' : '')}>
                                    <span className={`absolute inset-0 flex items-center justify-center rounded-lg text-2xl transition-all duration-200 ${isSelf ? 'bg-slate-900/40 ring-1 ring-inset ring-slate-400/30' : ''} ${buzzDeltaLabel ? 'scale-90 opacity-0' : 'scale-100 opacity-100'}`}>
                                        {player.avatar}
                                    </span>
                                    <span className={`absolute inset-0 flex items-center justify-center rounded-lg bg-yellow-400/10 px-1 font-mono text-xs font-black text-yellow-300 ring-1 ring-inset ring-yellow-300/25 transition-all duration-200 ${buzzDeltaLabel ? 'scale-100 opacity-100' : 'scale-90 opacity-0'}`}>
                                        {buzzDeltaLabel}
                                    </span>
                                </span>
                                <div className="min-w-0">
                                    <div
                                        className={`font-bold leading-tight ${playerNameStyle ? 'whitespace-nowrap' : 'truncate'} ${room.currentTurn === pid ? 'text-blue-300' : 'text-slate-200'}`}
                                        style={playerNameStyle}
                                    >
                                        {player.name}
                                    </div>
                                    <LeaderboardScore score={player.score} transition={transition} confirmation={confirmation} t={t} />
                                </div>
                            </div>
                            {isHost && (
                                <button type="button" onClick={() => onEditScore(pid)}
                                    className="rounded-lg p-2 text-slate-400 theme-muted hover:bg-slate-700 hover:text-yellow-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
                                    aria-label={t('editPlayerScore', { playerName: player.name })} title={t('editPlayerScore', { playerName: player.name })}>
                                    <Pencil size={16} />
                                </button>
                            )}
                        </div>
                    );
                })}
        </div>
    );
}

function EditAllScoresButton({ onClick, t }) {
    return (
        <button type="button" onClick={onClick}
            className="shrink-0 rounded-lg border border-slate-700 theme-border p-2 text-slate-300 theme-muted hover:bg-slate-800"
            title={t('advancedScoreEditor')} aria-label={t('advancedScoreEditor')}>
            <SlidersHorizontal size={18} />
        </button>
    );
}

function MobileLeaderboardDrawer({ room, isHost, viewerId, now, onEditScore, onEditAllScores, onClose, t, moment, scores, confirmation }) {
    return (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-labelledby="mobile-leaderboard-title">
            <button
                type="button"
                className="absolute inset-0 h-full w-full bg-black/60"
                onClick={onClose}
                aria-label={t('closeLeaderboard', { title: t('leaderboard') })}
            />
            <aside className="absolute right-0 top-0 flex h-full w-[min(20rem,calc(100vw-2rem))] flex-col border-l border-slate-700 theme-border bg-slate-900 theme-room-background shadow-2xl">
                <div className="flex items-center justify-between border-b border-slate-800 theme-border bg-slate-950/80 theme-surface p-4">
                    <h2 id="mobile-leaderboard-title" className="theme-secondary break-words text-xs font-black uppercase tracking-widest text-slate-300">{t('leaderboard')}</h2>
                    <div className="flex shrink-0 items-center gap-2">
                        {isHost && <EditAllScoresButton onClick={onEditAllScores} t={t} />}
                        <button onClick={onClose} className="rounded-lg border border-slate-700 theme-border p-2 text-slate-300 theme-muted hover:bg-slate-800" aria-label={t('closeLeaderboard', { title: t('leaderboard') })}>
                            <X size={18} />
                        </button>
                    </div>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto">
                    <LeaderboardContent
                        moment={moment} scores={scores} confirmation={confirmation}
                        room={room}
                        isHost={isHost}
                        viewerId={viewerId}
                        now={now}
                        onEditScore={onEditScore}
                        t={t}
                    />
                </div>
            </aside>
        </div>
    );
}

function PrizeModal({ room, roomRef, isHost, t }) {
    const prize = room.pack?.prize;
    const modal = room.prizeModal;
    if (!modal || !hasDefinedPrize(prize)) return null;

    const isRevealed = modal.status === 'revealed';
    const confettiKey = modal.revealedAt || 0;
    const media = isRevealed ? prize.revealedMedia : prize.hiddenMedia;
    const imageUrl = getMediaUrl(media, 'game');

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-black/40 p-4 backdrop-blur-sm md:p-8">
            <div className="theme-prize-frame relative flex h-full max-h-[48rem] w-full max-w-5xl flex-col items-center justify-center gap-5 text-center">
                <h2 className="relative z-10 text-5xl font-black uppercase tracking-wide text-yellow-300 drop-shadow-[0_5px_18px_rgba(0,0,0,0.75)] md:text-8xl">
                    {t('prizeTitle')}
                </h2>
                {isRevealed && <PrizeConfetti key={confettiKey} triggerKey={confettiKey} />}
                <div className="relative flex min-h-0 w-full flex-1 items-center justify-center">
                    <RetryableImage
                        src={imageUrl}
                        alt={t('prizeTitle')}
                        imageClassName={`relative z-10 max-h-full max-w-full rounded-lg object-contain ${isRevealed ? 'prize-image--revealed' : ''}`}
                        fallbackClassName="relative z-10 h-full w-full max-w-3xl rounded-lg"
                    />
                </div>
                {isHost && (
                    <div className="relative z-10 flex flex-wrap items-center justify-center gap-3">
                        {!isRevealed && (
                            <button
                                type="button"
                                onClick={() => revealPrizeModal(roomRef)}
                                className="rounded-xl bg-yellow-400 theme-primary px-6 py-3 text-lg font-black text-slate-950 shadow-lg shadow-yellow-950/40 transition-colors hover:bg-yellow-300"
                            >
                                {t('revealPrize')}
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => closePrizeModal(roomRef)}
                            className="rounded-xl border border-slate-500 bg-slate-950/80 px-6 py-3 text-lg font-black text-slate-100 shadow-lg shadow-black/40 transition-colors hover:bg-slate-800"
                        >
                            {t('closePrizeForEveryone')}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

function CategoryPreviewView({ room, roomRef, isHost, t }) {
    const categories = getRoundCategories(room.pack, room.currentRoundIndex || 0);
    const roomIndex = Math.min(Math.max(Number(room.categoryPreviewIndex) || 0, 0), Math.max(categories.length - 1, 0));
    const [displayedIndex, setDisplayedIndex] = useState(roomIndex);
    const [isLeaving, setIsLeaving] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const category = categories[displayedIndex] || categories[0];
    const isLastCategory = roomIndex >= categories.length - 1;

    useEffect(() => {
        if (roomIndex === displayedIndex) return undefined;

        setIsLeaving(true);
        const timeoutId = window.setTimeout(() => {
            setDisplayedIndex(roomIndex);
            setIsLeaving(false);
        }, 280);

        return () => window.clearTimeout(timeoutId);
    }, [displayedIndex, roomIndex]);

    const handleAdvance = async () => {
        try {
            setIsSaving(true);
            await updateRoom(roomRef, isLastCategory
                ? { status: 'playing' }
                : { categoryPreviewIndex: roomIndex + 1 }
            );
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="flex h-full min-h-[24rem] flex-1 items-center justify-center p-4 text-center">
            <div className="flex w-full flex-col items-center gap-10">
                <div
                    key={category?.id || displayedIndex}
                    className={`category-preview-name ${isLeaving ? 'category-preview-name--leaving' : ''}`}
                    aria-live="polite"
                >
                    {category?.name || t('categoryFallback')}
                    {isHost && <HostHint value={category?.hostHint} t={t} variant="category" />}
                </div>
                {isHost && (
                    <button
                        type="button"
                        onClick={handleAdvance}
                        disabled={isSaving}
                        className="inline-flex items-center justify-center gap-3 rounded-xl bg-yellow-400 theme-primary px-6 py-3 text-lg font-black text-slate-950 shadow-lg shadow-yellow-950/40 transition-colors hover:bg-yellow-300 disabled:cursor-wait disabled:bg-slate-700 disabled:text-slate-500 md:px-8 md:py-4 md:text-2xl"
                    >
                        {isLastCategory ? (
                            <>
                                <Play size={22} /> {t('showGameField')}
                            </>
                        ) : (
                            <>
                                <ArrowRight size={22} /> {t('nextCategory')}
                            </>
                        )}
                    </button>
                )}
            </div>
        </div>
    );
}

function GameRoomContent({ room, roomCode, user, confirmation, onPrepareRoomExit, onLeaveRoom, showDefinedFinalResults = false }) {
    const { moment, scores } = useGameMoments(room, confirmation);
    const personalScore = scores.get(user.uid);
    const { t } = useLanguage();
    const invitationCode = room.roomCode || roomCode;
    const isHost = user.uid === room.hostId;
    const isSpectator = !isHost && !room.players?.[user.uid];
    const mobilePlayer = moment?.changes.has(user.uid) ? user.uid :
        moment?.changes.size === 1 ? moment.changes.keys().next().value : null;
    const roomRef = useMemo(() => doc(db, 'artifacts', appId, 'public', 'data', 'rooms', roomCode), [roomCode]);
    const initialQuestion = useRef(room.activeQuestionId);
    const showResults = room.status === 'finished'
        || (isSpectator && showDefinedFinalResults && hasDefinedFinalResults(room));
    const localBuzzActive = room.buzzerPolicyVersion === 2 && room.activeQuestionId && room.buzzerRoundId
        && !room.buzzedPlayerId && !room.answerRevealed;
    const clockEnabled = !localBuzzActive && !showResults && ['category_preview', 'playing', 'round_break'].includes(room.status);
    const { offsetMs, lastSyncedAt, serverNow, syncClock, ready, roundTripMs } = useServerClock(user.uid, { enabled: clockEnabled });
    const answerStartedAt = timestampMillis(room.buzzTimestamp);
    const now = useDeadlineClock(room.buzzedPlayerId && answerStartedAt && !room.answerRevealed
        ? [answerStartedAt, answerStartedAt + ANSWER_WINDOW_MS] : [], serverNow, lastSyncedAt);
    const [copiedRoomCode, setCopiedRoomCode] = useState(false);
    const [copiedJoinLink, setCopiedJoinLink] = useState(false);
    const [isScoreEditorOpen, setIsScoreEditorOpen] = useState(false);
    const [scorePlayerId, setScorePlayerId] = useState(null);
    const [isHistoryOpen, setIsHistoryOpen] = useState(false);
    const [isLeaderboardOpen, setIsLeaderboardOpen] = useState(false);
    const [isHostRpsSetupOpen, setIsHostRpsSetupOpen] = useState(false);
    const [isLeaveLobbyConfirmOpen, setIsLeaveLobbyConfirmOpen] = useState(false);
    const [isLeavingLobby, setIsLeavingLobby] = useState(false);
    const hostName = room.players[user.uid]?.name || user.displayName || t('hostLabel');
    const host = { id: user.uid, name: hostName };
    const hasPrize = hasDefinedPrize(room.pack?.prize);
    const canLeaveLobby = room.status === 'lobby' && !isHost && Boolean(room.players?.[user.uid]);
    const canOpenHostRps = isHost
        && room.status === 'playing'
        && !room.activeQuestionId
        && !room.surprisePlayerDraw
        && !room.hostRps
        && !room.tieBreaker?.status
        && Object.keys(room.players || {}).length >= 2;
    const canOpenPrize = isHost
        && room.status === 'playing'
        && hasPrize
        && !room.activeQuestionId
        && !room.surprisePlayerDraw
        && !room.hostRps?.status
        && !room.tieBreaker?.status
        && !room.prizeModal;
    const clockSyncKey = lastSyncedAt ?? offsetMs;

    useEffect(() => {
        if (clockEnabled) syncClock();
    }, [clockEnabled, room.activeQuestionId, room.status, syncClock]);

    useEffect(() => {
        if (room.activeQuestionId || room.hostRps || room.tieBreaker?.status) {
            setIsHostRpsSetupOpen(false);
        }
    }, [room.activeQuestionId, room.hostRps, room.tieBreaker?.status]);

    const leaveRoom = async () => {
        onLeaveRoom();
    };

    const handleLeaveLobbyPlayer = async () => {
        if (!canLeaveLobby || isLeavingLobby) return;

        onPrepareRoomExit?.(roomCode);
        setIsLeavingLobby(true);
        try {
            await updateRoom(roomRef, {
                [`players.${user.uid}`]: deleteField()
            });
            onLeaveRoom({ clearRemembered: true });
        } catch (err) {
            console.error("Leave lobby error:", err);
            onPrepareRoomExit?.(null);
            setIsLeavingLobby(false);
        }
    };

    const [isStarting, setIsStarting] = useState(false);
    const handleStartGame = async () => {
        if (isStarting) return;
        setIsStarting(true);
        try {
            const startedRoom = await startGame(roomRef, host, t);
            if (startedRoom) trackEvent('game_started', getRoomAnalyticsSummary(startedRoom));
        } catch (error) {
            console.error('Failed to start game:', error);
            alert(t('gameStartFailed'));
        } finally {
            setIsStarting(false);
        }
    };

    const handleStartHostRps = async (playerIds, mode) => {
        await startHostRps(roomRef, playerIds, mode);
        setIsHostRpsSetupOpen(false);
    };

    const handleTrueCompetitiveModeChange = async (event) => {
        if (!isHost || room.status !== 'lobby') return;
        await updateRoom(roomRef, { trueCompetitiveMode: event.target.checked });
    };

    const handleCopyRoomCode = async () => {
        try {
            await navigator.clipboard.writeText(invitationCode);
            setCopiedRoomCode(true);
            window.setTimeout(() => setCopiedRoomCode(false), 1600);
        } catch (err) {
            console.error("Copy room code error:", err);
        }
    };

    const handleCopyJoinLink = async () => {
        try {
            const joinUrl = new URL(window.location.href);
            joinUrl.searchParams.delete('game');
            joinUrl.searchParams.set('room', invitationCode);
            await navigator.clipboard.writeText(joinUrl.toString());
            setCopiedJoinLink(true);
            window.setTimeout(() => setCopiedJoinLink(false), 1600);
        } catch (err) {
            console.error("Copy join link error:", err);
        }
    };

    if (room.status === 'lobby') {
        return (
            <div className="theme-room-background min-h-screen flex flex-col items-center justify-center p-6 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-800 via-slate-900 to-black">
                {isHost && isHistoryOpen && <HistoryModal room={room} gameId={roomCode} onClose={() => setIsHistoryOpen(false)} t={t} />}
                {isLeaveLobbyConfirmOpen && (
                    <LobbyLeaveConfirmModal
                        isLeaving={isLeavingLobby}
                        onCancel={() => setIsLeaveLobbyConfirmOpen(false)}
                        onConfirm={handleLeaveLobbyPlayer}
                        t={t}
                    />
                )}
                {isHost && (
                    <div className="absolute top-4 left-4">
                        <button onClick={leaveRoom} className="text-slate-400 theme-muted hover:text-white flex items-center gap-2">
                            <ArrowLeft size={20} /> {t('leave')}
                        </button>
                    </div>
                )}

                <div className="text-center mb-12">
                    <h2 className="text-slate-400 theme-muted uppercase tracking-widest text-sm mb-2 font-bold">{t('roomCode')}</h2>
                    <div className="flex items-center justify-center">
                        <div className="theme-room-code text-7xl font-black font-mono tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-purple-500 bg-slate-800 theme-surface px-6 py-5 rounded-2xl border border-slate-700 theme-border shadow-2xl">
                            {invitationCode}
                        </div>
                    </div>
                    <div className="mt-4 flex flex-col sm:flex-row items-center justify-center gap-4 sm:gap-8">
                        <button
                            onClick={handleCopyRoomCode}
                            className="bg-slate-800 theme-surface hover:bg-slate-700 border border-slate-700 theme-border text-slate-200 px-5 py-3 rounded-xl font-bold inline-flex items-center justify-center gap-2 transition-colors shadow-lg"
                        >
                            {copiedRoomCode ? (
                                <>
                                    <Check size={20} className="text-green-400 theme-positive" /> {t('roomCodeCopied')}
                                </>
                            ) : (
                                <>
                                    <Copy size={20} /> {t('copyRoomCode')}
                                </>
                            )}
                        </button>
                        <button
                            onClick={handleCopyJoinLink}
                            className="bg-slate-800 theme-surface hover:bg-slate-700 border border-slate-700 theme-border text-slate-200 px-5 py-3 rounded-xl font-bold inline-flex items-center justify-center gap-2 transition-colors shadow-lg"
                        >
                            {copiedJoinLink ? (
                                <>
                                    <Check size={20} className="text-green-400 theme-positive" /> {t('joinLinkCopied')}
                                </>
                            ) : (
                                <>
                                    <Link size={20} /> {t('copyJoinLink')}
                                </>
                            )}
                        </button>
                    </div>
                </div>

                <div className="mb-6 w-full max-w-2xl rounded-xl border border-slate-700 theme-border bg-slate-900/70 theme-surface p-4 text-center">
                    <div className="mb-1 text-xs font-black uppercase tracking-widest text-slate-500">
                        {t('pickedQuestionPack')}
                    </div>
                    <div className="text-lg font-bold text-blue-300">
                        <PackTitle pack={room.pack} iconClassName="text-xl" />
                    </div>
                    <LobbyRecord gameId={roomCode} />
                </div>

                <div className="mb-6 w-full max-w-2xl rounded-2xl border border-slate-700 theme-border bg-slate-800/50 theme-surface p-6 backdrop-blur-sm">
                    <h3 className="mb-4 flex items-center gap-2 text-xl font-bold">
                        <Swords className="text-red-400" /> {t('gameMode')}
                    </h3>
                    <label className={`flex flex-col gap-3 rounded-lg border border-slate-700 theme-border bg-slate-900 theme-room-background p-4 sm:flex-row sm:items-center ${isHost ? 'cursor-pointer hover:border-slate-600' : 'cursor-default'}`}>
                        <span className="min-w-0 flex-1">
                            <span className="block font-bold text-white theme-text">{t('trueCompetitiveMode')}</span>
                            <span className="mt-1 block text-sm text-slate-400 theme-muted">{t('trueCompetitiveModeDescription')}</span>
                        </span>
                        <span className="relative inline-flex h-7 w-12 shrink-0 items-center">
                            <input
                                type="checkbox"
                                checked={Boolean(room.trueCompetitiveMode)}
                                onChange={handleTrueCompetitiveModeChange}
                                disabled={!isHost}
                                className="peer sr-only"
                            />
                            <span className="absolute inset-0 rounded-full bg-slate-700 theme-raised transition-colors peer-checked:bg-red-600 peer-disabled:opacity-50" />
                            <span className="absolute left-1 h-5 w-5 rounded-full bg-white transition-transform peer-checked:translate-x-5 peer-disabled:opacity-80" />
                        </span>
                    </label>
                    {room.buzzerPolicyVersion === 2 && <BuzzSettings room={room} isHost={isHost && !isStarting} t={t}
                        onSave={buzzSettings => updateRoom(roomRef, { buzzSettings })} />}
                </div>

                <div className="w-full max-w-2xl bg-slate-800/50 theme-surface p-6 rounded-2xl border border-slate-700 theme-border backdrop-blur-sm">
                    <div className="flex items-center justify-between mb-6 border-b border-slate-700 theme-border pb-4">
                        <h3 className="text-xl font-bold flex items-center gap-2">
                            <Users className="text-blue-400" /> {t('playersCount', { count: Object.keys(room.players).length - 1 })}
                        </h3>
                        {isHost && (
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => setIsHistoryOpen(true)}
                                    className="rounded-lg border border-slate-700 theme-border p-2 text-slate-300 theme-muted hover:bg-slate-700"
                                    title={t('gameHistory')}
                                >
                                    <ScrollText size={18} />
                                </button>
                                <button
                                    onClick={handleStartGame}
                                    disabled={isStarting || Object.keys(room.players).length < 2} // need at least 1 player + host
                                    className="theme-primary bg-green-600 hover:bg-green-500 disabled:opacity-50 text-white theme-text px-6 py-2 rounded-lg font-bold flex items-center gap-2 transition-all shadow-lg shadow-green-600/20"
                                >
                                    <Play size={18} /> {t('startGame')}
                                </button>
                            </div>
                        )}
                        {canLeaveLobby && (
                            <button
                                onClick={() => setIsLeaveLobbyConfirmOpen(true)}
                                className="rounded-lg border border-red-500/60 px-4 py-2 font-bold text-red-200 hover:bg-red-500/10 hover:text-red-100"
                            >
                                {t('leave')}
                            </button>
                        )}
                    </div>

                    <div className="flex flex-wrap gap-3">
                        {getPlayerEntries(room.players).map(([playerId, p]) => (
                            <div key={playerId} className="px-4 py-2 rounded-full border font-medium flex items-center gap-2 bg-slate-700 theme-raised border-slate-600 text-white theme-text">
                                <span className="text-xl">{getPlayerAvatar(p)}</span> {p.name}
                            </div>
                        ))}
                        {Object.keys(room.players).length === 1 && (
                            <div className="w-full text-center p-8 text-slate-500 italic">
                                {t('waitingForPlayers')}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    if (showResults) {
        const statsMode = isHost ? 'finish' : isSpectator ? 'record' : 'status';
        return <ResultsView gameId={roomCode} room={room} leaveRoom={leaveRoom}
            statsMode={room.status === 'finished' ? statsMode : null} confirmed={confirmation === 'live'}
            live={moment?.entered === 'finished'} />;
    }

    if (room.status === 'round_break' || room.status === 'category_preview' || room.status === 'playing') {
        return (
            <div className="min-h-screen flex flex-col bg-slate-900 theme-room-background overflow-hidden">
                {isHost && scorePlayerId && <PlayerScoreDialog key={roomCode + ':' + scorePlayerId}
                    room={room} roomRef={roomRef} playerId={scorePlayerId} host={host}
                    onClose={() => setScorePlayerId(null)} t={t} />}
                {isHost && isScoreEditorOpen && (
                    <ScoreEditorModal
                        players={room.players}
                        roomRef={roomRef}
                        host={host}
                        onClose={() => setIsScoreEditorOpen(false)}
                        t={t}
                    />
                )}
                {isHost && isHistoryOpen && <HistoryModal room={room} gameId={roomCode} onClose={() => setIsHistoryOpen(false)} t={t} />}
                <HostRpsModal
                    players={room.players}
                    hostRps={room.hostRps || null}
                    userId={user.uid}
                    isHost={isHost}
                    isSpectator={isSpectator}
                    isSetupOpen={isHost && isHostRpsSetupOpen}
                    onCloseSetup={() => setIsHostRpsSetupOpen(false)}
                    onStart={handleStartHostRps}
                    onSubmitChoice={(choice) => submitHostRpsChoice(roomRef, room.hostRps, user.uid, choice)}
                    onResolveThrow={() => resolveHostRpsThrow(roomRef, host, t)}
                    onCloseResult={() => closeHostRps(roomRef, room.hostRps)}
                    t={t}
                />
                <PrizeModal room={room} roomRef={roomRef} isHost={isHost} t={t} />
                {isLeaderboardOpen && (
                    <MobileLeaderboardDrawer
                        moment={moment} scores={scores} confirmation={confirmation}
                        room={room}
                        roomRef={roomRef}
                        isHost={isHost}
                        viewerId={user.uid}
                        now={now}
                        onEditScore={setScorePlayerId}
                        onEditAllScores={() => setIsScoreEditorOpen(true)}
                        onClose={() => setIsLeaderboardOpen(false)}
                        t={t}
                    />
                )}
                {/* Header bar */}
                <header className="z-10 flex flex-col gap-2 border-b border-slate-800 theme-border bg-slate-950 theme-surface px-3 py-2 shadow-md md:flex-row md:items-center md:justify-between md:p-4">
                    <div className="flex w-full min-w-0 items-center gap-2 md:w-auto md:gap-4">
                        <button onClick={leaveRoom} className="shrink-0 text-slate-500 hover:text-slate-300"><ArrowLeft size={20}/></button>
                        <h1 className="min-w-0 flex-1 text-base font-bold text-blue-400 md:max-w-xs md:text-xl">
                            <PackTitle pack={room.pack} />
                            {room.roundCount > 1 && <span className="ml-2 text-xs text-slate-400 theme-muted">{t('packRound', { round: (room.currentRoundIndex || 0) + 1 })} / {room.roundCount}</span>}
                        </h1>
                        {!isLeaderboardOpen && mobilePlayer && (
                            <span key={moment.key} className={'flex shrink-0 items-center gap-1 md:hidden rush-' + (moment.changes.get(mobilePlayer).verdict || 'edit')} role="status">
                                {mobilePlayer !== user.uid && <span className="max-w-20 truncate text-xs">{room.players[mobilePlayer]?.name}</span>}
                                <PointsFlash change={moment.changes.get(mobilePlayer)} />
                            </span>
                        )}
                        <button
                            onClick={() => setIsLeaderboardOpen(true)}
                            className="inline-flex shrink-0 items-center justify-center rounded-lg border border-slate-700 theme-border p-2 text-slate-300 theme-muted hover:bg-slate-800 md:hidden"
                            title={t('leaderboard')}
                            aria-label={t('leaderboard')}
                        >
                            <Trophy size={18} />
                        </button>
                    </div>
                    <div className="flex w-full min-w-0 items-center justify-between gap-2 text-xs font-medium text-slate-300 theme-muted md:w-auto md:justify-end md:text-sm">
                        {room.currentTurn && room.players[room.currentTurn] && (
                            <span className="min-w-0 flex-1 truncate text-right md:flex-none">
                                {t('currentPick')} <span className="font-bold text-yellow-400 theme-accent">{room.players[room.currentTurn].name}</span>
                            </span>
                        )}
                        {isHost && (
                            <div className="flex shrink-0 items-center gap-2">
                                {hasPrize && (
                                    <button
                                        type="button"
                                        onClick={() => openPrizeModal(roomRef, user.uid)}
                                        disabled={!canOpenPrize}
                                        className="rounded-lg border border-yellow-500/50 p-2 text-yellow-200 hover:bg-yellow-500/10 disabled:cursor-not-allowed disabled:border-slate-700 disabled:text-slate-600 disabled:hover:bg-transparent"
                                        title={t('showPrize')}
                                        aria-label={t('showPrize')}
                                    >
                                        <Gift size={18} />
                                    </button>
                                )}
                                {canOpenHostRps && (
                                    <button
                                        onClick={() => setIsHostRpsSetupOpen(true)}
                                        className="rounded-lg border border-slate-700 theme-border p-2 text-slate-300 theme-muted hover:bg-slate-800"
                                        title={t('hostRpsTitle')}
                                        aria-label={t('hostRpsTitle')}
                                    >
                                        <Swords size={18} />
                                    </button>
                                )}
                                <button
                                    onClick={() => setIsHistoryOpen(true)}
                                    className="rounded-lg border border-slate-700 theme-border p-2 text-slate-300 theme-muted hover:bg-slate-800"
                                    title={t('gameHistory')}
                                >
                                    <ScrollText size={18} />
                                </button>
                            </div>
                        )}
                    </div>
                </header>

                <div className="flex min-h-0 flex-1 overflow-hidden">
                    {/* Size the row from the play area, independently of the roster length. */}
                    <aside className="hidden w-64 shrink-0 flex-col [contain:size] border-r border-slate-800 theme-border bg-slate-900 theme-room-background md:flex">
                        <div className="flex shrink-0 items-center justify-between gap-2 p-4 bg-slate-950/50 theme-surface border-b border-slate-800 theme-border">
                            <h2 className="theme-secondary text-xs font-black uppercase tracking-widest text-slate-300">{t('leaderboard')}</h2>
                            {isHost && <EditAllScoresButton onClick={() => setIsScoreEditorOpen(true)} t={t} />}
                        </div>
                        <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
                            <LeaderboardContent
                                moment={moment} scores={scores} confirmation={confirmation}
                                room={room}
                                roomRef={roomRef}
                                isHost={isHost}
                                viewerId={user.uid}
                                now={now}
                                onEditScore={setScorePlayerId}
                                t={t}
                            />
                        </div>
                    </aside>

                    {/* Main Play Area */}
                    <div className="relative flex min-w-0 flex-1">
                        <main className="theme-room-background relative flex min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-blue-950 to-slate-900 p-3 md:overflow-hidden md:p-6">
                            {room.status === 'round_break' ? (
                                <RoundBreakView room={room} roomRef={roomRef} isHost={isHost} actor={host} live={moment?.entered === 'round_break'} />
                            ) : room.status === 'category_preview' ? (
                                <CategoryPreviewView room={room} roomRef={roomRef} isHost={isHost} t={t} />
                            ) : room.activeQuestionId ? (
                                <ActiveQuestionView room={room} roomCode={roomCode} roomRef={roomRef} user={user} isHost={isHost} isSpectator={isSpectator} serverNow={serverNow} clockSyncKey={clockSyncKey} resumedQuestion={initialQuestion.current === room.activeQuestionId} clockQuality={{ ready, lastSyncedAt, roundTripMs }} buzzPulse={moment?.buzz === room.buzzedPlayerId && Boolean(moment?.buzz)} />
                            ) : (
                                <BoardView room={room} roomRef={roomRef} user={user} isHost={isHost} isSpectator={isSpectator} serverNow={serverNow} />
                            )}
                        </main>
                        {!isHost && !isSpectator && personalScore && (
                            <PersonalPoints key={personalScore.key} transition={personalScore} />
                        )}
                    </div>
                </div>
            </div>
        );
    }

    return null;
}

function LoadedGameRoom(props) {
    const { t } = useLanguage();
    const { pack, loading, error, retry } = useGamePack(props.room, props.roomCode);
    if (loading || error) {
        return <div className="p-8 text-center text-slate-300 theme-muted">
            <p>{t(error ? 'gamePackLoadFailed' : 'gameDataLoading')}</p>
            {error && <button onClick={retry} className="mt-4 rounded-lg bg-blue-600 theme-primary px-4 py-2 text-white theme-text">{t('gameDataRetry')}</button>}
            <button onClick={() => props.onLeaveRoom()} className="ml-4 mt-4 text-slate-400 theme-muted">{t('leave')}</button>
        </div>;
    }
    return <GameRoomContent key={`${props.roomCode}/${props.user.uid}`} {...props} room={{ ...props.room, pack }} />;
}

function GameRoom(props) {
 return <PackThemeScope themeId={props.room.themeId}><LoadedGameRoom {...props} /></PackThemeScope>;
}

export default memo(GameRoom);
