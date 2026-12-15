-- staging.glossary_promotion_blockers · v1.2 (2026-12-10)
-- Project: Stage 4 skill development · findings/glossary-editor-feedback-2026-12-10.md (items 4, 13, G-NEWAUTH)
--
-- Changes from v1.1:
--   1. Rejected entries are excluded (they are not promoted, so they have no blockers).       [item 13]
--   2. "approved_new entry has no authority yet" is no longer a blocker: promotion creates the
--      authority. It moves to a new info view, staging.glossary_promotion_info (rule G-NEWAUTH),
--      so the blocker view keeps its contract: a batch is ready when it returns 0 rows.
--      The app's "Mark ready" check therefore works without an app change.                    [G-NEWAUTH]
--   3. New G-NODEF branch: a person or place entry needs a definition (own, copied or standard).
--      A term or text may have none.                                                          [item 4]
-- Column list unchanged (batch_uuid, entry_uuid, row_ref, rule, message), so create or replace works
-- and existing grants are kept. Idempotent.

begin;

create or replace view staging.glossary_promotion_blockers
with (security_invoker = true) as
select e.batch_uuid, e.uuid as entry_uuid, e.row_ref, b.rule, b.message
from staging.glossary_entries e
cross join lateral (
  select 'G-AUTHORITY' as rule, 'Authority not resolved (status ' || e.authority_status || ')' as message
   where e.authority_status not in ('matched', 'accepted', 'approved_new')
  union all
  select 'G-NODEF', 'No definition decision'
   where e.definition_source is null or e.definition_rend is null
  union all
  select 'G-NODEF', 'Person/place needs a short disambiguating definition (e.g. “Name of a city.”)'
   where e.table_type in ('person', 'place')
     and e.definition_source is not null
     and coalesce(e.definition_rend, '') not in ('overrideWithStandard', 'prependWithStandard', 'appendWithStandard')
     and nullif(btrim(regexp_replace(coalesce(e.definition_final, ''), '<[^>]+>', '', 'g')), '') is null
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
) b
where e.authority_status <> 'rejected';

comment on view staging.glossary_promotion_blockers is
  'v1.2. Every reason a staged entry cannot yet be promoted to public.glossaries. Rejected entries excluded. A batch is ready when this view returns no rows for it. New authorities are listed in staging.glossary_promotion_info, not here.';

-- Info only: what promotion will do that is not a blocker
create or replace view staging.glossary_promotion_info
with (security_invoker = true) as
select e.batch_uuid, e.uuid as entry_uuid, e.row_ref,
       'G-NEWAUTH'::text as rule,
       'New authority: created at promotion'::text as message
from staging.glossary_entries e
where e.authority_status = 'approved_new' and e.authority_uuid is null;

comment on view staging.glossary_promotion_info is
  'Informational, non-blocking: entries whose new authority will be created at promotion (G-NEWAUTH).';

grant select on staging.glossary_promotion_info to authenticated, service_role;

commit;
