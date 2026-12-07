# NS Entry Dialog

A standalone **entry-dialog** for NetSuite client scripts. Renders a
consumer-declared `formLayout` over a plain `data` object and returns the
**full merged data object** from the `success` callback — unlike `ns_inputdialog`,
which returns raw string values. No scheduling/calendar logic; fields read/write
`data[name]`, tables `data[<tableName>]` = row arrays.

It is a **SuiteScript module** (`define([], factory)`, headers
`@NApiVersion 2.0` / `@NModuleScope SameAccount`) loaded via
`require(['nsentrydialog'], function (nsd) { ... })` on a NetSuite client
page. The standalone test page (`nsentrydialog_test.html`) injects a tiny
synchronous AMD shim (`window.define`/`window.require`) so the same `define`
module can be exercised in a plain browser without NetSuite.

---

## Usage

```js
const formLayout = {
  title: 'Edit Task', // optional; editor title bar text (omitted = blank)
  buttons: [          // optional; the ONLY action buttons (none are built in)
    { label: 'Save', result: 1, primary: true },   // result -> commits
    { label: 'Save Draft', result: 3 },
    { label: 'Cancel' },                            // no result -> close only
  ],
  columns: 3,        // grid columns
  view: false,       // true = read-only fields (buttons still caller-declared)
  fields: [ /* Field[] */ ],
};

nsentrydialog.create(formLayout, data, {
  success: function (result, valueObj) {
    // result = a button's `result` when its click commits (defined result);
    //          null on every non-commit close - no-result button / X / backdrop / ESC
    // valueObj = the FULL merged data object on a commit;
    //            a literal empty object {} on every non-commit close
    console.log('Result:', result, valueObj);
  },
  failure: function (reason) { console.error(reason); },
});
```

A test page is provided at `nsentrydialog_test.html` (loads jQuery + the module,
opens the dialog, and logs the returned object on commit).

---

## `formLayout`

Top-level layout properties: `title` (editor title bar text, omitted = blank),
`buttons` (the dialog's action buttons - none are built in; see `### buttons`),
plus the `columns` grid (defaults to `1` when omitted), the `view` read-only flag,
and the `fields` array.

```js
const formLayout = {
  title: 'Edit Task',   // optional; editor title bar text (omitted = blank)
  buttons: [ ... ],     // optional; the only action buttons (see `### buttons`)
  columns: 3,           // grid columns
  view: false,          // true = read-only fields (buttons still caller-declared)
  fields: [ /* Field[] */ ],
};
```

### Field / column descriptor

`name`, `label`, `type` required. Unless noted, each prop is a **static value**
or a **`(ctx) => value`** resolver.

| Prop | Signature | Notes |
| --- | --- | --- |
| `name` | `string` | Field id / data key. |
| `label` | `string` | Display label. |
| `type` | `string` | `text`, `textarea`, `decimal`, `integer`, `currency`, `time`, `date`, `datetime`, `checkbox`, `checkbox-group`, `select`, `multi-select`, `table`. |
| `colspan` | `number \| (ctx) => number` | Top-level fields only. |
| `break` | `boolean` | Top-level only: force a new row. |
| `width` | `number \| (ctx) => number` | Table columns only; flex-fill min-120 if absent. |
| `key` | `string` | Table column data key (defaults to `name`). |
| `defaultValue` | `value \| (ctx) => value` | Seed when no value. |
| `options` | `array \| (ctx) => array` | `select` / `multi-select` / `checkbox-group`; also powers single-select **table columns** (`type: 'select'`). |
| `visible` | `boolean \| (ctx) => boolean` | `false` => rendered **hidden**; the field is revealed when `visible` turns true. A hidden **non-table field** never gates save. A hidden top-level **table** is not exempt - it renders inside a hidden wrapper, but the table gate never consults the table's own `visible`, so its columns are still checked. A hidden **table column** is checked too: a legacy table checks its literal `required: true`, and a table in an effective mode also honours a resolver-valued `required` - see `### Table options`. |
| `readonly` | `boolean \| (ctx) => boolean` | static `true` => static text; ctx `true` => dimmed. On a table, a **literal** `true` makes the table read-only, and any column declaring the **literal** `readonly: false` renders its cells as live controls that auto-commit (see `### Table options`); a resolver `readonly` and a `view` layout are unchanged. |
| `required` | `boolean \| (ctx) => boolean` | resolved at runtime (for a non-table field it respects `visible` / `readonly`); static `true` => label `*`; gates save. A hidden non-table field never gates save, while a top-level table and its **columns** are still gated - a column's `required` applies whether or not the column is visible, see `### Table options`. |
| `validate` | `(value, ctx) => boolean` | Acceptance gate; `false` => revert, no `onChange`. |
| `onChange` | `(ctx) => void` | Effect after accepted change; can call `setValue` / `reloadOptions`. A **table column**'s `onChange` also runs **live** in the active click-to-edit row, before OK, and is not run again for that value at OK - always on, no prop (see **Live column `onChange`**). |
| `checkboxLabel` | `string` | `checkbox` display text beside the box. |
| `max` | `number` | `checkbox-group` max selectable boxes (over-selection snaps back). |
| `summary` | `string \| (ctx) => string \| [{text, textcolor?, hint?:{color?,textcolor?}}]` | Warning lines (`⚠` first line, all lines in a styled hover tooltip). |
| `format` | `string` | `date`/`datetime`/`time` **read-only display** (and the editable `time` input). Case-sensitive tokens: date `YYYY`, `YY`, `MM`, `DD`, `MMM`; time `hh`, `mm`, `a`. A standalone `a` switches the hour to a 12-hour clock with a lowercase `am`/`pm` marker; without it the hour renders 24-hour. Omitted => `MM/DD/YYYY` (date), `MM/DD/YYYY hh:mm a` (datetime), `hh:mm a` (time). |
| `decimalPlaces` | `number` | Currency rounding (default 2, clamp [2,10]). |
| `rowInit` | `(ctx) => object` | Table: seed a newly added row. |
| `validateRow` | `(value, ctx) => boolean` | Table: whole live row; `false` => silent block. |
| `columns` | `Field[]` | Table: nested column descriptors. |
| `maxHeight` | `number` | Table only, px: caps the table body height; extra rows scroll inside. |
| `minHeight` | `number` | Table only, px: reserves a minimum table body height. |
| `selectable` | `boolean` | Table only, default `false`. Literal `true` on a table with literal `readonly: true` (and not a `view` layout) adds a leading checkbox column with a **select-all** header box; the table then returns only its checked rows. Non-literal (resolver) values are ignored. |
| `search` | `boolean` | Table only, default `false`. Literal `true` shows a search box above the table that filters the rows by their displayed text - on **any** table, including a read-only one and one in a `view: true` layout. Non-literal (resolver) values are ignored. |

