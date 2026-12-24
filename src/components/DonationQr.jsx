import { lazy, Suspense } from 'react';
import { useLanguage } from '../useLanguage';
import ScreenBoundary from './ScreenBoundary';

const QRCodeSVG = lazy(() => import('qrcode.react').then(module => ({ default: module.QRCodeSVG })));

export default function DonationQr({ href, label }) {
    const { t } = useLanguage();
    return (
        <div className="mt-4 flex justify-center text-sm">
            <ScreenBoundary fallback={<p role="alert">{t('donationQrFailed')}</p>}>
                <Suspense fallback={<p role="status">{t('donationQrLoading')}</p>}>
                    <QRCodeSVG value={href} size={288} marginSize={4} role="img"
                        title={t(label)} className="h-auto max-w-full" />
                </Suspense>
            </ScreenBoundary>
        </div>
    );
}
