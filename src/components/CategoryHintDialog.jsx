import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export default function CategoryHintDialog({ name, hint, onClose, t }) {
    const dialogRef = useRef(null);

    useEffect(() => {
        const dialog = dialogRef.current;
        const previousFocus = document.activeElement;
        const previousOverflow = document.body.style.overflow;
        dialog.showModal();
        document.body.style.overflow = 'hidden';
        return () => {
            dialog.close();
            document.body.style.overflow = previousOverflow;
            if (previousFocus?.isConnected) previousFocus.focus();
        };
    }, []);

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby="category-hint-title"
            aria-describedby="category-hint-text"
            onCancel={(event) => { event.preventDefault(); onClose(); }}
            onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
            className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-slate-700 theme-border bg-slate-900 theme-room-background p-0 text-white theme-text shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
        >
            <div className="p-5 sm:p-6">
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <p className="text-xs font-bold uppercase tracking-widest text-blue-300 theme-accent">{t('hostHint')}</p>
                        <h2 id="category-hint-title" className="mt-1 break-words text-xl font-bold">{name}</h2>
                    </div>
                    <button type="button" onClick={onClose} aria-label={t('closeCategoryHint')}
                        className="shrink-0 rounded-lg p-2 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-blue-400">
                        <X size={20} />
                    </button>
                </div>
                <p id="category-hint-text" className="mt-4 whitespace-pre-wrap break-words leading-relaxed">{hint}</p>
            </div>
        </dialog>
    );
}