> Table option dropdowns use `type: 'select'` with `options`; there is no
> separate `task` column type.

> `format` tokens are case-sensitive (dates uppercase `YYYY`/`YY`/`MM`/`DD`/`MMM`;
> time lowercase `hh`/`mm`/`a`) and matched as whole words. The `a` token must be
> standalone - any bare lowercase `a` in the format is treated as the AM/PM marker
> and switches the hour to a 12-hour clock; avoid literal lowercase `a` characters
> unless that is intended. `ctx.values` is a read-only snapshot - use `getValue` /
> `setValue` to read and write.
>
> `MM`, `DD`, and the 12-hour `hh` are **not** zero-padded (e.g. `8/10/2026`,
> `4:30 pm`); `YY` and `mm` are zero-padded; `MMM` is the localized short month.

### Table options (`selectable`, inline columns, `search`)

> **Behavior change - a click-to-edit table's column `onChange` now runs live.**
> On every table that renders click-to-edit rows, a column `onChange` runs the
> moment a cell of the **active** row is edited (the cell's `change`, or Enter in
> a text / number / date cell) instead of waiting for OK, and it is **not** run
> again at OK for the same value. This is always on: there is **no prop** to
> enable or disable it, so a table that already declares a column `onChange`
> written for OK-time use now runs it before OK. The row stays uncommitted - OK
> commits it, Cancel discards it - so a callback with side effects on **other**
> fields runs earlier than it used to and Cancel does not undo those. Read
> **Live column `onChange`** below before relying on it. Nothing else changes:
> read-only tables and inline-column tables keep their per-cell commit, the
> `selectable` and `search` **features** behave exactly as before, and a
> `view: true` dialog stays static. An editable table that also declares
> `search: true` is not exempt - it gets the live callback like any other; only
> its search box keeps filtering exactly as described under **Search** below.

