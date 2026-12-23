import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { createStore } from '../pack-stats-worker/firestore.js';
import { serviceToken } from '../pack-stats-worker/auth.js';
import { finish, inspectGame } from '../pack-stats-worker/statistics.js';
import { emptyStats, projectGame, validStatsId } from '../src/utils/packStatistics.js';

export async function importGames(store, { apply = false, resume = false, pageSize = 40, onPage = () => {} } = {}) {
    const [job] = await store.read(['packStatsJobs/import']);
    if (resume && (!apply || !job.data?.after)) throw new Error('No interrupted write pass to resume');
    let after = resume ? job.data.after : null;
    const totals = new Map();
    const report = { scanned: 0, plays: 0, candidates: 0, unknownFinishTimes: 0, processed: 0,
        alreadyProcessed: 0, reasons: {}, packs: [], partial: resume };
    for (;;) {
        const rows = await store.rooms(after, pageSize);
        for (const { path, data: room } of rows) {
            report.scanned++;
            const id = path.split('/')[1];
            if (!validStatsId(id)) throw new Error('Unsupported room ID. Review source data.');
            const [receipt, recap] = await store.read(['packStatsGames/' + id, path + '/recap/summary']);
            const result = await inspectGame(store, id, room, recap.data);
            report.reasons[result.reason] = (report.reasons[result.reason] || 0) + 1;
            if (result.play) {
                report.plays++;
                if (result.candidate) {
                    report.candidates++;
                    if (!result.finishedAt) report.unknownFinishTimes++;
                }
                const stats = totals.get(room.packId) || emptyStats();
                totals.set(room.packId, projectGame(stats, result, id, result.finishedAt).totals);
            }
            if (receipt.data) report.alreadyProcessed++;
            else if (apply) {
                const applied = await finish(store, id, { imported: true });
                if (applied.duplicate) report.alreadyProcessed++;
                else report.processed++;
            }
            after = id;
        }
        const done = rows.length < pageSize;
        if (apply) {
            await store.commit([[job, { after: done ? null : after }]]);
            if (!done) Object.assign(job, (await store.read([job.path]))[0]);
        }
        onPage(report.scanned);
        if (done) break;
    }
    for (const [packId, expected] of totals) {
        const [actual] = await store.read(['packStats/' + packId]);
        const record = expected.record;
        const matches = actual.data?.plays === expected.plays &&
            actual.data?.record?.gameId === record?.gameId && actual.data?.record?.score === record?.score &&
            actual.data?.record?.name === record?.name;
        report.packs.push({ packId, plays: expected.plays, highScore: record?.score ?? null,
            matches: resume ? null : matches });
    }
    return report;
}

async function main() {
    const { values } = parseArgs({ options: {
        project: { type: 'string' }, namespace: { type: 'string' },
        apply: { type: 'boolean' }, resume: { type: 'boolean' }
    } });
    if (!validStatsId(values.project) || !validStatsId(values.namespace) || !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
        throw new Error('Set GOOGLE_APPLICATION_CREDENTIALS and supply --project and --namespace');
    }
    if (process.env.FIRESTORE_EMULATOR_HOST) throw new Error('This operator command targets cloud Firestore. Unset FIRESTORE_EMULATOR_HOST first.');
    const account = JSON.parse(await readFile(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'));
    if (values.project !== account.project_id) throw new Error('Project mismatch');
    console.error(values.apply ? 'APPLY' : 'READ ONLY', values.project, values.namespace);
    const store = createStore(values.project, values.namespace, serviceToken(account));
    const report = await importGames(store, { ...values, onPage: count => console.error('Scanned', count) });
    console.log(JSON.stringify(report, null, 2));
    if (values.apply && report.packs.some(pack => pack.matches === false)) process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch(error => {
        console.error(error instanceof SyntaxError ? 'Invalid credential or response format' : error.message);
        process.exitCode = 1;
    });
}
