-- Glossary import staging tables (schema `staging`)
-- Project: Stage 4 skill development · design/glossary-import-plan.md
-- 2026-11-24 · v1.1 (editor access + decision audit)
--
-- Two staging levels, mirroring how a Word glossary row becomes `public.glossaries` rows:
--   staging.glossary_entries : one row per Word glossary row (entry level: authority + definition decisions)
--   staging.glossary_names   : one row per name of an entry (= one future public.glossaries row)
-- plus staging.glossary_batches (one import run) and staging.glossary_edges (related entries).
--
-- Constraints mirror public.glossaries (same FK targets, same controlled values), but the links
-- that are resolved during validation (authority_uuid, name_uuid) are NULLABLE here. Promotion to
-- public.glossaries requires every link to be resolved: see staging.glossary_promotion_blockers.
--
-- Editors work in these tables directly: access follows public.glossaries
-- (read: authorize('editor.read'); write: authorize('editor.edit'); batch delete: authorize('editor.admin')).
-- Not part of the infra repo migrations (decided 2026-11-24). Idempotent: safe to re-run.

begin;

create schema if not exists staging;

-- ---------------------------------------------------------------------------
-- 1. Batches: one import run of one Word document
-- ---------------------------------------------------------------------------
create table if not exists staging.glossary_batches (
  uuid            uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  created_by      uuid references auth.users(id),
  work_uuid       uuid not null references public.works(uuid) on update cascade,
  work_xmlid      text not null,                 -- e.g. UT22084-042-001
  toh             text,                          -- e.g. toh60
  source_file     text not null,                 -- vetted .docx file name
  source_sha256   text not null,
  parser_version  text not null,                 -- glossary_parse.py version
  matcher_version text,                          -- glossary_match.py version
  status          text not null default 'staged'
                  check (status in ('staged', 'matching', 'in_review', 'ready', 'promoted', 'rolled_back', 'abandoned')),
  promoted_at     timestamptz,
  promoted_by     uuid references auth.users(id),
  notes           text
);
comment on table staging.glossary_batches is
  'One glossary import run (one vetted Word document for one work). Rows in the other staging.glossary_* tables belong to a batch; deleting a batch deletes its staged rows.';

