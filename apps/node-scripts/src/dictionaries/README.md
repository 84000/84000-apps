# Dictionary import

`import.ts` loads third-party dictionaries into the `lexicon` schema. `manifest.json` lists
every dictionary we know of, whether we may load it, and how to read it. The import reads
nothing that isn't in the manifest, and refuses an entry without a decision to load it.

The dictionary files are other people's work. Keep them outside the repo, and never commit
them or extracts from them.

## Running it

From the repo root, with the dictionaries folder in `LEXICON_FILES_DIR` and the database in
`LEXICON_DATABASE_URL` (a `postgres://` URL):

```bash
npx tsx --tsconfig tsconfig.base.json apps/node-scripts/src/dictionaries/import.ts \
  <slug>... | --all [--dry-run] [--manifest <file>] [--files <dir>]
```

`--dry-run` reads and checks the files and prints the counts. It opens no connection.

Each dictionary is one transaction, so a run that fails leaves the previous rows in place.
The last line for each says what happened:

| Line             | Meaning                                                                     |
| ---------------- | --------------------------------------------------------------------------- |
| `added`          | First import                                                                |
| `replaced`       | The files, or the rules that read them, changed. All its rows were replaced |
| `source updated` | Only the source's details changed, such as its title or permission          |
| `unchanged`      | The database already holds exactly this                                     |

Every import is checked twice. Reading fails if a count or offset disagrees with the bundle's
own header. After writing, the stored rows are hashed in the database and compared with what
was read, and a difference rolls the import back.

## Adding a dictionary

1. **License decision.** Record what we know about the terms, and get a decision from Grant:
   `load`, `load-restricted` or `exclude`. Without one, leave the entry `exclude`.
2. **Manifest entry.** Add it to `manifest.json`, using the fields below. Put the files in
   their own folder under the dictionaries folder.
3. **Dry run.** Run the slug with `--dry-run`. Compare the entry count with the `.ifo`, and
   look at how many entries have no equivalent.
4. **Local import.** Import it into your local database, look up a few entries, and run it
   again: the second run should say `unchanged`.
5. **Production.** After the manifest change is merged, follow the steps below.

A StarDict bundle in a spelling listed here needs no code. Another format, spelling or way of
marking equivalents needs code in `libs/lib-lexicon`.

### Manifest fields

| Field                 | Value                                                                                                                       |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `slug`                | Stable id, lower case with hyphens                                                                                          |
| `title`, `citation`   | What readers see. `citation` may be `null`                                                                                  |
| `license`             | What we know about the terms of use, and where that comes from                                                              |
| `decision`            | `load`, `load-restricted` or `exclude`                                                                                      |
| `permission`          | The least permission needed to read it: `editor.read`, `editor.edit` or `editor.admin`                                      |
| `languages`           | `headword` (`bo` or `sa`), `definition` (a list of `bo`, `sa`, `en`), and the spellings below                               |
| `equivalents`         | How definitions mark equivalents: `pattern`, `language` and `spelling` (`iast` or `harvard-kyoto`). `null` when they don't  |
| `external_processing` | Whether the text may be sent to an outside service, and why                                                                 |
| `machine_generated`   | `true` when no editor compiled or checked the entries                                                                       |
| `format`              | `stardict`                                                                                                                  |
| `files`               | The bundle's `.ifo`, relative to the dictionaries folder. The `.idx`, `.dict` or `.dict.dz`, and `.syn` files sit beside it |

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

## Production

Grant runs this. It needs the database password, from the Supabase dashboard under
**Connect**. Use the **session pooler** or direct connection string, and percent-encode any
special characters in the password. The connection is encrypted, without checking the server's
certificate, unless the URL sets its own `sslmode`.

1. On an up-to-date `main`, run `npm ci`.

2. Check that the `lexicon` schema is there and note the database size:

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

4. Import the smallest dictionary first. Reading the URL this way keeps the password out of the
   shell's history:

   ```bash
   read -rs LEXICON_DATABASE_URL && export LEXICON_DATABASE_URL
   npx tsx --tsconfig tsconfig.base.json \
     apps/node-scripts/src/dictionaries/import.ts verbinator
   ```

   The `database:` line names the host it wrote to. If it's the wrong one, undo it as below.

5. Import the rest:

   ```bash
   npx tsx --tsconfig tsconfig.base.json \
     apps/node-scripts/src/dictionaries/import.ts --all
   unset LEXICON_DATABASE_URL
   ```

   `verbinator` should end with `unchanged` and the others with `added`. If the run stops, fix
   the cause and run the same command again: finished dictionaries say `unchanged`.

6. Compare the row counts with the printed ones:

   ```sql
   select s.slug,
     (select count(*) from lexicon.entries e where e.source_uuid = s.uuid) as entries,
     (select count(*) from lexicon.lookup_keys k where k.source_uuid = s.uuid) as keys,
     (select count(*) from lexicon.equivalents q where q.source_uuid = s.uuid) as equivalents
   from lexicon.sources s order by s.slug;
   ```

To undo one dictionary, delete its source. Its entries, keys and equivalents go with it:

```sql
delete from lexicon.sources where slug = '<slug>';
```