Three opt-in capabilities for `type: 'table'` fields. Every rule reads **literal
descriptor values only** - a resolver (`selectable: (ctx) => true`,
`readonly: () => true`, ...) never opts a table in. Selection and inline cells
need a literal table `readonly: true` and are also off in a `view: true` layout;
`search` needs only a literal `search: true`. The mode is therefore fixed for the
dialog's lifetime, so the rendered controls, the handlers and Save always agree.

| Opt-in | Effect |
| --- | --- |
| `selectable: true` + literal table `readonly: true` (no `view` layout) | Leading checkbox column with a **select-all** header box; the field returns only its checked rows. |
| literal table `readonly: true` (no `view` layout) + a column with literal `readonly: false` | That column's cells are live controls that auto-commit on change; every other column stays static. |
| `search: true` on any table | A search box above the table body filters the rows by their displayed text. |

A table that is **not** literally `readonly: true` opts into neither selection
nor inline cells, and keeps the ordinary active-row interaction: click a row to
activate it, OK / Cancel / Remove, `+ Add row` per `allowAdd`. That includes a
table whose `readonly` is a **resolver**: whatever it returns, it gets no
checkbox column and no always-live inline cells - a resolver returning `false`
still gives the normal click-to-edit controls, and a resolver returning `true`
dims the fields, as before. A `view: true` layout is the same for selection and
inline cells: static cells, no checkbox column, no always-live cells.

`search` is **independent of all of that**: any table declaring literal
`search: true` gets the box - an interactive table, a resolver-readonly one, a
table in a `view: true` layout. It is opted out by omitting the prop (`search`
absent) or by any value other than literal `true` (`search: false`, a resolver,
...), and the same holds for `selectable`: these props are read as literals only,
so resolver-valued `selectable` / `search` and a resolver-valued `readonly` change
nothing about the render or the interaction.

**Selection (`selectable`).** A selectable table is add-free and its rows never
activate. Each row's `selected` flag lives only in that row's committed value, so
a seeded row is `{ ..., selected: true }` in `data[<tableName>]` and opens
checked. On commit `valueObj[<tableName>]` holds **only the checked rows**, each
carrying `selected: true`; unchecked rows are dropped from the returned array
(they stay in the dialog, and the caller's own `data` object keeps its rows), and
a checked row hidden by the search box is still returned. With nothing checked
the value is `[]`, unless the table field itself is `required`, which alerts
`"<label> is required"` and saves nothing. A column named `selected` is **not
supported** on such a table - the module's flag wins; on any other table a
`selected` column is an ordinary column whose values are returned untouched.
Selection never reaches the table's `onChange`: the dispatched value has the
flags stripped and blank rows dropped, so a toggle changes no field value and
fires no `onChange`.

The header cell carries the **select-all** box, and it works on the rows the
search box leaves **visible** only: it is checked when every visible row is
checked, indeterminate when only some are, and a click checks every visible row
(or clears them all when they are all already checked). A row hidden by a query
keeps its own flag, comes back with it when the query is cleared, and is still
returned on Save.

`ctx.getTableValue` / `ctx.setTableValue` on such a table read and write the
committed rows, so a cell-level write keeps every flag and its true row index. An
explicit `setValue('<table>', rows)` replacement is the **truth for values and
flags**: the supplied rows' `selected` keys win (a supplied row without one is
unchecked), and identical values with different flags still repaint the checks
without firing `onChange`. While the table's markup is not mounted yet, a column
resolver that reads the table through `ctx.getTableValue` sees the **raw seeded
rows** - blank rows and flags intact, in their original order - exactly what it
saw before selection existed.

A caller's column `onChange` can select or clear **its own row** with
`ctx.setRowSelected(ctx.table, ctx.rowIndex, flag)`, so a value that just
qualified can tick its row without a second click. It writes the same `selected`
flag a checkbox click writes, so that row's box and the select-all header follow
immediately (the header keeps its filtered-row rule) and Save returns the same
rows; a field-level `onChange` can call it too. A selection it makes during an
inline commit is still a change: an accepted edit marks the dialog dirty even
when the only change was that selection (such a commit publishes nothing - no
field `validate` and no table `onChange`, see the order list below), so closing
prompts to discard. A rejected edit - the column `validate`, the `validateRow` or
the table-field `validate` - reverts the flag together with the cell; it does not
mark the dialog dirty, but a dialog that was already dirty stays dirty, and
writes the callback made to other fields are already committed and stay. That
rollback covers the edited table only: a row selected on a **different** table
is not reverted with it - the selection takes effect immediately and stays
ticked. It never dispatches the table's `onChange`, never re-renders a row and
never writes a table value.