-- ---------------------------------------------------------------------------
-- 2. Entries: one per Word glossary row
-- ---------------------------------------------------------------------------
create table if not exists staging.glossary_entries (
  uuid                   uuid primary key default gen_random_uuid(),
  batch_uuid             uuid not null references staging.glossary_batches(uuid) on delete cascade,
  work_uuid              uuid not null references public.works(uuid) on update cascade,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),

  -- source (as written in Word)
  row_ref                text not null,         -- table + row number, e.g. 'term-12'
  table_type             text not null check (table_type in ('term', 'person', 'place', 'text')),
  classification_xmlid   text not null          -- authority classification implied by the table
                         check (classification_xmlid in ('eft-term', 'eft-person', 'eft-place', 'eft-text')),
  raw_cells              jsonb not null,        -- the seven cells exactly as written, before normalisation
  wylie                  text,                  -- normalised cell text (variants stay comma-separated)
  sanskrit               text,
  skt_source             text check (skt_source is null or skt_source in ('AS', 'AO', 'AD', 'AA', 'RP', 'RS', 'SU')),
  chinese                text,
  chinese_language       text check (chinese_language is null or chinese_language in ('zh', 'Pi-Ltn')),
  translation            text,
  alternatives           text,
  definition_raw         text,                  -- definition cell text
  definition_html        text,                  -- converted to the glossaries HTML convention
  standard_marker        text not null default 'none'
                         check (standard_marker in ('none', 'only', 'appended')),  -- “Standard definition.” / “… + use standard definition”
  reference_tags         jsonb not null default '[]'::jsonb,  -- <Reference Toh …> found in the definition (I-REFLINK)
  word_comments          jsonb not null default '[]'::jsonb,  -- original Word comments on the row (author, date, text)

  -- authority decision (step 3)
  authority_status       text not null default 'pending'
                         check (authority_status in ('pending', 'matched', 'probable', 'ambiguous', 'new',
                                                     'accepted', 'approved_new', 'rejected')),
  authority_uuid         uuid references public.authorities(uuid),
  authority_candidates   jsonb not null default '[]'::jsonb,  -- scored candidates with evidence
  new_authority          jsonb,                               -- proposed headword / headword_language / label for 'new'
  authority_decided_by   uuid references auth.users(id),
  authority_decided_at   timestamptz,

  -- definition decision (steps 5–6)
  definition_rend        text check (definition_rend is null or definition_rend in
                         ('incompatibleWithStandard', 'overrideWithStandard', 'prependWithStandard', 'appendWithStandard')),
  definition_source      text check (definition_source is null or definition_source in ('own', 'standard', 'copied', 'none')),
  definition_final       text,                                -- HTML written to the translationMain row
  definition_copied_from uuid references public.glossaries(uuid),  -- source row when definition_source = 'copied'
  definition_similarity  numeric(4, 3),                       -- own text vs standard (0–1), when both exist
  definition_decided_by  uuid references auth.users(id),
  definition_decided_at  timestamptz,

  -- output identifiers and checks
  glossary_xmlid         text,                                -- {work xmlId}-{n}
  text_hits              integer,                             -- occurrences of the renderings in the translation (step 9)
  issues                 jsonb not null default '[]'::jsonb,  -- [{rule, severity: blocking|warning, message}]
  editor_note            text,

  constraint glossary_entries_row_unique unique (batch_uuid, row_ref),
  constraint glossary_entries_copied_needs_source
    check (definition_source is distinct from 'copied' or definition_copied_from is not null),
  constraint glossary_entries_resolved_needs_authority
    check (authority_status not in ('matched', 'accepted') or authority_uuid is not null)
);
create unique index if not exists glossary_entries_glossary_xmlid_key
  on staging.glossary_entries (work_uuid, glossary_xmlid) where glossary_xmlid is not null;
create index if not exists glossary_entries_batch_idx on staging.glossary_entries (batch_uuid);
create index if not exists glossary_entries_authority_idx on staging.glossary_entries (authority_uuid);
create index if not exists glossary_entries_status_idx on staging.glossary_entries (batch_uuid, authority_status);
comment on table staging.glossary_entries is
  'One row per Word glossary row. Holds the raw cells, the authority decision and the definition decision. Its names are in staging.glossary_names.';

-- ---------------------------------------------------------------------------
-- 3. Names: one per name of an entry = one future public.glossaries row
-- ---------------------------------------------------------------------------
create table if not exists staging.glossary_names (
  uuid                uuid primary key default gen_random_uuid(),   -- becomes public.glossaries.uuid on promotion
  entry_uuid          uuid not null references staging.glossary_entries(uuid) on delete cascade,
  batch_uuid          uuid not null references staging.glossary_batches(uuid) on delete cascade,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  source_column       text not null check (source_column in ('wylie', 'sanskrit', 'chinese', 'translation', 'alternatives')),
  position            smallint not null default 1,                -- order within the cell (1 = first variant)
  language            text not null check (language in ('Bo-Ltn', 'Sa-Ltn', 'zh', 'Pi-Ltn', 'en')),
  content             text not null check (btrim(content) <> ''),
  content_transformed text,                                       -- Tibetan Unicode for Bo-Ltn

  -- same columns and controlled values as public.glossaries
  term_type           text check (term_type is null or term_type in ('translationMain', 'translationAlternative')),
  attestation         text check (attestation is null or attestation in
                      ('attestedSource', 'attestedOther', 'attestedDictionary', 'attestedApproximate',
                       'reconstructedPhonetic', 'reconstructedSemantic', 'sourceUnspecified')),
  gloss_mode          text not null default 'match' check (gloss_mode in ('match', 'marked')),
  verified            text not null default 'false' check (verified in ('true', 'false')),

  -- name validation (step 4)
  name_status         text not null default 'pending'
                      check (name_status in ('pending', 'existing', 'new_variant', 'conflict', 'near_miss', 'approved_new')),
  name_uuid           uuid references public.names(uuid),         -- resolved existing name, or created on promotion
  conflict_authority_uuid uuid references public.authorities(uuid),  -- authority the name already belongs to, when 'conflict'
  near_miss_of        text,                                       -- existing name it nearly matches (typo?), when 'near_miss'

  name_decided_by     uuid references auth.users(id),
  name_decided_at     timestamptz,
  xmlid               text,                                       -- {glossary_xmlId}/{lang}/{k}
  name_xmlid          text,
  issues              jsonb not null default '[]'::jsonb,

  constraint glossary_names_unique unique (entry_uuid, language, content),
  constraint glossary_names_en_term_type
    check ((language = 'en') = (term_type is not null)),          -- termType only on English rows, always set there
  constraint glossary_names_existing_needs_uuid
    check (name_status <> 'existing' or name_uuid is not null)
);
-- exactly one translationMain per entry (at most one enforced here; "at least one" checked at promotion)
create unique index if not exists glossary_names_one_main
  on staging.glossary_names (entry_uuid) where term_type = 'translationMain';
