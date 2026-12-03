# Bibframe URI resolver

The plugin mints record URIs of the form

    https://<host>/biblios/bibframe/<biblionumber>/<control_number>#<Type>

(e.g. `https://tati-next.koha-suomi.fi/biblios/bibframe/2040/016565058#Instance`).
These are identifiers; nothing is served at `example.org`. To make them
resolvable, ship the bundled `resolver.pl` CGI behind the `/biblios/bibframe/` prefix
on each Koha instance.

## 1. Mint URIs with the `/biblios/bibframe/` prefix

When converting, set the base URI to your instance's own host plus `/biblios/bibframe/`:

- Batch: `./convert_marc_to_Bibframe.pl --baseuri=https://<host>/biblios/bibframe/ --store`
- API:   `"base_uri": "https://<host>/biblios/bibframe/"` in the convert request
- Builder: pass `"base_uri"` to `store_edited`

Existing records keep their old URIs; re-run the conversion with `save_to_db`
to replace them.

## 2. Install the resolver CGI

The file `Koha/Plugin/Fi/KohaSuomi/BibframeManager/resolver.pl` is installed
with the plugin. Make sure it is executable:

    chmod +x .../BibframeManager/resolver.pl

## 3. Apache wiring (per instance)

The resolver must be reachable at `/biblios/bibframe/...`. Two things matter:
the CGI must be allowed to execute, and any catch-all `ProxyPass /biblios`
must not swallow the request.

### Option A — `ScriptAlias` (preferred)

Add to the Koha vhost (e.g. `/etc/apache2/sites-enabled/<instance>.conf`):

    ScriptAlias /biblios/bibframe/ /svar/lib/plugins/Koha/Plugin/Fi/KohaSuomi/BibframeManager/resolver.pl/
    <Directory /svar/lib/plugins/Koha/Plugin/Fi/KohaSuomi/BibframeManager>
        Options +ExecCGI
        Require all granted
    </Directory>

### Option B — `Alias` + `AddHandler` (when `ScriptAlias` is unavailable)

    Alias /biblios/bibframe /svar/lib/plugins/Koha/Plugin/Fi/KohaSuomi/BibframeManager/resolver.pl
    <Directory /svar/lib/plugins/Koha/Plugin/Fi/KohaSuomi/BibframeManager>
        Options +ExecCGI
        AddHandler cgi-script .pl
        Require all granted
    </Directory>

### Excluding the resolver from a catch-all proxy

If the vhost also proxies `/biblios` to a backend (e.g. `ProxyPass /biblios
http://localhost:2100/biblios`), the proxy shadows the Alias/ScriptAlias
above. Add an exclusion **before** the general `ProxyPass`:

    ProxyPass /biblios/bibframe !
    ProxyPass /biblios http://localhost:2100/biblios keepalive=On
    ProxyPassReverse /biblios http://localhost:2100/biblios

Reload Apache afterwards.

With this in place:

- A browser visiting `https://<host>/biblios/bibframe/2040/016565058#Instance`
  receives a public HTML page showing the stored record (title, agents,
  instances) — no Koha login required. The page links to Turtle / JSON-LD /
  RDF/XML / N-Triples serializations.
- An RDF client (sending `Accept: text/turtle`, `application/ld+json`, …)
  receives the stored record serialized in the requested format.
- `?format=turtle|json|json-ld|rdf-xml|ntriples` and
  `?standard=bffi` override content negotiation.

## 4. Cross-instance

Each instance serves only its own records. A national aggregator that wants
one canonical URI per record needs a separate central resolver that maps a
biblionumber to its owning instance; that is out of scope for this plugin.
