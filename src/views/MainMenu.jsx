import { FolderOpen, LogOut, RotateCcw, Send, UserRound } from 'lucide-react';
import packageJson from '../../package.json';
import { useLanguage } from '../useLanguage';
import LanguagePicker from '../components/LanguagePicker';
import DonationJar from '../components/DonationJar';
import { normalizeDonationUrl } from '../utils/donation';

const platformDonation = normalizeDonationUrl(import.meta.env.VITE_PLATFORM_DONATION_URL);

export default function MainMenu({ setView, user, username, lastRoomCode, onCreatePack, onReturnToRoom, onSignOut }) {
    const { t } = useLanguage();

    return (
        <div className="relative flex flex-col items-center justify-center min-h-screen p-6 pt-24 pb-40">
            <div className="absolute top-4 inset-x-4 flex items-center justify-end gap-2 sm:gap-3">
                {platformDonation && <DonationJar href={platformDonation} />}
                <button
                    type="button"
                    onClick={() => setView('profile')}
                    title={t('myProfile')}
                    aria-label={`${t('myProfile')}: ${username || user.displayName || t('playerFallback')}`}
                    className="flex min-h-11 min-w-0 max-w-xs items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-left text-slate-200 transition-colors hover:border-slate-500 hover:bg-slate-700 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 sm:max-w-sm sm:gap-3"
                >
                    <UserRound size={20} className="shrink-0" aria-hidden="true" />
                    <span className="min-w-0">
                        <span className="block truncate text-sm font-bold">{username || user.displayName || t('playerFallback')}</span>
                        {user.email && <span className="block truncate text-xs text-slate-400">{user.email}</span>}
                    </span>
                </button>
                <button
                    type="button"
                    onClick={onSignOut}
                    className="flex min-h-11 min-w-11 shrink-0 items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
                    title={t('signOut')}
                    aria-label={t('signOut')}
                >
                    <LogOut size={20} />
                </button>
            </div>

            <h1 className="cortex-title mb-3 text-center text-5xl font-black uppercase sm:text-7xl" aria-label="Cortex Rush">
                <span className="cortex-title__streak cortex-title__streak--top" aria-hidden="true" />
                <span className="cortex-title__streak cortex-title__streak--bottom" aria-hidden="true" />
                <span className="cortex-title__word cortex-title__word--cortex">Cortex</span>
                <span className="cortex-title__bolt" aria-hidden="true" />
                <span className="cortex-title__word cortex-title__word--rush">Rush</span>
            </h1>
            <p className="text-slate-400 mb-12 text-lg text-center max-w-md">
                {t('mainMenuDescription')}
            </p>

            <div className="space-y-4 w-full max-w-sm">
                {lastRoomCode && (
                    <button
                        onClick={onReturnToRoom}
                        className="w-full bg-green-600 hover:bg-green-500 text-white py-4 rounded-xl font-bold text-lg transition-all transform hover:scale-[1.02] active:scale-95 shadow-lg shadow-green-500/20 flex items-center justify-center gap-2"
                    >
                        <RotateCcw size={20} /> {t('returnToRoom', { roomCode: lastRoomCode })}
                    </button>
                )}
                <button
                    onClick={() => setView('joinRoom')}
                    className="w-full bg-blue-600 hover:bg-blue-500 text-white py-4 rounded-xl font-bold text-lg transition-all transform hover:scale-[1.02] active:scale-95 shadow-lg shadow-blue-500/20"
                >
                    {t('joinGame')}
                </button>
                <button
                    onClick={() => setView('hostSetup')}
                    className="w-full bg-purple-600 hover:bg-purple-500 text-white py-4 rounded-xl font-bold text-lg transition-all transform hover:scale-[1.02] active:scale-95 shadow-lg shadow-purple-500/20"
                >
                    {t('hostGame')}
                </button>
                <div className="relative py-4">
                    <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-slate-700"></div></div>
                    <div className="relative flex justify-center"><span className="bg-slate-900 px-4 text-sm text-slate-500">{t('or')}</span></div>
                </div>
                <button
                    onClick={onCreatePack}
                    className="w-full bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white py-4 rounded-xl font-bold text-lg transition-all"
                >
                    {t('createQuestionPack')}
                </button>
                <button
                    onClick={() => setView('managePacks')}
                    className="w-full bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white py-4 rounded-xl font-bold text-lg transition-all flex items-center justify-center gap-2"
                >
                    <FolderOpen size={20} /> {t('myQuestionPacks')}
                </button>
            </div>

            <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2">
                <LanguagePicker />
                <a
                    href="https://t.me/vitkrv"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-700 bg-slate-950/60 px-3 py-1.5 text-xs font-bold text-slate-400 transition-colors hover:border-cyan-400/50 hover:text-cyan-200"
                >
                    <Send size={14} /> {t('contactCreator')}
                </a>
                <div className="text-[10px] leading-none text-slate-500/60">
                    {packageJson.version}
                </div>
            </div>
        </div>
    );
}
