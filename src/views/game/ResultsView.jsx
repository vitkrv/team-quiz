import ResultsRecap from './ResultsRecap';
import DonationCard from '../../components/DonationCard';
import { getDonationDestination } from '../../utils/donation';
import { ResultStatistics } from '../../components/PackStatistics';
import { WinnerConfetti } from '../../components/GameEffects';
import { Trophy } from 'lucide-react';
import { useLanguage } from '../../useLanguage';
import { getStandingsEntries } from '../../utils/gameResults';

export default function ResultsView({ room, gameId, leaveRoom, statsMode, confirmed, live }) {
    const { t } = useLanguage();
    const donation = getDonationDestination(room.pack?.donationUrl, import.meta.env.VITE_PLATFORM_DONATION_URL);
    const championId = room.tieBreaker?.championId || null;
    const playerEntries = getStandingsEntries(room.players, championId);
    const winnerEntry = championId && room.players[championId] && !room.players[championId].isHost
        ? [championId, room.players[championId]]
        : playerEntries[0];
    const winner = winnerEntry?.[1];

    return (
        <div className="min-h-screen bg-slate-900 theme-room-background flex flex-col items-center p-6 pt-8 md:pt-10">
            <h1 className="theme-results-title text-4xl md:text-5xl font-black text-transparent bg-clip-text bg-gradient-to-r from-yellow-400 to-yellow-600 mb-6 drop-shadow-lg text-center">
                {t('gameOver')}
            </h1>

            {live && winner && <WinnerConfetti />}
            {winner ? (
                <div className={'relative flex w-full max-w-2xl min-w-0 flex-col items-center mb-8 ' + (live ? 'rush-winner' : '')}>
                    <div className="flex items-center gap-4 mb-3">
                        <Trophy size={64} className="text-yellow-400 theme-accent drop-shadow-[0_0_30px_rgba(250,204,21,0.5)]" />
                        <div className="h-14 w-14 rounded-full bg-slate-800 theme-surface border border-slate-700 theme-border flex items-center justify-center text-4xl shadow-lg shadow-black/30">
                            {winner.avatar}
                        </div>
                    </div>
                    <h2 className="max-w-full break-words text-3xl md:text-4xl font-bold text-white theme-text mb-2 text-center">{winner.name}</h2>
                    <p className="text-xl font-mono text-yellow-400 theme-accent">{t('scorePts', { score: winner.score })}</p>
                </div>
            ) : (
                <div className="text-2xl text-slate-400 theme-muted mb-16">{t('noPlayersParticipated')}</div>
            )}

            {statsMode && <ResultStatistics key={'stats-' + gameId} gameId={gameId} packId={room.packId} mode={statsMode} confirmed={confirmed} live={live} />}
            {donation && <DonationCard key={gameId} {...donation} />}
            <div className="w-full max-w-2xl bg-slate-800 theme-surface rounded-2xl border border-slate-700 theme-border p-4 md:p-6 mb-6">
                <h3 className="text-xl font-bold text-slate-400 theme-muted mb-4 uppercase tracking-widest text-center">{t('finalStandings')}</h3>
                <div className="space-y-2">
                    {playerEntries.map(([playerId, p], i) => (
                        <div key={playerId} className="flex justify-between items-center gap-4 p-3 bg-slate-900 theme-room-background rounded-xl">
                            <div className="min-w-0 flex items-center gap-4">
                                <span className={`font-black text-xl w-10 text-center shrink-0 ${i === 0 ? 'text-yellow-400 theme-accent' : i === 1 ? 'text-slate-300 theme-muted' : i === 2 ? 'text-amber-600' : 'text-slate-600'}`}>
                                    #{i + 1}
                                </span>
                                <span className="text-2xl shrink-0">{p.avatar}</span>
                                <span className="min-w-0">
                                    <span className="block truncate text-lg font-bold text-white theme-text">{p.name}</span>
                                    {championId === playerId && (
                                        <span className="mt-1 inline-flex rounded-full bg-yellow-400/10 px-2 py-0.5 text-xs font-black uppercase tracking-widest text-yellow-300">
                                            {t('rpsChampionBadge')}
                                        </span>
                                    )}
                                </span>
                            </div>
                            <span className="font-mono text-yellow-500 theme-accent font-bold shrink-0">{p.score}</span>
                        </div>
                    ))}
                </div>
            </div>

            {room.recapVersion === 1 && <ResultsRecap key={'recap-' + gameId} room={room} gameId={gameId} playerEntries={playerEntries} />}

            <button
                onClick={leaveRoom}
                className="bg-blue-600 theme-primary hover:bg-blue-500 text-white theme-text px-8 py-4 rounded-xl font-bold text-xl shadow-lg transition-all transform hover:scale-105"
            >
                {t('backToMainMenu')}
            </button>
        </div>
    );
}