alter table staging.glossary_names add column if not exists name_decided_by uuid references auth.users(id);
alter table staging.glossary_names add column if not exists name_decided_at timestamptz;
create index if not exists glossary_names_batch_idx on staging.glossary_names (batch_uuid);
create index if not exists glossary_names_lookup_idx on staging.glossary_names (language, lower(content));
comment on table staging.glossary_names is
  'One row per name of a staged glossary entry: the future public.glossaries row (same controlled values as public.glossaries; authority/name links resolved during validation).';

-- ---------------------------------------------------------------------------
-- 4. Edges between staged entries (→ public.glossary_edges)
-- ---------------------------------------------------------------------------
create table if not exists staging.glossary_edges (
  parent_entry_uuid uuid not null references staging.glossary_entries(uuid) on delete cascade,
  child_entry_uuid  uuid not null references staging.glossary_entries(uuid) on delete cascade,
  reason            text,                      -- e.g. 'Word comment: This could link to the other entry.'
  primary key (parent_entry_uuid, child_entry_uuid),
  check (parent_entry_uuid <> child_entry_uuid)
);

-- ---------------------------------------------------------------------------
-- 5. updated_at maintenance
-- ---------------------------------------------------------------------------
create or replace function staging.glossary_touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := clock_timestamp();
  if tg_table_name = 'glossary_names' and (new.name_status is distinct from old.name_status
     or new.name_uuid is distinct from old.name_uuid) then
    new.name_decided_by := coalesce(auth.uid(), new.name_decided_by);
    new.name_decided_at := clock_timestamp();
  end if;
  return new;
end $$;

-- Record who made a decision and when (auth.uid() of the editor; kept if set explicitly by a script)
create or replace function staging.glossary_entries_audit() returns trigger
language plpgsql as $$
begin
  new.updated_at := clock_timestamp();
  if new.authority_status is distinct from old.authority_status
     or new.authority_uuid is distinct from old.authority_uuid then
    new.authority_decided_by := coalesce(auth.uid(), new.authority_decided_by);
    new.authority_decided_at := clock_timestamp();
  end if;
  if new.definition_rend is distinct from old.definition_rend
     or new.definition_source is distinct from old.definition_source
     or new.definition_final is distinct from old.definition_final then
    new.definition_decided_by := coalesce(auth.uid(), new.definition_decided_by);
    new.definition_decided_at := clock_timestamp();
  end if;
  return new;
end $$;

drop trigger if exists glossary_entries_touch on staging.glossary_entries;
create trigger glossary_entries_touch before update on staging.glossary_entries
  for each row execute function staging.glossary_entries_audit();
drop trigger if exists glossary_names_touch on staging.glossary_names;
create trigger glossary_names_touch before update on staging.glossary_names
  for each row execute function staging.glossary_touch_updated_at();

