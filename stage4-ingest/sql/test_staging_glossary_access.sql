-- Access (RLS) and decision-audit tests for the staging glossary tables.
-- Scratch / local DB only. Expects stubs: auth.uid() from setting test.uid, public.authorize() from test.perms.
\set ON_ERROR_STOP 1
-- fixture (as postgres)
insert into public.works values ('61a1fa1f-a426-4fca-82e8-4cb061e07e29') on conflict do nothing;
insert into public.authorities values ('00000000-0000-0000-0000-0000000000a1') on conflict do nothing;
insert into staging.glossary_batches (uuid, work_uuid, work_xmlid, source_file, source_sha256, parser_version)
values ('00000000-0000-0000-0000-00000000ba02', '61a1fa1f-a426-4fca-82e8-4cb061e07e29', 'UT22084-042-001', 'toh60.docx', 'x', 'v3');
insert into staging.glossary_entries (uuid, batch_uuid, work_uuid, row_ref, table_type, classification_xmlid, raw_cells)
values ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-00000000ba02', '61a1fa1f-a426-4fca-82e8-4cb061e07e29',
        'term-1', 'term', 'eft-term', '{}');

\echo '--- 1. editor (editor.read, editor.edit): can read and decide; decision is attributed to the editor'
set role authenticated;
set test.uid = '11111111-1111-1111-1111-111111111111';
set test.perms = 'editor.read,editor.edit';
select count(*) as editor_sees_entries from staging.glossary_entries;
update staging.glossary_entries set authority_status = 'matched', authority_uuid = '00000000-0000-0000-0000-0000000000a1'
 where row_ref = 'term-1';
select authority_decided_by, authority_decided_at is not null as has_time, definition_decided_by from staging.glossary_entries;
select count(*) as editor_sees_blockers from staging.glossary_promotion_blockers;

\echo '--- 2. editor without editor.admin cannot delete a batch (0 rows deleted)'
delete from staging.glossary_batches;
select count(*) as batches_still_there from staging.glossary_batches;

\echo '--- 3. reader-only user (editor.read): sees rows, cannot update (0 rows) or insert (error)'
set test.perms = 'editor.read';
update staging.glossary_entries set editor_note = 'x';
select editor_note is null as note_unchanged from staging.glossary_entries;
\set ON_ERROR_STOP 0
insert into staging.glossary_edges values ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e2', 'x');
\set ON_ERROR_STOP 1

\echo '--- 4. no permission (e.g. Claude account, role reader in the app): sees nothing'
set test.perms = '';
select count(*) as no_perm_sees_entries from staging.glossary_entries;
select count(*) as no_perm_sees_blockers from staging.glossary_promotion_blockers;

\echo '--- 5. anon role: no grant at all'
reset role; set role anon;
\set ON_ERROR_STOP 0
select count(*) from staging.glossary_entries;
\set ON_ERROR_STOP 1

\echo '--- 6. admin (editor.admin) can delete the batch; rows cascade'
reset role; set role authenticated; set test.perms = 'editor.read,editor.edit,editor.admin';
delete from staging.glossary_batches where uuid = '00000000-0000-0000-0000-00000000ba02';
select count(*) as entries_left from staging.glossary_entries;
reset role;
