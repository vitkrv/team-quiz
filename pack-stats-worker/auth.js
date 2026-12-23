import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT } from 'jose';
import { validStatsId } from '../src/utils/packStatistics.js';
import { RequestError } from './statistics.js';

const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const oauth = 'https://oauth2.googleapis.com/token';

export async function verifyUser(request, project) {
    const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) throw new RequestError(401);
    const verified = await jwtVerify(token, keys, {
        algorithms: ['RS256'], audience: project, issuer: 'https://securetoken.google.com/' + project,
        requiredClaims: ['sub', 'iat', 'exp', 'auth_time']
    }).catch(() => null);
    const user = verified?.payload;
    const now = Date.now() / 1000;
    if (!validStatsId(user?.sub) || user.firebase?.sign_in_provider !== 'google.com' ||
        !(user.auth_time <= now) || !(user.iat <= now)) throw new RequestError(401);
    return user.sub;
}

export function serviceToken(account) {
    let cached;
    return async () => {
        if (cached?.expires > Date.now()) return cached.token;
        const key = await importPKCS8(account.private_key, 'RS256');
        const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/datastore' })
            .setProtectedHeader({ alg: 'RS256' }).setIssuedAt().setIssuer(account.client_email)
            .setAudience(oauth).setExpirationTime('1h').sign(key);
        const response = await fetch(oauth, {
            method: 'POST', signal: AbortSignal.timeout(10000),
            body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })
        });
        if (!response.ok) throw new Error('Service authorization failed');
        const { access_token, expires_in } = await response.json();
        cached = { token: access_token, expires: Date.now() + (expires_in - 120) * 1000 };
        return access_token;
    };
}