`ctx.setRowSelected` is a **no-op** for a table that is not `selectable`, an
unknown or not-yet-mounted table, an index that is not a row of that table, and
any `table` argument that is not a string or a number; it returns the dialog
either way, so it chains (`ctx.setRowSelected(table, i, true).setValue(...)`).
`index` is the 0-based row position, the same index as `ctx.rowIndex` and
`ctx.getTableValue`, and it must be a non-negative integer **number**: the
argument is never coerced, so a numeric string such as `'0'` is a no-op. It is
**not supported** from `validate`, `validateRow` or a resolver (`visible`,
`defaultValue`, `options`, `table.rowInit`): those run at other points of a
render and a commit and what the call does there is **unspecified** - validation
stays a pure accept/reject gate either way. An explicit
`setValue('<table>', rows)` replacement takes the supplied rows' `selected`
flags and therefore **overrides** an earlier `setRowSelected` (see
above). Order-independence is claimed for one pair only: a `ctx.setTableValue`
cell write and a `ctx.setRowSelected` selection write on the **same** table,
while that table's inline commit holds its guard - whichever runs first, both the
cell value and the flag survive. The supported pairing names the table in both
calls as the field name string; `ctx.table` is exactly that string. A numeric
table name is accepted by `ctx.setRowSelected` (it compares names as strings),
but `ctx.setTableValue` hands its argument to `setValue`, whose DOM lookup
compares the field name strictly, so a numeric name there writes no cell while
the selection write still lands.

**Inline columns.** On a table with literal `readonly: true` (and not
`view: true`), a column declaring literal `readonly: false` renders its cells as
the normal live controls; every other column stays static. Such a table shows no
`+ Add row`, no row activation and no row OK / Cancel / Remove buttons - it is
edited cell by cell. A cell commits on its `change` (blur, Enter, select pick,
checkbox click), merged over that row's committed value, so static, hidden
(`visible: false`) and unrendered columns keep their values. Enter commits a live
text / number / date cell and leaves focus in that cell - a native `change` and
the Enter fallback are idempotent, so the edit gets one publication attempt, and
the table's `onChange` fires only when that commit changes the table's published
value (see the order list below; zero times otherwise). Enter only commits a
control whose **displayed** value differs from its last accepted value - the
value it was rendered with, or what the last commit or revert on that cell left
it showing - never a re-reading of the stored data.
A cell still showing its column `defaultValue`, a `datetime` rendered as `hh:mm`
(seconds dropped), a grouped number whose commas focus stripped, a value an
earlier Enter already committed, and a value a rejected edit silently restored
all count as unedited: nothing publishes and nothing is marked dirty. An Enter
that confirms an IME composition is ignored. A live `date` / `datetime` column
commits **once per instant**: its committed value is a serialized instant while
the control reads back a `Date`, so both events for the same moment are compared
as that instant and the second one is a no-op - neither that column's `validate`
nor its `onChange` runs twice. A live `datetime` cell also renders a stored
instant in local time, so a rebuild shows the same moment it showed before. A live
`textarea` keeps its normal Enter (newline) and commits on its `change`, i.e. on
blur. Cells of a default interactive table do not auto-commit: they run that
column's `onChange` live and commit on OK (see **Live column `onChange`**). The
row is not re-rendered by the commit, so focus and an open dropdown survive.

Order of an inline commit and its single publication:

1. the column's `validate`,
2. the table's `validateRow`,
3. the row is written,
4. that column's `onChange` - its `ctx.setTableValue` writes, its
   `ctx.setRowSelected` selection writes on that **same** table and any
   `ctx.reloadOptions` rebuild it triggers through a driver field, are folded into
   this commit, each write seeing the previous one (a selection write alone still
   dirties the dialog - see **Selection**); a selection write it makes on another
   table is not folded but lands immediately, and the edited table's rollback
   leaves it in place,
5. one publication: field `validate` -> dialog dirty -> summary/dependents -> the
   table field's `onChange`, exactly once, after the callback returned. That
   publication stays inside the callback's gesture, so a field the callback
   already wrote does not run its own `onChange` a second time, and a
   `reloadOptions` for another table publishes that table once as well. "Exactly
   once" is for a commit that changes the table's **published value** - its rows
   with the blank ones dropped and, on a `selectable` table only, with the
   `selected` flags stripped. On a table that is not selectable a `selected`
   column is an ordinary value, so a commit that changes one of its cells does
   change the published value and does fire `onChange`. A commit that leaves that
   value as it was, because the callback wrote the edit back to its previous
   value or because only the selection changed, publishes **nothing**: no field
   `validate`, no summary/dependents and no table `onChange` run, while a
   selection it wrote still marks the dialog dirty (see **Dirty tracking**).

