-- Behaviour tests for staging glossary tables (run on a scratch / local DB only).
\set ON_ERROR_STOP 1
begin;
insert into public.works values ('61a1fa1f-a426-4fca-82e8-4cb061e07e29');
insert into public.authorities values ('00000000-0000-0000-0000-0000000000a1');
insert into public.names values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1');

insert into staging.glossary_batches (uuid, work_uuid, work_xmlid, toh, source_file, source_sha256, parser_version)
values ('00000000-0000-0000-0000-00000000ba01', '61a1fa1f-a426-4fca-82e8-4cb061e07e29', 'UT22084-042-001', 'toh60',
        'toh60_preingest_v2.docx', '2505d23a9c96448b', 'glossary_parse v3');

-- term-41 as in Toh 60: bsam gtan / dhāyana (near miss) / concentration
insert into staging.glossary_entries (uuid, batch_uuid, work_uuid, row_ref, table_type, classification_xmlid, raw_cells,
  wylie, sanskrit, translation, definition_raw, standard_marker)
values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000ba01', '61a1fa1f-a426-4fca-82e8-4cb061e07e29',
  'term-41', 'term', 'eft-term',
  '{"wylie":"bsam gtan","sanskrit":"dhāyana","skt_source":"","chinese":"","translation":"concentration","definition":"Standard definition.","alternatives":""}',
  'bsam gtan', 'dhāyana', 'concentration', 'Standard definition.', 'only');
insert into staging.glossary_names (entry_uuid, batch_uuid, source_column, language, content, attestation)
values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000ba01', 'wylie', 'Bo-Ltn', 'bsam gtan', 'attestedSource'),
       ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000ba01', 'sanskrit', 'Sa-Ltn', 'dhāyana', 'sourceUnspecified');
insert into staging.glossary_names (entry_uuid, batch_uuid, source_column, language, content, term_type)
values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000ba01', 'translation', 'en', 'concentration', 'translationMain');

\echo '--- blockers before decisions (expect G-AUTHORITY, G-NODEF, G-XMLID, 3x G-NAME pending)'
select row_ref, rule, message from staging.glossary_promotion_blockers order by rule;

-- decisions
update staging.glossary_entries set authority_status='matched', authority_uuid='00000000-0000-0000-0000-0000000000a1',
  definition_source='standard', definition_rend='overrideWithStandard', glossary_xmlid='UT22084-042-001-1'
  where uuid='00000000-0000-0000-0000-0000000000e1';
update staging.glossary_names set name_status='existing', name_uuid='00000000-0000-0000-0000-0000000000b1' where language in ('Bo-Ltn','en');
update staging.glossary_names set name_status='near_miss', near_miss_of='dhyāna' where language='Sa-Ltn';
\echo '--- blockers after decisions (expect only the Sanskrit near_miss)'
select row_ref, rule, message from staging.glossary_promotion_blockers;
select updated_at > created_at as updated_at_touched from staging.glossary_entries;
commit;

-- constraint tests: each must FAIL
\set ON_ERROR_STOP 0
\echo '--- expected failures follow'
insert into staging.glossary_names (entry_uuid, batch_uuid, source_column, language, content, term_type)
values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000ba01', 'alternatives', 'en', 'meditative concentration', 'translationMain');
insert into staging.glossary_names (entry_uuid, batch_uuid, source_column, language, content)
values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000ba01', 'alternatives', 'en', 'absorption');
insert into staging.glossary_names (entry_uuid, batch_uuid, source_column, language, content, attestation)
values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000ba01', 'sanskrit', 'Sa-Ltn', 'dhyāna', 'attestedSomewhere');
update staging.glossary_entries set definition_source='copied' where row_ref='term-41';
update staging.glossary_entries set authority_status='matched', authority_uuid=null where row_ref='term-41';
insert into staging.glossary_entries (batch_uuid, work_uuid, row_ref, table_type, classification_xmlid, raw_cells)
values ('00000000-0000-0000-0000-00000000ba01', '61a1fa1f-a426-4fca-82e8-4cb061e07e29', 'term-41', 'term', 'eft-term', '{}');
insert into staging.glossary_entries (batch_uuid, work_uuid, row_ref, table_type, classification_xmlid, raw_cells)
values ('00000000-0000-0000-0000-00000000ba01', '61a1fa1f-a426-4fca-82e8-4cb061e07e29', 'deity-1', 'deity', 'eft-term', '{}');
update staging.glossary_names set name_uuid='00000000-0000-0000-0000-0000000000ff' where language='Bo-Ltn';
\set ON_ERROR_STOP 1

\echo '--- cascade: deleting the batch removes its staged rows'
delete from staging.glossary_batches;
select (select count(*) from staging.glossary_entries) entries, (select count(*) from staging.glossary_names) names;
