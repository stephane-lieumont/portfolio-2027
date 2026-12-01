import type { BuildReport, Publication } from '@portfolio/shared-types/admin';
import { and, desc, eq, lt } from 'drizzle-orm';

import type { Db } from '../open-database.ts';
import { publications } from '../schema.ts';

/** A build still running after this has died with its container: the next one may start. */
export const BUILD_TIMEOUT_MS = 20 * 60 * 1000;

/** The end of a failed build's output: what the back office shows. */
const LOG_TAIL = 4000;

type PublicationRow = typeof publications.$inferSelect;

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

export function publicationOf(row: PublicationRow): Publication {
  return {
    id: row.id,
    status: row.status,
    requestedAt: new Date(row.requestedAt).toISOString(),
    startedAt: iso(row.startedAt),
    finishedAt: iso(row.finishedAt),
    log: row.log,
  };
}

/** A publish asks for a rebuild; one already waiting takes it along. */
export function requestBuild(db: Db, now: number): void {
  db.transaction((tx) => {
    const waiting = tx.select().from(publications).where(eq(publications.status, 'queued')).get();
    if (!waiting) tx.insert(publications).values({ status: 'queued', requestedAt: now }).run();
  });
}

/**
 * The builder's next job: the waiting request, unless a build is running.
 * One that ran past the timeout is marked failed first.
 */
export function claimBuild(db: Db, now: number): number | null {
  return db.transaction((tx) => {
    tx.update(publications)
      .set({ status: 'failed', finishedAt: now, log: 'The build did not report back in time.' })
      .where(
        and(
          eq(publications.status, 'building'),
          lt(publications.startedAt, now - BUILD_TIMEOUT_MS),
        ),
      )
      .run();
    if (tx.select().from(publications).where(eq(publications.status, 'building')).get()) {
      return null;
    }
    const waiting = tx.select().from(publications).where(eq(publications.status, 'queued')).get();
    if (!waiting) return null;
    tx.update(publications)
      .set({ status: 'building', startedAt: now })
      .where(eq(publications.id, waiting.id))
      .run();
    return waiting.id;
  });
}

/** Records how a build ended; false when it was not the running one. */
export function reportBuild(db: Db, report: BuildReport, now: number): boolean {
  const done = db
    .update(publications)
    .set({
      status: report.ok ? 'live' : 'failed',
      finishedAt: now,
      release: report.release ?? null,
      log: report.ok ? null : (report.log ?? '').slice(-LOG_TAIL),
    })
    .where(and(eq(publications.id, report.id), eq(publications.status, 'building')))
    .run();
  return done.changes === 1;
}

export function publicationsState(db: Db): {
  latest: Publication | null;
  lastLive: Publication | null;
} {
  const latest = db.select().from(publications).orderBy(desc(publications.id)).get();
  const lastLive = db
    .select()
    .from(publications)
    .where(eq(publications.status, 'live'))
    .orderBy(desc(publications.id))
    .get();
  return {
    latest: latest ? publicationOf(latest) : null,
    lastLive: lastLive ? publicationOf(lastLive) : null,
  };
}