Two different rejections, at two different points of that order:

- A column `validate` (step 1) or a table `validateRow` (step 2) rejection happens
  **before any callback**: the edited cell silently reverts to its previous
  value, the row is flagged, no column `onChange` runs, nothing is published and
  the dialog stays clean. A **live** single-select cell re-syncs its label from
  the value that will commit, so a rejected or replaced pick shows the right
  option again - an inline cell from its committed value, a click-to-edit
  active-row cell from its draft (see **Live column `onChange`**). An inline
  column's `validate` always runs on the control the user edited - even when that
  column's `visible` resolver would hide the column for the proposed value, so a
  value can never hide itself from its own validator.
- A **table-field** `validate` rejection (step 5, i.e. after the column callback
  already ran) rolls the whole table back to the rows as they were just before
  the edit - values, `selected` flags, blank rows, row count and order - so the
  callback's writes to the table are discarded, its `reloadOptions` rebuild
  included. The table field's `onChange` never fires, the dialog is not marked
  dirty by that edit, and the edit gets exactly one publication attempt. Writes
  the callback made to *other* fields are already committed and stay, and a
  selection it made on a **different** table is not rolled back either: that row
  is ticked immediately and stays ticked.

`required` is **not** enforced per cell - Save gates it. Two things it never
does: a hidden **non-table field** never gates Save, and a table is never gated on
rows it will not return (a row with no values at all is dropped as a blank row
without an alert; on a selectable table only the checked rows are validated, so
an unchecked row never blocks Save). A hidden top-level **table** is not exempt:
it is rendered inside a hidden wrapper, but the table gate never consults the
table's own `visible`, so its columns are checked exactly as a visible table's
are. A table **column** is different from a field: its `required` gates Save
**even when the column's `visible` is false** - the value comes from the committed
row, since a hidden column has no control. A legacy table - one that opted into
nothing - checks the literal `required: true` of every non-empty row, hidden
columns included. A table in an effective mode - selection or an inline column -
also honours a resolver-valued `required`, treats `undefined`, `''` and `null` as
missing, and checks exactly the rows that will be returned: the checked rows of a
selectable table, every non-empty row of a table that has an inline column.

**Search.** `search: true` renders a search box above the table body; on every
keystroke it hides the rows whose displayed text does not contain the query
(case-insensitive substring), matching static cell text, a select cell's shown
label, a live cell's current text, and `yes` / `no` for a checkbox cell. The
selection column is excluded. Rows are only marked and hidden, never removed, so
Save, row indices and the `selected` flags keep working, and filtering never
changes which rows are saved or validated. On an editable table the row currently
being edited is never hidden. A non-empty query that matches no row shows a
`No matches.` line - it counts matches, not visible rows. The query text survives
every row rebuild (`reloadOptions`, a rollback, a repaint), the box is never
dimmed by a read-only field - a `readonly: true` table with only `search: true`
stays fully usable - and typing in it never marks the dialog dirty. The one
exception to "the checkboxes survive a rebuild" is a full replacement: an
explicit `setValue('<table>', rows)` takes the supplied `selected` flags (see
Selection).

**Dirty tracking.** Toggling a checkbox and an accepted inline edit mark the
dialog dirty, so closing it prompts to discard; typing in the table search box,
filtering a live select cell's own choice list, and a rejected inline edit do not.
A row selected or cleared through `ctx.setRowSelected` counts as an accepted
change: it marks the dialog dirty even when the edit changed no other value and
nothing is published. These rules say what an edit **marks**: a rejected edit does
not mark the dialog dirty and an already dirty dialog stays dirty, and a
rejection does not undo writes the callback made to other fields.

**Live column `onChange` (click-to-edit rows).** This one needs no opt-in: on
every table that renders click-to-edit rows (not literally `readonly: true`, not
a `view: true` layout), a column `onChange` runs while its row is still **active
and uncommitted**.

