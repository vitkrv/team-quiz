# Pack statistics Worker

This optional Worker reads finished games and maintains lifetime statistics. It has its own deployment and credentials. The ImageKit Worker does not participate. With `VITE_PACK_STATS_ENDPOINT` empty, statistics controls stay hidden and gameplay effects still work.

## Local verification

Install dependencies from the repository root with `npm install`. The Worker and the operator import use `jose` for Firebase token verification and service account authentication. These imports do not enter the browser bundle.

```powershell
npm run test:gameplay
node --test scripts/pack-stats-config.test.mjs
node scripts/verify-client-performance.mjs
wrangler deploy --dry-run --config pack-stats-worker/wrangler.toml
firebase emulators:exec --only firestore --project demo-game-storage "npm run test:storage"
```

Use a dedicated Emulator with free loopback ports and no other active tests. The [combined harness](../docs/game-storage-validation.md) injects a local store for the Worker tests. The actual Worker never accepts an emulator token or caller-selected Firestore URL. Check real authentication and the recovery index in staging before release.

## Configuration and authorization

The default deployment target is `cortex-rush-pack-stats`. [wrangler.toml](wrangler.toml) contains only the Worker name, entry point, compatibility date and recovery schedule. Set all five values as **Secrets** on this Worker in Cloudflare. Do not use plain text variables or commit real values. If you previously deployed with a named environment, verify the Worker name and URL before switching. Secrets on a suffixed Worker do not configure the default target.

| Secret | Value |
| --- | --- |
| `FIREBASE_PROJECT_ID` | The frontend's Firebase project ID. Must match the service account project. |
| `APP_NAMESPACE` | The effective frontend `VITE_FIREBASE_APP_NAMESPACE` for this dataset. |
| `ALLOWED_ORIGINS` | Comma-separated exact HTTPS origins including any nondefault port, without paths or trailing slashes. Use HTTP only on loopback for local development. |
| `SERVICE_ACCOUNT_JSON` | The full JSON key for the dedicated service identity. |
| `ENABLED` | Enter `false` for setup. Only the exact string `true` enables requests and scheduled recovery. |

