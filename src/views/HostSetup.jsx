import { getAllCategories, getAllQuestions, getPackRounds } from '../utils/packRounds';
import { useEffect, useRef, useState } from 'react';
import { clonePack } from '../services/packCloning';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { ArrowLeft, ChevronDown, ChevronRight, Eye, Play } from 'lucide-react';
import { HOST_AVATAR } from '../constants';
import PackTitle from '../components/PackTitle';
import PackThemesDialog from '../components/PackThemesDialog';
import { appId, db } from '../firebase';
import { getPackAnalyticsSummary, trackEvent } from '../services/analytics';
import { useLanguage } from '../useLanguage';
import { createRoom } from '../actions/roomActions';
import { createHistoryItem } from '../actions/gameActions';

const sortPacksByUpdatedAt = (packs) => packs.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

function PackCard({ pack, onStartRoom, onPreviewPack, t }) {
    return (
        <div className="flex flex-col rounded-xl border border-slate-600 bg-slate-800 p-5 transition-colors hover:border-purple-500">
            <div className="mb-1 flex items-start justify-between gap-2">
                <h4 className="min-w-0 text-lg font-bold">
                    <PackTitle pack={pack} iconClassName="text-xl" />
                </h4>
                <button
                    type="button"
                    onClick={() => onPreviewPack(pack)}
                    aria-label={t('previewPackThemesLabel', { packName: pack.name })}
                    title={t('previewPackThemes')}
                    aria-haspopup="dialog"
                    className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-700 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-400"
                >
                    <Eye size={18} aria-hidden="true" />
                </button>
            </div>
            <p className="mb-2 text-sm text-slate-400">
                {t('packStats', {
                    rounds: getPackRounds(pack).length, categories: getAllCategories(pack).length,
                    questions: getAllQuestions(pack).length
                })}
            </p>
            <p className="mb-4 text-xs text-slate-500">
                {t('byAuthor', { author: pack.ownerEmail || t('unknownAuthor') })}
            </p>
            <button
                onClick={() => onStartRoom(pack)}
                className="mt-auto flex w-full items-center justify-center gap-2 rounded-lg bg-purple-600 py-2 font-bold hover:bg-purple-500"
            >
                <Play size={18} /> {t('startRoom')}
            </button>
        </div>
    );
}

function PackSection({ id, title, packs, isCollapsed, emptyMessage, onToggle, onStartRoom, onPreviewPack, onCreatePack, t }) {
    const toggleLabel = isCollapsed ? t('expandPackSection', { section: title }) : t('collapsePackSection', { section: title });

    return (
        <section className="rounded-xl border border-slate-700 bg-slate-800/40">
            <button
                type="button"
                onClick={() => onToggle(id)}
                aria-expanded={!isCollapsed}
                aria-label={toggleLabel}
                title={toggleLabel}
                className="flex w-full items-center gap-3 p-5 text-left transition-colors hover:bg-slate-800/70"
            >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300">
                    {isCollapsed ? <ChevronRight size={20} /> : <ChevronDown size={20} />}
                </span>
                <span className="min-w-0 flex-1 text-lg font-black text-white">{title}</span>
                <span className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-sm font-bold text-slate-300">
                    {packs.length}
                </span>
            </button>

            {!isCollapsed && (
                <div className="border-t border-slate-700 p-5">
                    {packs.length === 0 ? (
                        <div className="rounded-xl border-2 border-dashed border-slate-700 p-8 text-center">
                            <p className="mb-4 text-slate-400">{emptyMessage}</p>
                            {onCreatePack && (
                                <button
                                    onClick={onCreatePack}
                                    className="rounded-lg bg-blue-600 px-6 py-2 font-bold text-white hover:bg-blue-500"
                                >
                                    {t('createOneNow')}
                                </button>
                            )}
                        </div>
                    ) : (
                        <div className="grid gap-4 md:grid-cols-2">
                            {packs.map((pack) => (
                                <PackCard key={pack.id} pack={pack} onStartRoom={onStartRoom} onPreviewPack={onPreviewPack} t={t} />
                            ))}
                        </div>
                    )}
                </div>
            )}
        </section>
    );
}

