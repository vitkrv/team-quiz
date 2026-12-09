export default function MinigameFrame({ frameRef, url, title }) {
    return <iframe ref={frameRef} src={url} title={title}
        sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer"
        allow="camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; display-capture 'none'; usb 'none'"
        className="h-[min(70dvh,48rem)] min-h-80 w-full rounded-xl border border-slate-600 bg-slate-900" />;
}
