import type { BuildReport, Publication, PublicationsState } from '@portfolio/shared-types/admin';
import { and, desc, eq } from 'drizzle-orm';

import type { Db } from '../open-database.ts';
import { publications } from '../schema.ts';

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
 * Something the public site shows changed (a publish, a tool, a text
 * alternative): the site is rebuilt. Without a builder (development, tests),
 * the pages change at the next deploy.
 */
export function siteChanged(app: { config: { BUILDER_TOKEN: string }; db: Db }): void {
  if (app.config.BUILDER_TOKEN) requestBuild(app.db, Date.now());
}

/**
 * The builder's next job: the waiting request. There is one builder, and it
 * asks only when it is idle, so a build still marked running died with it
 * (a restart, a kill): it is marked failed first.
 */
export function claimBuild(db: Db, now: number): number | null {
  return db.transaction((tx) => {
    tx.update(publications)
      .set({
        status: 'failed',
        finishedAt: now,
        log: 'The build was interrupted: the builder restarted before it ended.',
      })
      .where(eq(publications.status, 'building'))
      .run();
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

export function publicationsState(db: Db, builderSeenAt: number | null = null): PublicationsState {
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
    builderSeenAt: iso(builderSeenAt),
  };
}
