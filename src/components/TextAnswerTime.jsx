export default function TextAnswerTime({ elapsedMs, language, t }) {
    if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0) return null;
    const seconds = new Intl.NumberFormat(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(elapsedMs / 1000);
    return <span className="ml-2 whitespace-nowrap text-xs font-normal text-slate-400 tabular-nums">
        {t('textAnswerElapsed', { seconds })}
    </span>;
}