-- ---------------------------------------------------------------------------
-- 6. Promotion blockers: what must be resolved before rows go to public.glossaries
-- ---------------------------------------------------------------------------
create or replace view staging.glossary_promotion_blockers as
select e.batch_uuid, e.uuid as entry_uuid, e.row_ref, b.rule, b.message
from staging.glossary_entries e
cross join lateral (
  select 'G-AUTHORITY' as rule, 'Authority not resolved (status ' || e.authority_status || ')' as message
   where e.authority_status not in ('matched', 'accepted', 'approved_new')
  union all
  select 'G-AUTHORITY', 'approved_new entry has no authority yet (create it first)'
   where e.authority_status = 'approved_new' and e.authority_uuid is null
  union all
  select 'G-NODEF', 'No definition decision'
   where e.definition_source is null or e.definition_rend is null
  union all
  select 'G-MAIN', 'No translationMain name'
   where not exists (select 1 from staging.glossary_names n where n.entry_uuid = e.uuid and n.term_type = 'translationMain')
  union all
  select 'G-XMLID', 'glossary_xmlId not assigned' where e.glossary_xmlid is null
  union all
  select 'G-NAME', 'Name ' || n.language || ' “' || n.content || '” is ' || n.name_status
    from staging.glossary_names n
   where n.entry_uuid = e.uuid and n.name_status in ('pending', 'conflict', 'near_miss')
  union all
  select i->>'rule', i->>'message'
    from jsonb_array_elements(e.issues) i where i->>'severity' = 'blocking'
) b;
comment on view staging.glossary_promotion_blockers is
  'Every reason a staged entry cannot yet be promoted to public.glossaries. A batch is ready when this view returns no rows for it.';

-- ---------------------------------------------------------------------------
-- 7. Access: editors work in the staging tables directly (same rules as public.glossaries)
--    read  : authorize('editor.read')
--    write : authorize('editor.edit')
--    delete a whole batch (cascades): authorize('editor.admin')
-- ---------------------------------------------------------------------------
alter table staging.glossary_batches enable row level security;
alter table staging.glossary_entries enable row level security;
alter table staging.glossary_names   enable row level security;
alter table staging.glossary_edges   enable row level security;

grant usage on schema staging to authenticated, service_role;
grant select, insert, update, delete on staging.glossary_batches, staging.glossary_entries,
      staging.glossary_names, staging.glossary_edges to authenticated, service_role;
grant select on staging.glossary_promotion_blockers to authenticated, service_role;

do $$
declare t text;
begin
  foreach t in array array['glossary_batches', 'glossary_entries', 'glossary_names', 'glossary_edges'] loop
    execute format('drop policy if exists "Allow authorized read access" on staging.%I', t);
    execute format('create policy "Allow authorized read access" on staging.%I for select to authenticated
                    using ((select public.authorize(''editor.read''::public.app_permission)))', t);
    execute format('drop policy if exists "Allow authorized insert access" on staging.%I', t);
    execute format('create policy "Allow authorized insert access" on staging.%I for insert to authenticated
                    with check ((select public.authorize(''editor.edit''::public.app_permission)))', t);
    execute format('drop policy if exists "Allow authorized update access" on staging.%I', t);
    execute format('create policy "Allow authorized update access" on staging.%I for update to authenticated
                    using ((select public.authorize(''editor.edit''::public.app_permission)))
                    with check ((select public.authorize(''editor.edit''::public.app_permission)))', t);
    execute format('drop policy if exists "Allow authorized delete access" on staging.%I', t);
    execute format('create policy "Allow authorized delete access" on staging.%I for delete to authenticated
                    using ((select public.authorize(%L::public.app_permission)))', t,
                   case when t = 'glossary_batches' then 'editor.admin' else 'editor.edit' end);
  end loop;
end $$;

-- the blocker view runs with the caller's rights, so editors see only what RLS lets them read
alter view staging.glossary_promotion_blockers set (security_invoker = true);

commit;
