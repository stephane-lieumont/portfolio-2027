# Spec 04 — Back office (draft)

Drafted on 2026-11-15 from Stéphane's brief. **Status: draft, to settle with him before the work starts.** It starts after the client-references PR is merged and the responsive audit is done (Stéphane, 2026-11-15). The interactive CV is out of scope: it is a V2.

> « Il faudrait servir les projets avec description détaillée dev et graphisme, les technos dev et graphisme. Pense à des modèles de données qui permettront d'administrer ça dans un back office dédié au site. Il faudra une communication front, back, MinIO. Le back office sera caché et protégé par des identifiants que je pourrais modifier de manière sécurisée. Il faudra trouver une solution pour faire en sorte que ce ne soit que moi qui ai accès à ce back office. Secure cookie httpOnly obligatoire après connexion. »

## 1. What the back office manages

**The guiding rule** (Stéphane, 2026-11-15): « l'idée est de pouvoir éditer les champs qui sont amenés à évoluer avec le temps ». Editable is the content that changes with his career: the works, the tools, the Stack, the world pages' highlighted technologies, his current position, the facts and ledes, the CV file and the social links. Not editable: the design's structure and the interface strings (navigation, form labels, error messages, accessibility texts), which stay in the code and in the xlf files — except the header's role line, the contact copy and the legal notice, which are content (§3b).

| Domain                                                          | Entity                  | Today                                                                         |
| --------------------------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------- |
| Dev work, client references included                            | `Project`               | `apps/api/src/db/seed/content.ts`, served read-only (ADR-0022)                |
| 3D work                                                         | `Artwork` (+ its views) | same file                                                                     |
| Dev and 3D tools and their icons                                | `Tool` (below)          | `tools` table, seeded from `seed/tools.ts`, `GET /api/tools`                  |
| The world pages' Stack section and its « Maîtrise » points      | `StackEntry` (below)    | `stack` table, seeded from `seed/stack.ts`, `GET /api/stack`                  |
| Media (renders, presentation visuals, client logos, tool marks) | `MediaAsset`            | `media_assets` table, seeded from `seed/media.ts`; files in MinIO + `public/` |

**The world pages' top content** is editable too, as plain fields with the structure kept as it is: « dans le back office il faudra aussi éditer les technos en haut de la page, si je change de stack prio, le sous-titre du poste occupé et les éléments de description ; on conserve la structure, ce ne sera que des champs modifiables ». That is the highlighted technologies (« Angular · .NET · TypeScript », tool references, reordered when his priority stack changes), the subtitle carrying his current position, and the description elements (the facts list and the lede). Their data stays in `core/data/world-content/world-content.ts` for V1 and moves to the API with the back office (#54). The contact page stays static for this first version.

Every visitor-facing text is `{ fr, en }` and both languages are required to publish (ADR-0017). Drafts may be incomplete; **publishing validates the full schema**.

## 2. Data model additions to spec 03

Settled with Stéphane on 2026-11-15 and built in V1 (ADR-0022): the tools, the Stack and the media are tables the API reads; the V1.1 back office writes them.

**`Tool`** (`tools`) replaces the hard-coded registries, so a new technology is a record, not a code change:

| Field   | Type       | Notes                                                                                  |
| ------- | ---------- | -------------------------------------------------------------------------------------- |
| `id`    | uuid       | What works and Stack entries reference.                                                |
| `slug`  | kebab-case | Unique. A readable key (the world pages' eyebrow, the CSS), never what a work stores.  |
| `label` | localized  | « Tests unitaires » / « Unit tests »; most are proper names, the same in both.         |
| `icon`  | asset id?  | A `mark` media asset, a monochrome SVG or PNG drawn as a mask; empty → the name alone. |

A tool has no world: the same tool may be credited by a dev project and a 3D piece, and may sit in both Stack sections.

**`StackEntry`** (`stack`): one row per tool shown in a world's Stack section.

| Field      | Type                                                 | Notes                                                                                       |
| ---------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `id`       | uuid                                                 |                                                                                             |
| `tool`     | tool id                                              | Foreign key, `ON DELETE RESTRICT`. **Unique with `domain`**: one entry per tool per domain. |
| `domain`   | `'dev' \| 'cgi'`                                     | The world whose page shows it.                                                              |
| `position` | integer                                              | Its order in that section, ascending.                                                       |
| `points`   | `{ strongLine: localized; secondLine: localized }[]` | 2–6, ordered, a JSON array on the row validated by `stackEntryRecordSchema`.                |

The mockup's grouped names in the Stack (« RxJS / Signals », « .NET / C# ») are not in the model: the front end keeps them as labels (`tool-marks.ts`), as before. To settle: a per-entry name if Stéphane wants to edit them.

**Works reference tools by id.** `Project.technologies` and `Artwork.software` store tool ids inside the work's JSON document, so renaming a slug never breaks a reference; the API answers with each tool resolved (`id`, `slug`, `label`, `icon`). **Deleting a tool still in use is refused**: the Stack's foreign key restricts it in SQLite, and `deleteTool` (`apps/api/src/db/tool-usage/`) checks the works' documents, which no constraint sees, and returns where the tool is used (`toolUsage`) so the back office can say so.

**`Project`** gains what the client references introduced (`logo`, `logoTint`, `startedAt`, `releasedAt` nullable for ongoing work, `googlePlayUrl`, optional presentation visual) — already in spec 03 with the references PR.

**`MediaAsset`** (`media_assets`): `purpose` (`render`, `cover`, `presentation`, `logo`, `mark`) so the media library can filter; `storage` (`bucket` for MinIO, `site` for the web app's `public/`) and `key` (a bucket object key, or a root-relative path); `contentType`, intrinsic `width` and `height` (an SVG's viewBox may be fractional), localized `alt` (blank in both for a decorative mark), `averageColor`, a raster logo's WebP `variants`, and `byteSize`, known once the API receives the file (V1.1 upload, #55). Works name their images by asset id and the API resolves them into the shapes the site renders. Still to add with the back office: `focal` for renders (ADR-0015, in the `Artwork` document for now) and an owner reference (spec 03 « Media ownership »), which the shared marks contradict: React and React Native show one file.

**Ordering** stays derived (spec 03: newest first), no manual sort.

## 3. Front ↔ back ↔ MinIO

- **Reads (public)**: `GET /api/projects`, `/api/artworks`, `/api/tools`, `/api/stack?domain=dev|cgi`, works published only, every reference resolved and Zod-validated on the way out. Images keep coming from the bucket through nginx `/medias` (ADR-0003, ADR-0012).
- **The public site stays prerendered** (ADR-0008): the build reads the API (done in V1, ADR-0022), and **publishing triggers a rebuild** (a CI job or a deploy hook). No Node process serves the public site. To decide: rebuild trigger and its delay (minutes) versus a preview mode.
- **Writes (admin)**: `POST/PATCH/DELETE /api/admin/...`, all behind `requireAdmin`, each body validated by the shared Zod schema.
- **Uploads**: the browser sends the file to the API, which checks type and size **server-side**, writes it to MinIO, derives the WebP variants (existing `media:derive` logic) and records the `MediaAsset`. The bucket stays publicly readable and never publicly writable. No presigned PUT for now: one path, fully validated.
- **The admin UI** is a separate lazy Angular area (`features/admin/`) excluded from prerendering and from the public bundle, so no admin code ships to visitors.
- **Preview before publishing** (Stéphane, 2026-11-15: « prévoir l'aperçu dans le back office des éléments en brouillon non publiés pour vérifier si l'intégration se fera correctement »). A draft, or the pending edit of a published record, is shown in the back office exactly as the public page will render it, in French and in English, at phone and desktop widths, before « Publier le site ». The preview reuses the public page components fed by the admin API (drafts included, behind `requireAdmin`), rendered client-side in the admin area — never prerendered, never reachable without a session, `noindex`. It also shows what the build would check: the meta description length, the presence of both languages, the visual rule (logo or presentation visual), the derived image sizes.

## 3b. The editing interface (Stéphane, 2026-11-30)

Prototype: `.claude/runtime/prototypes/back-office.html` (served locally as `/admin-proto.html`, never committed under `public/`).

- **The site itself, in edit mode.** Signed in at `/admin`, Stéphane sees the public pages as they are, with an admin bar on top (the page, the count of unpublished drafts, « Publier le site », log out) and a pencil on every editable section: the hero (highlighted tools, current position), the introduction and its facts, each work, the Stack. « Ajouter un projet » / « Ajouter une œuvre » sits in the works' heading.
- **A drawer for each record**, simple to fill: tabs Essentiel · Textes · Technos · Images · Liens · Vérifier · Historique. Tools are chips picked from the `tools` table by search, reordered by drag and drop, created on Enter. Images are dropped in, one marked as the cover, each with its alt text in both languages. « Vérifier » lists what publishing requires; a draft may be incomplete.
- **The page shows the drafts** (« lorsque j'enregistre je devrais voir le résultat sur la page en brouillon »): edit mode renders every draft in place, changed parts highlighted, a « Brouillon / En ligne » switch to compare with what visitors see.
- **One publish button, in the admin bar** (Stéphane, 2026-11-30): « Publier le site » lists every pending draft with what still blocks it (« Compléter » opens the record at « Vérifier »), and publishes the complete ones together, one rebuild. The drawer saves; it never publishes.
- **The role word keeps its accent letters**: the hero's current position is edited with the letters set in the italic accent (the A of LEAD), picked by clicking them; today they are hard-coded positions in `world-hero.component.ts` (`ACCENTS`).
- **French and English are written together** (Stéphane, 2026-11-30: « on ne peut pas ajouter ou modifier de texte si l'anglais et le français ne sont pas renseignés »): every text field shows its French and English inputs one above the other, there is no language switch. A text written in one language only is flagged at once (« à écrire aussi en anglais ») and « Enregistrer » stays disabled until the pair is complete; the background autosave still keeps the typing, and such a draft cannot be published.
- **The contact page and the legal notice are editable too** (Stéphane, 2026-11-30). Contact: title, introduction, portrait caption; a passage in the other language is written `{Hello World}` and rendered with its `lang`. Legal notice: title, introduction and its sections (heading and paragraphs, added, removed and reordered); a link is written `[texte](/chemin)` or `[texte](https://…)`, nothing else is markup. Both are interface strings in the xlf files today and move to the API with the back office; the form's labels stay in the code.
- **Forms check the minimum the design needs** (« le minimum d'informations pour ne pas dénaturer le design »): every field has a required flag and a length range, every list a count range (tools, mission steps, facts, Stack points 2–6), both languages are checked. Messages sit under the field as it is typed, badges count them per tab and per language, « Vérifier » lists them with a « Corriger » link. A draft saves whatever it holds; publishing refuses a record with a problem. The limits start from the longest content online on 2026-11-30 plus a margin (project title 40, mission step 130 and 8 at most, fact value 64, Stack strong line 44 and detail 140) and are to be measured on the real layout. The same rules live in the shared Zod schemas, so the API refuses what the form refuses.
- **Every tool has an icon, picked from a catalog** (Stéphane, 2026-11-30: « récupérer les icônes svg des technos les plus connues et avoir une icône par défaut »). The picker searches about 190 marks by name or alias, filtered by family (web, mobile, data, infra, tools, 2D, 3D): Simple Icons 13.21.0 (CC0, the version the site already ships) plus the site's own marks (Azure, Azure DevOps, Segment, and the 3D tools Simple Icons dropped: ZBrush, 3ds Max, V-Ray, Substance Painter). A new tool gets its icon by name automatically (« .NET / C# » → .NET, « React Native » → React); with no match it shows the default mark (Lucide `box`) until one is chosen. « Importer un SVG » takes a 100 KB SVG at most, sanitized server-side. Every icon is drawn as a mask in the site's ink, as today. Choosing a catalog icon creates the `mark` media asset that `Tool.icon` references.
- **The header's role line is content too** (« LEAD TECH & GRAPHISTE 3D », Stéphane 2026-11-30): edited from a pencil beside it, `{ fr, en }`, 3 to 32 characters. Today it is the interface string `@@site.role` in the xlf files; it moves to the API with the back office.
- **The admin works on a phone**: the drawer takes the full width under 600px, its tabs wrap onto a second row, the admin bar scrolls sideways under 900px rather than hiding anything (CLAUDE.md: no feature removed by width), log out becomes an icon under 600px, and every button stays on one line, ending in an ellipsis when it does not fit (Stéphane). Measured at 320, 390, 768 and 1440px: nothing overflows.
- **The hero, the introduction and the Stack belong to a world**: each world has its own draft and history for them; the header's role line is shared. The edit controls keep AA on both grounds: orange on the dark developer world, near-black on the orange 3D world.
- **Reordering is by drag and drop** on a ⋮⋮ handle, with no arrows on screen (Stéphane); the handle also moves with the arrow keys, and a plain click on it offers « Monter / Descendre » (WCAG 2.5.7).
- **Drafts survive a refresh** (« en cas de refresh il reprend ce brouillon »): every change is saved as a server-side draft of the record as it is typed, and reopening the record resumes it, from any device. « Revenir à la version publiée » drops the draft.
- **Start over from the published site** (Stéphane, 2026-11-30): « Publier le site » also offers « Tout abandonner », which asks for confirmation, names every draft it drops, then deletes them all (and pending visibility switches); the published site and the version history are untouched.
- **Images go into the slots the model has, cropped to the design** (Stéphane, 2026-11-30: « les images doivent être recadrées pour respecter le design du site »). A project is either a client reference with its **logo** (SVG or transparent PNG, never cropped), or a project shown with a **cover cropped to 4:3** in a built-in cropper (drag or arrow keys, zoom, what is cut shown dimmed; the original is kept so it can be re-cropped) plus a **presentation visual** shown whole on wide screens, with a preview of the page's centred 2:1 and 3:2 crops on tablet and phone, and an optional caption. A 3D piece has one **render**, never cropped by the viewer; its **focal point** is set by clicking the image (or arrow keys), with previews of the mosaic's 4:3 and 2:1 crops. Every image carries its text alternative in both languages.
- **Version history**: every publication of a record keeps a version (date, content). « Restaurer » loads a version into the draft; nothing changes on the site until it is published again.
- **Works can be deactivated, edited or deleted for good.** « Visible sur le site » hides a work from the public site without losing it (shown dimmed with « masqué » in edit mode). « Supprimer » asks for confirmation inside the drawer, then deletes the work, its drafts and its history; its images stay in the media library.

## 3b'. Visitors never see an unpublished change (Stéphane, 2026-11-30)

« Les utilisateurs qui visitent mon site ne doivent pas voir les modifications tant que je n'ai pas publié. » Guaranteed at every layer, and tested:

1. **The public site is static files built from published content only** (ADR-0008, ADR-0025): nothing a visitor loads changes until « Publier le site » runs a build.
2. **The public API serves published, visible records only**; drafts, versions and hidden works are read only under `/api/admin/*`, behind the session (ADR-0019).
3. **A draft's uploads stay private** under a `pending/` prefix that nginx refuses to serve; they move to public keys when published.
4. **The admin and its preview** (`/admin`, `/en/admin`, ADR-0026) need the session, are client-rendered only, `noindex`, out of the sitemap; the public content store cannot hold a draft.
5. **Tests**: an API test asserts no draft value appears on any public route; an e2e test edits a draft and checks the public page and API are unchanged until publish.

## 3c. What the review of the prototype changes (2026-11-30)

A contradiction pass on spec 04 and the prototype found these; they are resolved here before any code.

- **Visibility and deletion are publishable changes**, listed in « Publier le site » like any draft. « Tout abandonner » drops pending changes only, never an already published hide. Deleting a work keeps its version history until the deletion is published.
- **Limits come from one table** that generates both the form's rules and the shared Zod schemas, checked against the current seed and the production database before it ships; mission steps may be empty (client references), as the schema says.
- **Every field maps to a schema path** before the UI is built: slugs `{ fr, en }` (locked after the first publish, unlocking warns that shared links break), `presentationCaption`, `logoTint`, `logoPlate`, an artwork's `featured` and `focal`, the contact portrait; new schemas for the legal notice (structured blocks, the publisher and host sections required), the header role line and the role word's accents per language; `eyebrowTools` by tool id.
- **Publishing validates server-side in one transaction**: the full schema and every reference (tools, media), drafts and versions included when a tool or a medium is deleted; restoring a version names the references that are gone.
- **Drafts carry a revision**: autosave sends it and gets a conflict when another tab or device wrote meanwhile; a banner offers to reload. Autosave on an expired session keeps the changes, asks to sign in again in place, then replays them.
- **« Enregistrer » goes**: autosave plus a status line (« Enregistré », « Hors ligne — enregistré localement », « Français et anglais requis »). The draft endpoint accepts incomplete documents within a bounded schema (types, 64 KB, no unknown key).
- **Same in both languages**: a toggle for proper names (title, tool label) mirrors the French; URLs, dates and `series` stay single. **Stale English**: each English text records the French it was written against; when the French changes, « English to review » blocks publishing until confirmed.
- **Uploads stay private until published** (a `pending/` prefix nginx refuses), SVG only for logos and tool marks, 100 KB, sanitized server-side and served with `Content-Security-Policy: sandbox` and `nosniff`; raster pixel count capped before deriving.
- **Links**: `/path` (no `//`, no backslash, a known route, localized per tree) or `https://host/…`; parsed to a tree and rendered by Angular, never `innerHTML`. `{…}` marks a passage in the other language.
- **Tools**: Enter on an unknown name opens a small « new tool » form (both labels, slug, icon) with duplicate detection; a tool is created, and its icon changed, in the tool itself, which says where it is used. SVG marks may live in the bucket.
- **A new record gets its id and draft row on « Ajouter »**; one left empty is discarded on close.
- **Publications have states** (queued, building, live, failed with a log excerpt), one build at a time, later publishes queued together; the admin bar shows it, and « en ligne » means deployed.
- **The header role line also feeds every page's title, Open Graph and JSON-LD**: « Vérifier » shows them.
- **Accessibility**: the drawer is a native `<dialog>` (focus trapped, the page inert, focus back to the pencil, Escape closes only the topmost layer); errors tied to their field (`aria-describedby`, `aria-invalid`); a real tabs pattern; the icon grid a radio group; `lang="en"` on English inputs; tool chips reorder with the same handle, keys and menu as other lists; pencils always faintly visible, not on hover only; « changed » marked by a label, not a tint alone; error red darkened to keep 4.5:1.
- **The two architecture decisions are settled**: publishing builds on the VPS (ADR-0025); the admin previews drafts live through a content store, in both trees (ADR-0026).

Data consequences, to settle in the model: a `drafts` table (record kind + id → document, updated at) or a draft column per record; a `versions` table (record kind + id, published at, document); `works.visible` beside `status`.

## 4. Access: only Stéphane

Settled by ADR-0019 (accepted 2026-11-30), which replaces this section's first draft: the admin at `/admin`; credentials as GitHub secrets (`ADMIN_EMAIL`, an argon2id `ADMIN_PASSWORD_HASH`, `ADMIN_TOTP_SECRET`), changed by updating the secret and redeploying; password plus a TOTP code, a code accepted once; server-side sessions in `admin_sessions` (only the id's SHA-256 stored, idle 2 h, absolute `SESSION_TTL_HOURS`), revoked when any secret rotates; a `__Host-admin` cookie (`Secure`, `HttpOnly`, `SameSite=Strict`); a CSRF token on every write; 5 login attempts per address per 15 minutes and a fixed delay; no IP allowlist.

## 5. Open questions for Stéphane

1. ~~Second factor: TOTP or passkey?~~ TOTP, credentials as GitHub secrets, `/admin`, no IP filter (Stéphane, 2026-11-30; ADR-0019 accepted). §4 is superseded by ADR-0019 where they differ.
2. Rebuild on publish: acceptable to wait a few minutes before a change is live? And where does the build run (§3c)?
3. How does the admin preview drafts in both languages with the public components (§3c)?
4. ~~Move the world pages to the back office?~~ Their top content, yes, as plain fields (§1, #54); the contact copy later.
5. ~~Where does production run?~~ The OVH VPS, GHCR images, deployed on a version tag (V1).