- **When it fires.** The moment a cell of the active row is edited and its event
  arrives - the cell's `change` (blur, single-select pick, checkbox click) or
  Enter in a text / number / date cell; a `textarea` keeps its Enter as a newline
  and fires on blur - after that column's `validate` accepted the value. An
  emptied cell is a change and fires too. Nothing fires for an untouched cell, for
  a value equal to the one the row already holds, for the blur that follows an
  Enter, or for an Enter that confirms an IME composition: one edit is one run.
- **The row stays uncommitted.** A live run publishes nothing: no table value
  write, no table-field `onChange`, no field validation, no row write and no
  re-render. The edit itself already marks the dialog dirty, so closing discards
  it and prompts as usual. The edited control keeps its focus, and the row stays
  editable with any open dropdown intact.
- **OK and Cancel.** OK commits the row, every value the callback wrote into it
  included, and then fires the table field's `onChange` exactly once, as before.
  Cancel on that row discards the draft: the values the user typed **and**
  everything the callback wrote into that row are gone. A write the callback makes
  to **another field** (`ctx.setValue`, `ctx.reloadOptions`) is not part of that
  row and is **not** rolled back by Cancel - it stands, like any other field the
  user has already changed.
- **No double firing.** Each column remembers the value its `onChange` last ran
  with live, so OK does not run that column again for that value - a value
  computed live is not recomputed. That holds for a callback that threw: the error
  is logged once and the run still counts. A value that reached the row another
  way (a `rowInit` seed, another column's write) has no such record, so its
  `onChange` still runs once at OK, exactly as before.
- **A rejected edit** (that column's `validate` returned `false`) reverts the cell
  to the row's last **accepted** draft value - its last accepted user edit, or
  what a callback wrote into that cell - not to the committed value, so the cells
  it had recalculated and the reverted one still agree. With no accepted edit yet
  it reverts to the committed value, as always. A rejected edit runs no callback.
  A single-select cell's label is painted from the value that will commit, so a
  rejected or callback-replaced pick shows the right option.
- **What `ctx` reads and writes.** Inside this one callback,
  `ctx.getTableValue(table, col, ctx.rowIndex)` reads the active row's **current,
  uncommitted** cells (the value just typed included) and
  `ctx.setTableValue(table, col, value, ctx.rowIndex)` writes one of them in place:
  a read-only column's static text plus the `data-val` Save reads, an editable
  column's control (still editable, focus kept), a select cell's shown label. A row
  added with `+ Add row` and not committed yet works the same way - its
  `ctx.rowIndex` is its row position. `ctx.getValue('<table>')` still returns the
  **published** rows, and any other table or row index keeps the ordinary
  committed-row behavior; a hidden column or an unknown column key is a no-op.
- **Row switch, `+ Add row`, Save.** These are the exceptions to "uncommitted
  until OK", and they are unchanged: clicking another row or `+ Add row` commits
  the draft (a blank added row is removed instead, and an invalid draft blocks the
  switch), while a commit button pre-writes the draft into the row before its
  checks and leaves the row active - so a Save blocked by a later check leaves the
  draft in the row, and a row Cancel after it restores the draft instead of
  discarding it. A successful Save returns the draft.
- **Do not rewrite the table from its own callback.** `ctx.setTableValue` is the
  supported write. An explicit `ctx.setValue('<table>', rows)` inside the callback
  rebuilds the rows and therefore discards the active row's uncommitted edits -
  use `getTableValue` / `setTableValue` for the row being edited.

### `ctx`

```js
ctx = {
  value, values,                       // value = current; values = live snapshot
  getValue(name), setValue(name, v, opts?),
  getTableValue(table, col, index), setTableValue(table, col, v, index),
  setRowSelected(table, index, flag),  // one row's selection flag (selectable table)
  reloadOptions(name),                 // select/multi-select ctx ONLY
  table, column, rowIndex,             // table-scoped extras
}
```

Reads via `getValue` / `getTableValue` are the working values; writes go through
`setValue` / `setTableValue`, plus `setRowSelected` for one row's selection flag
(see **Selection**). `setRowSelected(table, index, flag)` ticks or clears that row
of a `selectable` table - call it from an `onChange`: a column `onChange` during
its inline commit, or a field `onChange`. It is not a table write: no table value
is published and no table `onChange` fires. `reloadOptions` rebuilds a dependent
field's options.
Every table passes `ctx.rowIndex` to its column resolvers on the first render. For
a table that uses a new option it is the same after a rebuild too, so a resolver
that reads it keeps the same answer: a table with an inline column or
`search: true` also gets the index on a `setValue` replacement, a `reloadOptions`
reload and a rollback, while a `selectable`-only table gets it on the first render
and on a `setValue` replacement - a reload or a rollback of that table renders
without it. A table that opts into nothing behaves as it always did: the index on
the first render, none on a rebuild.

In a click-to-edit table's live column `onChange` (see **Live column
`onChange`**), `ctx.table`, `ctx.column`, `ctx.rowIndex` and `ctx.value` describe
the active row and the cell just edited, and a `getTableValue` / `setTableValue`
call that names that table and that `rowIndex` reads and writes that row's
uncommitted cells - a row added but not committed included. `ctx.getValue` for the
same table still returns its published rows. Every other call site keeps the
committed-row behavior described above.

### `type` → returned value

- `decimal` / `integer` / `currency` → `Number` (currency rounded to `decimalPlaces`).
- `time` → canonical 24h zero-padded `HH:MM` string (stored value is always 24h; the `format` option affects only the read-only/input display).
- `date` / `datetime` → `Date` (table rows serialize to ISO in row JSON).
- `checkbox` → boolean; `multi-select` / `checkbox-group` → `string[]`.
- `select` → string (a searchable single-select drawn from `options`);
  `table` → array of row objects - a `selectable` table returns **only its checked
  rows**, each carrying `selected: true` (see `### Table options`).

---

## Full `formLayout` example

A complete, consumer-declared layout covering every field type and the main
descriptor properties:

```js
// Consumer-owned data used by a dependent dropdown's options resolver.
const machinesForWorkCenter = {
  'WC-1': [{ id: 'M-1', text: 'Machine 1' }, { id: 'M-2', text: 'Machine 2' }],
  'WC-2': [{ id: 'M-3', text: 'Machine 3' }],
};

const formLayout = {
  columns: 2,
  view: false, // true = read-only fields (buttons still caller-declared)
  fields: [
    { name: 'name', label: 'Name', type: 'text', colspan: 2, required: true },
    { name: 'notes', label: 'Notes', type: 'textarea', colspan: 2, break: true },

    { name: 'qty', label: 'Qty', type: 'integer', colspan: 1,
      validate: (value) => value === '' || Number(value) >= 0 },
    { name: 'unitCost', label: 'Unit Cost', type: 'currency', decimalPlaces: 2, colspan: 1,
      validate: (value) => value == null || value === '' || Number(value) <= 200 },
    { name: 'factor', label: 'Factor', type: 'decimal', colspan: 1, break: true },

    { name: 'startTime', label: 'Start Time', type: 'time', format: 'hh:mm a', colspan: 1 },
    { name: 'dueDate', label: 'Due Date', type: 'date', colspan: 1 },
    { name: 'endAt', label: 'End At', type: 'datetime', colspan: 1, break: true },

    { name: 'locked', label: 'Locked', type: 'checkbox', checkboxLabel: 'Mark locked', colspan: 1 },
    { name: 'secretNote', label: 'Shown when locked', type: 'text', colspan: 1,
      visible: (ctx) => ctx.getValue('locked') === true,
      required: (ctx) => ctx.getValue('locked') === true },

    { name: 'licenses', label: 'Licenses (max 2)', type: 'checkbox-group', max: 2, colspan: 2, break: true,
      options: [
        { id: 'L1', text: 'License A' },
        { id: 'L2', text: 'License B' },
        { id: 'L3', text: 'License C' },
      ] },

    { name: 'workCenter', label: 'Work Center', type: 'select', colspan: 1, break: true,
      options: [{ id: 'WC-1', text: 'WC-1' }, { id: 'WC-2', text: 'WC-2' }],
      onChange: ({ reloadOptions }) => reloadOptions('machineId') },
    { name: 'machineId', label: 'Machine', type: 'select', colspan: 1,
      options: (ctx) => machinesForWorkCenter[ctx.getValue('workCenter')] || [] },
    { name: 'operators', label: 'Operators', type: 'multi-select', colspan: 2,
      options: [{ id: 'op1', text: 'Operator 1' }, { id: 'op2', text: 'Operator 2' }],
      summary: (ctx) =>
        (ctx.getValue('operators') || []).length ? null : [{ text: 'Select at least one operator', color: '#b91c1c' }] },

    { name: 'deps', label: 'Dependencies', type: 'table', colspan: 2, break: true, allowAdd: true,
      columns: [
        { name: 'id',   label: 'Task', type: 'select',  width: 160, required: true,
          options: [{ id: 'OP-10', text: '10 Op A' }, { id: 'OP-20', text: '20 Op B' }] },
        { name: 'type', label: 'Type', type: 'select',  width: 140, required: true,
          options: [{ id: 'FS', text: 'Finish-to-Start' }, { id: 'SS', text: 'Start-to-Start' }] },
        { name: 'qty',  label: 'Qty',  type: 'integer', width: 80, defaultValue: 1 },
        { name: 'note', label: 'Note', type: 'textarea' },
      ],
      rowInit: () => ({ qty: 1 }),
      validateRow: (value) => value.qty == null || Number(value.qty) >= 1 },
  ],
};
```

> `options` / `summary` / `onChange` resolvers may be functions of `ctx` and can
> close over consumer data (lazily). `workCenter.onChange` calls
> `ctx.reloadOptions('machineId')` to rebuild the dependent dropdown. Table
> option cells use `type: 'select'` — there is no `task` column type.

## Callbacks

| Callback   | Signature                     | Notes |
| ---------- | ----------------------------- | ----- |
| `success`  | `success(result, valueObj)`   | `result` = the clicked commit button's `result` (a button with a defined `result`) -> `valueObj` = full merged object. `result = null` on every non-commit close (no-result button / title-bar **X** / backdrop / ESC) -> `valueObj` = a literal empty object `{}` (edits not persisted). |
| `failure`  | `failure(reason)`             | Called on construction/render error. |

> `title` and `buttons` are declared on `formLayout`, not on `callbacks`. See
> the `formLayout` section above; the `buttons` descriptor is documented below.

### `buttons`

`buttons` is the **only** source of action buttons - no Save / Cancel / Close
are built in. Omit it and the actions bar stays empty (the dialog is then
exited only via X / backdrop / ESC, all of which discard). The optional
`result` decides what a click does:

- **`result` defined** -> commit button: validates (like Save) and merges the
  editor into `valueObj`, then emits `success(result, fullMergedValue)`.
- **`result` omitted / `null`** -> close-only button: does **not** commit and
  does **not** validate; it just closes, emitting `success(null, {})` with a
  literal empty `valueObj`.

| Prop          | Type    | Notes |
| ------------- | ------- | ----- |
| `label`       | `string` | Button text. |
| `result`      | `number` | Code passed to `success(result, valueObj)` on a commit. Omitted / `null` -> the button becomes a close-only action (`success(null, {})`). `0` is a valid commit result. |
| `primary`     | `boolean` | `true` -> primary button styling; otherwise secondary. |
| `color`       | `string` | Optional special-case background color override. |
| `textColor`   | `string` | Optional special-case text color override. |

`color` / `textColor` are layered on top of the `primary`/`secondary` class,
so a plain button (neither special-case) keeps the standard primary/secondary
style.

## Behavior notes

- On **Save** the returned object is a plain copy of `data` merged with each
  field's current value (no injected gantt fields such as `startDate` /
  `endDate` / `dependsOn`). Tables are the committed row arrays - only the checked
  rows on a `selectable` table - and empty numerics are `''`.
