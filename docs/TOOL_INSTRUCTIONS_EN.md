# Bibframe Manager — Tool Instructions (English)

User instructions for the **Bibframe Manager** plugin tool page in Koha
(Tools → Plugins → Bibframe Manager).

Finnish version: [TOOL_INSTRUCTIONS_FI.md](TOOL_INSTRUCTIONS_FI.md)

---

## Overview

### Permissions

- To open the tool page at all, the user must have the Koha **Plugins → Tool**
  permission (`plugins: tool`). Superlibrarians have it automatically.
- The **Record builder** and **Work match candidates** tabs additionally
  require catalogue editing permission (`editcatalogue` or superlibrarian).
  Users without it see only the **Search index** tab.

The Bibframe Manager tool has three tabs:

| Tab | Who sees it | Purpose |
|-----|-------------|---------|
| **Search index** | Everyone | Search the Elasticsearch index built from the semantic store. |
| **Record builder** | Users with `editcatalogue` or superlibrarian | Build or edit BIBFRAME / BFFI records and export them. |
| **Work match candidates** | Users with `editcatalogue` or superlibrarian | Review pairs proposed by the work clustering engine. |

## Search index

Searches the Elasticsearch index built from the semantic store
(Work / Instance / Item).

- **Searching**: type a query and press <kbd>Enter</kbd> or click *Search*.
  Use `*` as a wildcard, for example `cya*` (the field supports CCL-style
  queries as well).
- **Filters**: open the `+` button next to the search box.
  - **Field**: All fields, Title, Author/Agent, Subject, Publisher, or
    Component part.
  - **From date / To date**: limit by publication date.
  - **Sort**: Relevance, Newest first, Oldest first, or Title A-Z.
  - **Facets**: Format, Work type and Language, with result counts
    (shown after the first search).
  - *Apply* runs the search with the selected filters; *Clear* resets them.
    Active filters are shown as a count badge on the `+` button.
- **Results** show the Work title (linking to the Koha catalogue record),
  agents with roles, publisher / date / format, subjects, component parts
  (with host link and ISSN), and item availability. Item rows link to Koha's
  item detail page and show status (Available, Checked out, On hold, Lost,
  Withdrawn, etc.).
- **Actions** per result:
  - *Edit in builder* (requires catalogue edit permission) loads the record
    into the Record builder tab.
  - *View details* opens a standalone Record detail page with the stored
    summary (Work, original title, language, work type, subjects, agents,
    instances, identifiers), component parts, and all linked triples. The
    page also offers a LoC/WEMI format toggle for the triples view and an
    *Edit in builder* button (for users with catalogue edit permission).
- **Keyboard**: <kbd>↑</kbd> / <kbd>↓</kbd> move between results,
  <kbd>Enter</kbd> opens the selected record's Record detail page.
- **Paging**: scrolling near the bottom loads more results automatically;
  a *Load more* button is also available.
- **Search history**: recent queries are stored locally in the browser
  (up to 20) and suggested while typing. <kbd>↑</kbd> / <kbd>↓</kbd> select
  a suggestion, <kbd>Enter</kbd> runs it, <kbd>Esc</kbd> closes the list.

## Record detail

A standalone, read-only view of a stored BIBFRAME record, reachable from
the search results (*View details*) or via a `?detail=N` URL parameter
(also used by the Koha search bridge). Available to all users with the
`plugins: tool` permission.

- **Content**: Work (title, original title, language, work type, subjects,
  URI), agents, instances (publisher, place, date, extent, identifiers),
  component parts, and all linked triples.
- **Format toggle**: switch the triples view between WEMI (4-level) and
  LoC BIBFRAME (3-level); defaults to the configured standard.
- **Actions**: *Edit in builder* (requires catalogue edit permission) loads
  the record into the Record builder; *Back* returns to the search tab.

## Record builder

Create Bibframe records from scratch or edit a record loaded from the search
tab, and export them as Turtle, JSON-LD, N-Triples or RDF/XML.

- **Configuration**:
  - **Standard**: *BFFI* (Work > Expression > Manifestation > Item) or
    *BIBFRAME 2.0* (Work > Instance > Item). Changing the standard reloads
    the converted record so the entity ladder matches.
  - **Record ID**: identifier used in generated URIs. A numeric value is
    treated as a Koha biblionumber and enables saving to the database.
  - **Base URI**: base used to mint entity URIs (default
    `http://urn.fi/URN:NBN:fi:bib:`).
  - **Output Format**: Turtle (`.ttl`), JSON-LD (`.jsonld`), N-Triples
    (`.nt`) or RDF/XML (`.rdf`).
- **Building the record**:
  - Click **Work** to add the root entity.
  - Use the *Add Expression* / *Add Instance* or *Add Manifestation*
    button on a parent card to add the next level. Items are managed in
    Koha's `items` table and are not edited here.
  - Each entity card has an optional **Entity URI**; leave it empty to
    auto-generate one from the Record ID and entity type.
  - **Properties**: choose a suggested predicate from the dropdown, or
    *Custom Property...* to type a predicate URI. Enter the value and choose
    **Literal** or **URI** as the object type.
  - **Relationships**: choose a suggested relationship or *Custom...* and
    enter the target URI.
  - Collapse a card with the chevron; remove an entity with *Remove*.
- **Actions**:
  - *Generate Bibframe* produces triples and the formatted output.
  - *Reset Form* clears all entities and output after confirmation.
- **Generated output**:
  - *Copy to Clipboard* copies the output.
  - *Download* saves it as a file.
  - *Save to Database* is shown only for a numeric Record ID
    (biblionumber).
- **Editing an existing record**: use *Edit in builder* on a search result;
  the converted record is loaded into the ladder for editing.

## Work match candidates

Review pairs produced by the work clustering engine: auto-accepted pairs and
pairs awaiting human review.

- **Table columns**: select checkbox, ID, Tier, Relationship, Status,
  Reviewer, Work A, Work B, Evidence, Actions.
- **How to read the table** (also available in the page's *How to read this
  table* section):
  - **Tier** is the rule that created the pair. Tiers 1–6 are auto-accepted;
    7, 8, 11, 12 and 13 need human review; 9 and 10 are hard blocks that are
    never queued.
    - **1** — shared identifier + same creator
    - **2** — same uniform title + same creator
    - **3 / 4** — identical / near-identical title, same language
    - **6** — translation link (`isTranslation` + original language)
    - **7** — cross-language, creator or title match (review)
    - **8** — missing creator or title containment (review)
    - **11** — title/creator match but date conflict (review)
    - **12** — creator identity not corroborated (review)
    - **13** — free translation (linked, not merged)
  - **Status**: `pending` = needs review; `accepted` = merged or linked;
    `rejected` / `skipped` = left separate; `reverted` = merge undone.
- **Filtering**: choose a status from the dropdown and search by name or ID.
- **Row actions** (for pending rows): *Accept*, *Reject*, *Skip*. Accepted
  rows can be *Revert*ed.
- **Batch actions**: tick rows (or *select all*) and use the batch
  *Accept*, *Reject* or *Skip* buttons.
- **Evidence**: *Show* opens a modal with the matching evidence JSON for the
  pair.
- **Work A / Work B**: labels link to the Koha catalogue detail page for the
  corresponding biblionumber when available.