Use a dedicated Google service identity in the same project. Grant only the required Firestore document read, list, create, update and delete operations. Account for the database-wide scope of IAM. [Firestore service account access](https://firebase.google.com/docs/firestore/use-rest-api) bypasses client rules. Restrict access to the secret and Worker deployment. Keep key files outside the checkout, rotate them and never put them in Vite variables.

An enabled Worker needs the ordered `recap.completedAt` collection group index in [firestore.indexes.json](../firestore.indexes.json). Existing Firestore rules deny direct access to statistics. Configure only the public Worker base URL as `VITE_PACK_STATS_ENDPOINT` in the ignored frontend environment file. Omit `/v1`. Build after setting the endpoint. Remove it and rebuild to hide the integration.

The Worker validates the [Firebase ID token](https://firebase.google.com/docs/auth/admin/verify-id-tokens), Google sign-in provider, server-configured project and namespace, origin and caller role. The frontend supplies the token and `X-App-Namespace`. Origins are a browser control, not proof of identity.

### Local development

From `pack-stats-worker/`, copy the [placeholder file](.dev.vars.example) once. Fill in the ignored `.dev.vars` using a separate test Firebase project. Keep the service account JSON on one line, enclosed in single quotes. Local Wrangler still accesses the configured Firestore project. Never use production credentials for this step.

```powershell
Copy-Item .dev.vars.example .dev.vars
# Edit .dev.vars before starting the local Worker.
wrangler dev
```

## Data and API

Paths below are under `artifacts/{appId}/public/data`. The Worker reads the saved room and the current source pack. It does not modify either document. It uses the original room ID even for legacy numeric rooms. Invitation codes can be reused.

| Route | Caller and result |
| --- | --- |
| `POST /v1/packs/stats` | Send `{"ids":["packId"]}` with up to 40 IDs. Returns counts and the record nickname and score only for accessible packs. |
| `POST /v1/games/{gameId}/finish` | Host only. Accepts an absent body or zero-byte stream and rejects any payload. Reads the finished room, processes it once and returns status. |
| `GET /v1/games/{gameId}/status` | Host or contestant. Returns lobby totals or finished-game eligibility, own like and confirmed record outcome. A pending response allows bounded retries. |
| `GET /v1/games/{gameId}/record` | Any Google-authenticated results viewer. Returns only this finished game's first or improved score and previous score, a null record or a pending flag. This includes private-pack games. |
| `PUT /v1/games/{gameId}/like` | Host or contestant in a qualifying finish. Send `{"liked":true}` or `{"liked":false}`. Setting the same state twice is safe. |

`packStats/{packId}` holds plays, likes and an optional record. `packStatsGames/{gameId}` stores the processing result. `packStats/{packId}/likes/{uid}` exists only for an active like. Each finish or like uses an atomic Firestore commit with document version or nonexistence checks. A conflict retries the calculation. No account or game IDs appear in discovery responses.

A result link alone does not allow a like. A participant may like a private pack from results without browsing it. Deleting or hiding a pack removes it from public discovery. Publishing a pack exposes the original record nickname, including records from older games. The source room and host scores are trusted. See the [gameplay policy](../docs/gameplay-reference.md).

## Import retained games

This is an operator command for cloud Firestore. It never runs at build or on a browser visit. Confirm data access, choose the correct project and namespace and use an external service account file. Use a read-only identity for preview when possible. The command refuses an active `FIRESTORE_EMULATOR_HOST`. Run only one import per namespace at a time.

```powershell
$env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\secure\operator.json'
$targetProject = 'YOUR_FIREBASE_PROJECT_ID'
$targetNamespace = 'YOUR_APP_NAMESPACE'
node scripts/import-pack-stats.mjs --project $targetProject --namespace $targetNamespace
```

The default read-only pass reports scanned games, eligibility reasons, unknown finish times, likely totals per pack and matches against existing statistics. It reads the retained rooms in pages and can incur Firestore costs. Inspect exclusions and compare sample winners with known results. A room with a missing winner can still count as played. A missing or deleted pack cannot receive statistics. A skipped question has the same saved state as a completed one.

Only after separate authorization for production writes, use one of the following commands. The second resumes an interrupted write after the last complete page. A fresh apply is also safe after an interruption.

```powershell
node scripts/import-pack-stats.mjs --project $targetProject --namespace $targetNamespace --apply
node scripts/import-pack-stats.mjs --project $targetProject --namespace $targetNamespace --apply --resume
```

Run the full preview again. Reconcile mismatches and exclusions before exposing the feature. The resume report covers only the remaining games. A full apply exits 2 on mismatches. A repeat pass preserves likes and existing processing records. It cannot correct previously processed games by replay. For a policy change, calculate and compare a separate version before switching readers. Do not delete live processing records.

## Release and rollback

Deploy only when explicitly authorized. Review the index diff and preserve unrelated indexes. Confirm the intended Firebase project and Cloudflare account. [Setting Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) can immediately deploy a version.

### First production setup

From the repository root, deploy the reviewed index and create the default Worker. It stays inactive without `ENABLED=true`. Configure the secrets in the dashboard or use the prompts below. For the JSON key, the example reads the external file specified in the import instructions.

```powershell
firebase deploy --only firestore:indexes --project $targetProject
Set-Location pack-stats-worker
wrangler deploy
wrangler secret put ENABLED
# Enter false for initial setup.
wrangler secret put FIREBASE_PROJECT_ID
wrangler secret put APP_NAMESPACE
wrangler secret put ALLOWED_ORIGINS
Get-Content -Raw -LiteralPath $env:GOOGLE_APPLICATION_CREDENTIALS | wrangler secret put SERVICE_ACCOUNT_JSON
Set-Location ..
```

Wait for the index to be ready. With the Worker disabled, complete the authorized import and verify the baseline. From `pack-stats-worker/`, run `wrangler secret put ENABLED` and enter `true`. Verify real token access, pack visibility, likes and recovery. Repeat a catch-up import for older clients. Then build and release the frontend separately from the repository root.

```powershell
npm run build
firebase deploy --only hosting --project $targetProject
```

### Subsequent Worker deployments

From the repository root, use the default production target. No environment flag or local secret file is needed.

```powershell
Set-Location pack-stats-worker
wrangler deploy
```

The [scheduled handler](https://developers.cloudflare.com/workers/configuration/cron-triggers/) scans one bounded page each minute, ordered by completion timestamp and document path. Firestore requires this ordered collection group query at the database root. It selects only completion metadata and processes rooms under the configured namespace. Prefer dedicated projects to avoid unrelated reads. The cursor lives in `packStatsJobs/recovery`. Monitor `scanned`, `processed`, `more`, request errors and cursor age. A persistent backlog needs investigation. Older finishes without recap timestamps require the import. Test missed notifications with the host disconnected. A Worker outage must not block standings or normal game completion.

To pause the API and recovery, run `wrangler secret put ENABLED` in the Worker directory and enter `false`. Pause imports separately, restore the previous frontend or clear the endpoint and rebuild. Keep the rooms, processing records and likes intact. Reconcile the preview before resuming.
