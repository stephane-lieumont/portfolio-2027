# ADR-0026 — A content store behind the public components, so the admin previews drafts live

- **Status**: Accepted
- **Date**: 2026-11-30
- **Amends**: ADR-0022 (how components read content), ADR-0017 (where the admin lives)

## Context

Stéphane wants the back office to be the site itself, in edit mode, showing his drafts in place as he types, in French and in English (spec 04 §3b). A clickable prototype did it by painting drafts over the static page, French only; the review of 2026-11-30 (spec 04 §3c) showed why that cannot ship: the public components import `content.generated.ts` synchronously (ADR-0022), so nothing can feed them drafts, and interface strings are compiled per locale (ADR-0017), so the French build cannot render the English page.

On 2026-11-30 Stéphane chose a live preview inside the app (« Dans l'app, en direct ») over a staging build.

## Decision

- **Public components read content from an injectable `ContentStore`** (`core/stores/content/`), never from `content.generated.ts` directly. Its default provider serves the generated file, synchronously, so prerendering and the public bundle behave exactly as today.
- **The admin provides another store**: the published content from the admin API, with Stéphane's drafts overlaid, updated as autosave answers. The same components render the same pages from it; no admin code reaches them.
- **The admin exists in both trees**, `/admin` and `/en/admin`, so each language previews with its own compiled interface strings. The admin's own interface is French in both; the language switch in the admin bar moves between the trees on the same page. Both are client-rendered only, never prerendered, `noindex`, absent from the sitemap.
- **Edit mode is the public route under `/admin`** (`/admin/developpeur`, `/en/admin/developer`, …) with the admin bar, the pencils and the drawer around it. A new or unpublished work's page renders there too, from its draft.
- **The admin area is a lazy chunk** behind the session guard; the public routes never import it.

## Consequences

- Drafts are seen exactly as they will be published, in both languages, the moment they are typed; a new project's page can be previewed before it exists publicly.
- **A refactor first**: every component that imports generated content moves to the store (world pages, the work lists, the project page, the viewer, page metadata). Behaviour must not change; the e2e suite and the prerender check are the guard.
- Two admin entries to serve: nginx sends `/admin*` and `/en/admin*` to each tree's client shell instead of a prerendered page.
- The store's admin provider holds every draft in memory: fine for a site of tens of records, to revisit if it grows by orders of magnitude.
- A component that reads the store wrongly could, in principle, render a draft publicly; the public provider cannot hold one (it is built from published content only), and a test asserts no draft field reaches a public route (spec 04 §3c).

## Alternatives considered

- **A staging build per preview**: simpler code, but minutes per preview and an approximate edit mode; rejected by Stéphane.
- **Painting drafts over the static page**, as the prototype does: French only, breaks Angular's scoped styles and entrances, cannot show a page that does not exist yet.
- **The admin in the French tree only**: one entry, but no faithful English preview, since English interface strings exist only in the English build.