export default function HostSetup({ setView, user, setCurrentRoomCode, onCreatePack }) {
    const { t } = useLanguage();
    const [ownedPacks, setOwnedPacks] = useState([]);
    const [sharedPacks, setSharedPacks] = useState([]);
    const [loading, setLoading] = useState(true);
    const creatingRoomRef = useRef(false);
    const [hostName, setHostName] = useState(() => t('hostLabel'));
    const [collapsedSections, setCollapsedSections] = useState({ owned: false, shared: false });
    const [packPreview, setPackPreview] = useState(null);

    useEffect(() => {
        const fetchPacks = async () => {
            setLoading(true);
            try {
                const packsRef = collection(db, 'artifacts', appId, 'public', 'data', 'packs');
                const [ownedSnapshot, publicSnapshot] = await Promise.all([
                    getDocs(query(packsRef, where('ownerId', '==', user.uid))),
                    getDocs(query(packsRef, where('isPublic', '==', true)))
                ]);

                const nextOwnedPacks = [];
                ownedSnapshot.forEach((packDoc) => nextOwnedPacks.push({ id: packDoc.id, ...packDoc.data() }));

                const ownedPackIds = new Set(nextOwnedPacks.map((pack) => pack.id));
                const nextSharedPacks = [];
                publicSnapshot.forEach((packDoc) => {
                    const pack = { id: packDoc.id, ...packDoc.data() };
                    if (pack.ownerId !== user.uid && !ownedPackIds.has(pack.id)) {
                        nextSharedPacks.push(pack);
                    }
                });

                setOwnedPacks(sortPacksByUpdatedAt(nextOwnedPacks.filter((pack) => !pack.deleting)));
                setSharedPacks(sortPacksByUpdatedAt(nextSharedPacks));
                setCollapsedSections((currentSections) => ({
                    ...currentSections,
                    owned: nextOwnedPacks.length === 0
                }));
            } catch (err) {
                console.error("Error fetching packs", err);
            } finally {
                setLoading(false);
            }
        };
        fetchPacks();
    }, [user.uid]);

    const [allowedUser, setAllowedUser] = useState(null);
    const [cloneState, setCloneState] = useState('');
    const cloning = useRef(false);

    useEffect(() => {
        let current = true;
        getDoc(doc(db, 'artifacts', appId, 'users', user.uid)).then((profile) => {
            if (current) setAllowedUser(profile.data()?.canClonePacks === true ? user.uid : null);
        }).catch(() => { if (current) setAllowedUser(null); });
        return () => { current = false; };
    }, [user.uid]);

    const handleClone = async () => {
        if (!packPreview?.destination || cloning.current || allowedUser !== user.uid) return;
        cloning.current = true;
        setCloneState('cloningPack');
        try {
            const { destination, sourceId } = packPreview;
            const copy = await clonePack(doc(destination.parent, sourceId), destination, user);
            setOwnedPacks((current) => [copy, ...current.filter((item) => item.id !== copy.id)]);
            setCollapsedSections((current) => ({ ...current, owned: false }));
            setCloneState('packCloned');
        } catch (error) {
            console.error('Clone failed', error);
            setCloneState('cloneFailed');
        } finally {
            cloning.current = false;
        }
    };

    const toggleSection = (sectionId) => {
        setCollapsedSections((currentSections) => ({
            ...currentSections,
            [sectionId]: !currentSections[sectionId]
        }));
    };

    const handlePreviewPack = (pack) => {
        // Pass only display metadata and theme names to the dialog, never question/answer data.
        setCloneState('');
        setPackPreview({
            sourceId: pack.id,
            destination: pack.isPublic && pack.ownerId !== user.uid
                ? doc(collection(db, 'artifacts', appId, 'public', 'data', 'packs')) : null,
            name: pack.name,
            iconEmoji: pack.iconEmoji,
            ownerEmail: pack.ownerEmail,
            questionCount: getAllQuestions(pack).length,
            categoryCount: getAllCategories(pack).length,
            rounds: getPackRounds(pack).map((round) => ({
                themes: (round.categories || []).map((category) => category.name)
            }))
        });
    };

    const handleStartRoom = async (pack) => {
        if (creatingRoomRef.current) return;

        const roomData = {
            hostId: user.uid,
            packId: pack.id,
            status: 'lobby',
            trueCompetitiveMode: false,
            pack: pack,
            players: {
                [user.uid]: { name: hostName, score: 0, isHost: true, avatar: HOST_AVATAR }
            },
            // The latest saved pack initializes the board at Start Game.
            questionStates: {},
            categoryPreviewIndex: 0,
            currentTurn: null,
            activeQuestionId: null,
            answerRevealed: false,
            buzzedPlayerId: null,
            buzzTimestamp: null,
            buzzUnlockAt: null,
            buzzAttempts: {},
            incorrectBuzzedIds: [],
            mediaPlayback: null,
            prizeModal: null,
            surprisePlayerDraw: null,
            surpriseRound: null,
            history: [
                createHistoryItem({
                    type: 'room_created',
                    actorId: user.uid,
                    actorName: hostName,
                    message: t('historyRoomCreated', { hostName }),
                    details: { hostName }
                })
            ]
        };

        creatingRoomRef.current = true;
        try {
            const gameId = await createRoom(roomData);
            trackEvent('room_created', getPackAnalyticsSummary(pack));
            setCurrentRoomCode(gameId);
            setView('room');
        } catch (err) {
            console.error("Error creating room", err);
            alert(t('failedToCreateRoom'));
        } finally {
            creatingRoomRef.current = false;
        }
    };

    return (
        <div className="max-w-3xl mx-auto p-6">
            <div className="flex items-center mb-8">
                <button onClick={() => setView('menu')} className="p-2 mr-4 hover:bg-slate-800 rounded-full transition-colors">
                    <ArrowLeft size={24} />
                </button>
                <h2 className="text-3xl font-bold">{t('hostGame')}</h2>
            </div>

            <div className="bg-slate-800 p-6 rounded-xl border border-slate-700 mb-8">
                <label className="block text-sm font-medium text-slate-400 mb-2">{t('yourHostName')}</label>
                <input
                    type="text"
                    value={hostName}
                    onChange={(e) => setHostName(e.target.value)}
                    maxLength={18}
                    className="w-full bg-slate-900 border border-slate-600 rounded-lg p-3 text-white outline-none"
                />
            </div>

            <h3 className="text-xl font-bold mb-4 text-slate-300">{t('selectQuestionPack')}</h3>

            {loading ? (
                <div className="text-center p-8 text-slate-500 animate-pulse">{t('loadingPacks')}</div>
            ) : (
                <div className="space-y-6">
                    <PackSection
                        id="owned"
                        title={t('myQuestionPacks')}
                        packs={ownedPacks}
                        isCollapsed={collapsedSections.owned}
                        emptyMessage={t('noOwnedPacksForHosting')}
                        onToggle={toggleSection}
                        onStartRoom={handleStartRoom}
                        onPreviewPack={handlePreviewPack}
                        onCreatePack={onCreatePack}
                        t={t}
                    />
                    <PackSection
                        id="shared"
                        title={t('sharedQuestionPacks')}
                        packs={sharedPacks}
                        isCollapsed={collapsedSections.shared}
                        emptyMessage={t('noSharedPacks')}
                        onToggle={toggleSection}
                        onStartRoom={handleStartRoom}
                        onPreviewPack={handlePreviewPack}
                        t={t}
                    />
                </div>
            )}
            {packPreview && (
                <PackThemesDialog preview={packPreview} cloneState={cloneState}
                    onClone={allowedUser === user.uid && packPreview.destination ? handleClone : null}
                    onClose={() => { if (!cloning.current) setPackPreview(null); }} t={t} />
            )}
        </div>
    );
}