- Required fields, per-column `required`, `validate`, live per-cell `validate`,
  and `validateRow` gate saving (silent revert / alert). `required` is resolved
  at runtime and respects `visible` / `readonly` - a **hidden** field never
  gates save; a visible+required+empty field alerts. On a table that opts into
  selection or inline cells the Save gate follows the table's mode instead (see
  `### Table options`); `search` never changes which rows are validated or saved.
- Table selection and inline cells are opt-in: toggling a checkbox marks the
  dialog dirty but changes no field value and fires no table `onChange`; an
  accepted inline edit publishes that table's `onChange` exactly once, after the
  column callback returned. Typing in the table search box and a rejected inline
  edit mark nothing.
- A click-to-edit table's column `onChange` runs **live**, when a cell of the
  active row is edited, and not again at OK for the same value - always on, no
  prop. The row still commits on OK; Cancel discards the row, its typed values and
  everything the callback wrote into it, but not writes it made to other fields.
  See **Live column `onChange`**.
- Fields with `visible: false` render **hidden** and are revealed when `visible`
  turns true (e.g. by toggling a driver field).
- Every non-commit close - a button with no `result`, the title-bar **X**,
  backdrop, or ESC - fires `success(null, {})` with a literal empty `valueObj`
  (edits are not persisted). The X / backdrop / ESC prompt to discard first
  when there are unsaved changes; a no-result button does not.