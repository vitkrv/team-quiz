import { useEffect, useRef, useState } from 'react';
import { Settings } from 'lucide-react';
import { effectiveBuzzSettings } from '../utils/buzzerPolicy';

export default function BuzzSettings({ room, isHost, onSave, t }) {
    const [open, setOpen] = useState(false);
    const settings = effectiveBuzzSettings(room);
    const seconds = ms => t('buzzSeconds', { seconds: ms / 1000 });
    const summary = field => <span>{t(field)} · <strong>{seconds(settings[field])}</strong></span>;
    return <div className="mt-3 flex items-center justify-between gap-2 text-sm">
        <div className="flex flex-col gap-1 text-slate-300 theme-muted sm:flex-row sm:gap-5">
            {summary('openingDelayMs')}
            {summary('collectionMs')}
        </div>
        {isHost && <button type="button" aria-label={t('buzzSettings')} title={t('buzzSettings')}
            className="rounded-xl border border-slate-600 p-3 hover:bg-slate-700" onClick={() => setOpen(true)}>
            <Settings size={20} />
        </button>}
        {isHost && open && <BuzzSettingsDialog {...{ settings, seconds, t, onSave }} onCancel={() => setOpen(false)} />}
    </div>;
}

function BuzzSettingsDialog({ settings, seconds, onSave, onCancel, t }) {
    const [draft, setDraft] = useState(settings);
    const [disabled, setDisabled] = useState(false);
    const [failed, setFailed] = useState(false);
    async function save() {
        setDisabled(true);
        try { await onSave(draft); onCancel(); }
        catch { setFailed(true); setDisabled(false); }
    }
    const dialogRef = useRef(null);
    const cancelRef = useRef(null);

    useEffect(() => {
        const dialog = dialogRef.current;
        const previousFocus = document.activeElement;
        const previousOverflow = document.body.style.overflow;
        dialog.showModal();
        document.body.style.overflow = 'hidden';
        cancelRef.current?.focus();
        return () => {
            dialog.close();
            document.body.style.overflow = previousOverflow;
            if (previousFocus?.isConnected) previousFocus.focus();
        };
    }, []);

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby="buzz-settings-title"
            onCancel={(event) => { event.preventDefault(); if (!disabled) onCancel(); }}
            onClick={(event) => { if (!disabled && event.target === event.currentTarget) onCancel(); }}
            className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-0 text-slate-300 shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
        >
            <div className="p-5 sm:p-6">
                <h2 id="buzz-settings-title" className="text-xl font-bold text-white">{t('buzzSettings')}</h2>
                {['openingDelayMs', 'collectionMs'].map(field => (
                    <label key={field} className="mt-5 block">
                        <span className="flex justify-between gap-2">{t(field)} <strong>{seconds(draft[field])}</strong></span>
                        <input className="mt-2 w-full accent-blue-500" type="range" min={field === 'collectionMs' ? 1000 : 0}
                            max={5000} step={500} disabled={disabled} value={draft[field]} aria-valuetext={seconds(draft[field])}
                            onChange={event => setDraft({ ...draft, [field]: Number(event.target.value) })} />
                    </label>
                ))}
                {failed && <p role="alert" className="text-red-300">{t('buzzSaveError')}</p>}
                <div className="mt-6 flex justify-end gap-3">
                    <button ref={cancelRef} disabled={disabled} className="rounded-lg border border-slate-700 px-4 py-2" onClick={onCancel}>{t('cancel')}</button>
                    <button disabled={disabled} className="rounded-lg bg-blue-600 px-4 py-2 font-bold text-white" onClick={save}>{t('buzzSave')}</button>
                </div>
            </div>
        </dialog>
    );
}
