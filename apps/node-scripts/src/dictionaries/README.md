# Dictionary import

`import.ts` loads third-party dictionaries into the `lexicon` schema. `manifest.json` lists
every dictionary we know of, whether we may load it, and how to read it. The import reads
nothing that isn't in the manifest, and refuses an entry without a decision to load it.

The dictionary files are other people's work. Keep them outside the repo, and never commit
them or extracts from them.

## Running it

From the repo root, with the dictionaries folder in `LEXICON_FILES_DIR`:

```bash
npx tsx --tsconfig tsconfig.base.json apps/node-scripts/src/dictionaries/import.ts \
  <slug>... | --all [--dry-run] [--manifest <file>] [--files <dir>]
```

It writes through the Supabase API, to the project in `SUPABASE_URL` with the key in
`SUPABASE_SERVICE_ROLE_KEY`. Both come from the environment or from `apps/node-scripts/.env`,
as for [the other scripts](../../README.md#prerequisites). **That file may point at
production**, so check it before you import. The `project:` line names the host.

`--dry-run` reads and checks the files and prints the counts. It needs no key and makes no
request.

The last line for each dictionary says what happened:

| Line             | Meaning                                                                     |
| ---------------- | --------------------------------------------------------------------------- |
| `added`          | First import                                                                |
| `replaced`       | The files, or the rules that read them, changed. All its rows were replaced |
| `source updated` | Only the source's details changed, such as its title or permission          |
| `unchanged`      | The database already holds this                                             |

### How a dictionary is replaced

The new version loads beside the old one, as `<slug>--loading`, which only `editor.admin` can
read. Once all its rows are stored, one request gives it the dictionary's slug and renames the
old version to `<slug>--old`. The old version is then deleted. So:

- Readers find the old version or the new one, never part of one.
- A run that fails while loading leaves the previous version in place. One that fails while
  deleting the old version leaves the new one in place. Either way, run the same command again:
  it clears what the failed run left behind, then finishes.
- Replacing a dictionary makes the database grow by about that dictionary's size. Postgres reuses
  the space for later imports, but the database doesn't shrink back.
- **Don't run two imports at once.** Each deletes what the other is loading, and a dictionary can
  end up empty. If that happens, run one import again on its own.

### What is checked

Reading fails if a count or offset disagrees with the bundle's own header. Before a new version
goes live, its stored row counts must match what was read.

A hash of the rows is kept with the source, as `rows` in `file_checksums`. When the hash and the
row counts still match, a run says `unchanged` and writes nothing. It doesn't read the rows
back, so it won't notice a row that someone edited by hand.

## Adding a dictionary

1. **License decision.** Record what we know about the terms, and get a decision from Grant:
   `load`, `load-restricted` or `exclude`. Without one, leave the entry `exclude`.
2. **Manifest entry.** Add it to `manifest.json`, using the fields below. Put the files in
   their own folder under the dictionaries folder.
3. **Dry run.** Run the slug with `--dry-run`. Compare the entry count with the `.ifo`, and
   look at how many entries have no equivalent.
4. **Local import.** Export the local stack's `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`,
   which `supabase status` prints. Exported values win over the `.env` file. Import the
   dictionary, check that the `project:` line names your machine, look up a few entries, and run
   it again: the second run should say `unchanged`.
5. **Production.** After the manifest change is merged, follow the steps below.

A StarDict bundle in a spelling listed here needs no code. Another format, spelling or way of
marking equivalents needs code in `libs/lib-lexicon`.

### Manifest fields

| Field                   | Value                                                                                                                       |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `slug`                  | Stable id, lower case with hyphens                                                                                          |
| `title`, `citation`     | What readers see. `citation` may be `null`                                                                                  |
| `license`               | What we know about the terms of use, and where that comes from                                                              |
| `decision`              | `load`, `load-restricted` or `exclude`                                                                                      |
| `permission`            | The least permission needed to read it: `editor.read`, `editor.edit` or `editor.admin`                                      |
| `languages`             | `headword` (`bo` or `sa`), `definition` (a list of `bo`, `sa`, `en`), and the spellings below                               |
| `equivalents`           | How definitions mark equivalents: `pattern`, `language` and `spelling` (`iast` or `harvard-kyoto`). `null` when they don't  |
| `external_processing`   | Whether the text may be sent to an outside service, and why                                                                 |
| `recover_cut_headwords` | Optional. `true` when the file cuts some headwords short. See below                                                         |
| `machine_generated`     | `true` when no editor compiled or checked the entries                                                                       |
| `format`                | `stardict`                                                                                                                  |
| `files`                 | The bundle's `.ifo`, relative to the dictionaries folder. The `.idx`, `.dict` or `.dict.dz`, and `.syn` files sit beside it |

`headword_spelling` is `wylie` (which also reads Tibetan script), `iast`, `devanagari`, `apte`
or `harvard-kyoto`. `key_spelling` is for the lookup keys of a `.syn` file: one of the same, or
`monier-williams-keys`. It is `null` when there is no `.syn`.

| `equivalents.pattern` | Reads                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------- |
| `pipes`               | Text between pipes                                                                    |
| `whole-definition`    | The definition, and each variant in parentheses                                       |
| `term-list`           | The definition, split by `.`, `,` or `;`, with `^` vowel joins and `/root:form` verbs |
| `before-citation`     | The term before the dash or citation of each sense                                    |
| `after-skt`           | The words after `Skt.`                                                                |

These rules miss some equivalents. They are written to skip a doubtful one rather than store
a wrong one.

### Headwords the file cut short

Our file of the Tshig mdzod chen mo ends some headwords early, and the missing syllables open
the definition: `thugs mug pa` is stored as `thugs mug`, defined `pa/ …`. With
`recover_cut_headwords`, the import adds the full word as a lookup key. The headword and
definition stay as they are.

A definition's opening syllables are rejoined when a shad follows them directly:

- a lone `pa`, `po`, `ma` or `mo`, always;
- otherwise one to three syllables, only when the result is a headword in another Tibetan
  dictionary that the manifest loads. This leaves synonyms alone.

So importing such a dictionary reads the other Tibetan dictionaries' files too, whether or not
you name them, and fails if a manifest entry that isn't excluded has a fault. A change to their
headwords can change its keys, so then import it again, or use `--all`. A few keys are wrong,
where a synonym happens to make a word with the headword.

The import prints `lookup keys from cut headwords`, which `lookup keys` includes.

## Production

Grant runs this, with production's `SUPABASE_URL` and service role key. It doesn't need the
database password.

1. On an up-to-date `main`, run `npm ci`.

2. In the SQL editor, check that the `lexicon` schema is there and note the database size:

   ```sql
   select slug, imported_at from lexicon.sources order by slug;
   select pg_size_pretty(pg_database_size(current_database()));
   ```

3. Dry run, and compare the counts with the pull request's:

   ```bash
   export LEXICON_FILES_DIR=<the dictionaries folder>
   npx tsx --tsconfig tsconfig.base.json \
     apps/node-scripts/src/dictionaries/import.ts --all --dry-run
   ```

4. Give this shell production's URL and key. The second command waits for you to paste the key,
   which keeps it out of the shell's history:

   ```bash
   export SUPABASE_URL=<production's URL>
   read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY
   ```

   Then import the smallest dictionary:

   ```bash
   npx tsx --tsconfig tsconfig.base.json \
     apps/node-scripts/src/dictionaries/import.ts verbinator
   ```

   Check that the `project:` line names production. If it doesn't, undo the import there as
   below.

5. Import the rest:

   ```bash
   npx tsx --tsconfig tsconfig.base.json \
     apps/node-scripts/src/dictionaries/import.ts --all
   ```

   `verbinator` should end with `unchanged` and the others with `added`. If the run stops, fix
   the cause and run the import again: finished dictionaries say `unchanged`.

6. Compare the row counts with the printed ones. The list should hold only the dictionaries,
   and no slug ending in `--loading` or `--old`:

   ```sql
   select s.slug,
     (select count(*) from lexicon.entries e where e.source_uuid = s.uuid) as entries,
     (select count(*) from lexicon.lookup_keys k where k.source_uuid = s.uuid) as keys,
     (select count(*) from lexicon.equivalents q where q.source_uuid = s.uuid) as equivalents
   from lexicon.sources s order by s.slug;
   ```

7. Run `unset SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY`, or close the shell.

To undo one dictionary, delete its source in the SQL editor, along with anything a failed run
left. The entries, keys and equivalents go with it:

```sql
delete from lexicon.sources where slug in ('<slug>', '<slug>--loading', '<slug>--old');
```
