import { useEffect, useRef, useState } from 'react';
import { createLucideIcon, ExternalLink, X } from 'lucide-react';
import { useLanguage } from '../useLanguage';
import DonationQr from './DonationQr';

const Jar = createLucideIcon('DonationJar', [
    ['rect', { x: 5, y: 2, width: 14, height: 4, rx: 1.5, key: 'lid' }],
    ['path', { d: 'M7 6v2l-2 2a3 3 0 0 0-1 2v7a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-7a3 3 0 0 0-1-2l-2-2V6', key: 'jar' }],
    ['path', { d: 'M12 18.5 8.5 15C6 12.5 9.5 9 12 12c2.5-3 6 .5 3.5 3Z', fill: 'currentColor', strokeWidth: 1, key: 'heart' }]
]);

export default function DonationJar({ href }) {
    const { t } = useLanguage();
    const trigger = useRef(null);
    const dialog = useRef(null);
    const [open, setOpen] = useState(false);

    useEffect(() => {
        if (!open) return;
        const modal = dialog.current;
        const button = trigger.current;
        const previousOverflow = document.body.style.overflow;
        modal.showModal();
        document.body.style.overflow = 'hidden';
        return () => {
            modal.close();
            document.body.style.overflow = previousOverflow;
            if (button.isConnected) button.focus();
        };
    }, [open]);

    return <>
        <button ref={trigger} type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}
            title={t('supportPlatform')} aria-label={t('supportPlatform')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-400/10 text-amber-300 transition-colors hover:border-amber-300 hover:bg-amber-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300">
            <Jar size={25} strokeWidth={1.75} aria-hidden />
        </button>
        {open && <dialog ref={dialog} aria-labelledby="support-title" aria-describedby="support-description"
            onCancel={event => { event.preventDefault(); setOpen(false); }}
            onClick={event => { if (event.target === event.currentTarget) setOpen(false); }}
            className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-0 text-slate-300 shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm">
            <div className="p-5 text-center sm:p-6">
                <div className="flex items-center justify-between gap-2">
                    <h2 id="support-title" className="flex items-center gap-2 text-left text-xl font-bold text-white">
                        <Jar className="shrink-0 text-amber-300" aria-hidden />{t('supportPlatform')}
                    </h2>
                    <button type="button" aria-label={t('closeDonation')} onClick={() => setOpen(false)}
                        className="rounded-lg p-2 hover:bg-slate-800 hover:text-white focus-visible:ring-2 focus-visible:ring-blue-400">
                        <X size={20} aria-hidden />
                    </button>
                </div>
                <p id="support-description" className="mt-3 text-sm">{t('platformDonationHelp')}</p>
                <DonationQr href={href} label="supportPlatform" />
                <p className="mt-3 break-all text-sm text-slate-400" dir="ltr">{new URL(href).hostname}</p>
                <a href={href} target="_blank" rel="noopener noreferrer"
                    className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-300 px-4 py-3 font-bold text-slate-950 hover:bg-amber-200">
                    {t('donate')} <ExternalLink size={16} aria-hidden />
                </a>
            </div>
        </dialog>}
    </>;
}
