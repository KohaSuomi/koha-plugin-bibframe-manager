#!/usr/bin/perl
# Koha-Suomi Bibframe Manager - public URI resolver
#
# Serves a stored BIBFRAME record for a URI of the form
#     https://<host>/biblios/bibframe/<biblionumber>/<control_number>#<Type>
# Browsers get a public HTML page for the record; RDF clients get
# content-negotiated RDF.
#
# Apache wiring (per instance), e.g. in the Koha vhost:
#
#   ScriptAlias /biblios/bibframe/ /svar/lib/plugins/Koha/Plugin/Fi/KohaSuomi/BibframeManager/resolver.pl/
#   <Directory /svar/lib/plugins/Koha/Plugin/Fi/KohaSuomi/BibframeManager>
#       Options +ExecCGI
#       Require all granted
#   </Directory>
#
# If ScriptAlias is unavailable, use Alias + AddHandler instead:
#
#   Alias /biblios/bibframe /svar/lib/plugins/Koha/Plugin/Fi/KohaSuomi/BibframeManager/resolver.pl
#   <Directory /svar/lib/plugins/Koha/Plugin/Fi/KohaSuomi/BibframeManager>
#       Options +ExecCGI
#       AddHandler cgi-script .pl
#       Require all granted
#   </Directory>
#
# (The trailing slash on ScriptAlias makes PATH_INFO carry "/<biblionumber>/...".)
#
# Query parameters:
#   biblionumber=N   (alternative to the path)
#   format=...       turtle|json|json-ld|rdf-xml|ntriples  (default: content-negotiated)
#   standard=...     bibframe2 (default) | bffi

use strict;
use warnings;
use utf8;

use C4::Context;
use Koha::Plugins;
use CGI;
use Try::Tiny;
use Encode qw(is_utf8 encode_utf8);
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::BibframeGenerator;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::BFFIGenerator;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Database;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SummaryReader;

my $q = CGI->new;

# --- parse biblionumber ------------------------------------------------------
my $biblio;
my $path_info = $ENV{PATH_INFO} || '';
if ($path_info =~ m{^/(\d+)} ) {
    $biblio = $1;
} elsif (defined $q->param('biblionumber') && $q->param('biblionumber') =~ /^\d+$/) {
    $biblio = $q->param('biblionumber');
}

unless (defined $biblio && $biblio =~ /^\d+$/) {
    print $q->header(-status => 400, -type => 'text/plain', -charset => 'utf-8');
    print "biblionumber is required (path /biblios/bibframe/<biblionumber>/... or ?biblionumber=N)\n";
    exit;
}
$biblio += 0;

my $accept   = $ENV{HTTP_ACCEPT} || '';
my $format   = $q->param('format');
my $standard = $q->param('standard') || 'bibframe2';

# Convenience: `?format=bffi` is shorthand for BFFI (4-level WEMI) Turtle.
if (defined $format && lc($format) eq 'bffi') {
    $standard = 'bffi';
    $format   = 'turtle';
}

# --- browser request -> render our own public record page -------------------
my $wants_html = ($accept =~ /text\/html/i)
    && ($accept !~ /application\/(ld\+json|rdf\+xml)|text\/turtle|application\/n-triples/i)
    && !defined $format;
if ($wants_html) {
    my $reader = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SummaryReader->new();
    my $data   = $reader->get_for_biblio($biblio);
    my $work   = $data->{work} || {};
    my $title  = $work->{title} || 'Untitled';

    unless ($work && %$work && $work->{resource_id}) {
        print $q->header(-status => 404, -type => 'text/html', -charset => 'utf-8');
        print "<!DOCTYPE html><html><head><meta charset='utf-8'><title>Not found</title></head><body><h1>No stored record for biblionumber $biblio</h1></body></html>\n";
        exit;
    }

    my $esc = sub { my $v = shift // ''; $v =~ s/&/&amp;/g; $v =~ s/</&lt;/g; $v =~ s/>/&gt;/g; return $v; };

    my $library = $esc->( C4::Context->preference('LibraryName') || 'Koha' );

    my $html = "<!DOCTYPE html>\n<html lang='en'>\n<head>\n<meta charset='utf-8'>\n<meta name='viewport' content='width=device-width, initial-scale=1'>\n";
    $html .= "<title>" . $esc->($title) . "</title>\n";
    $html .= <<"CSS";
<style>
:root{--koha-green:#408540;--koha-green-dark:#356b36;--koha-link:#016100;--koha-canvas:#f3f4f4;--koha-border:#dee2e6;--koha-muted:#6c757d;--koha-radius:.5rem}
*{box-sizing:border-box}
body{margin:0;background:var(--koha-canvas);color:#212529;font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;line-height:1.55}
a{color:var(--koha-link)}
.bibframe-public-header{background:var(--koha-green);color:#fff}
.bibframe-public-header .inner{max-width:860px;margin:0 auto;padding:.9rem 1.25rem;display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap}
.bibframe-public-header .brand{font-weight:700}
.bibframe-public-header .kind{font-size:.75rem;text-transform:uppercase;letter-spacing:.08em;opacity:.9}
main{max-width:860px;margin:1.75rem auto;padding:0 1.25rem}
.card{background:#fff;border:1px solid var(--koha-border);border-left:5px solid var(--koha-green);border-radius:var(--koha-radius);box-shadow:0 .125rem .25rem rgba(0,0,0,.075);padding:1.5rem}
h1{font-size:1.6rem;margin:.5rem 0 .25rem}
.subtitle{color:var(--koha-muted);margin:0 0 1rem}
.meta{color:var(--koha-muted);font-size:.875rem}
dl{display:grid;grid-template-columns:max-content 1fr;gap:.35rem 1rem;margin:1.25rem 0}
dt{font-weight:600}
dd{margin:0}
section{margin-top:1.5rem}
h2{font-size:1.05rem;text-transform:uppercase;letter-spacing:.06em;color:var(--koha-muted);border-bottom:1px solid var(--koha-border);padding-bottom:.35rem}
ul{padding-left:1.2rem;margin:.5rem 0}
.instance{border:1px solid var(--koha-border);border-radius:var(--koha-radius);padding:.75rem 1rem;margin-bottom:.6rem;background:#fbfcfb}
.pill{display:inline-block;padding:.15rem .55rem;border-radius:999px;background:#e8f1e8;color:var(--koha-green-dark);font-size:.75rem;font-weight:600}
.downloads{display:flex;flex-wrap:wrap;gap:.4rem;margin-top:.4rem}
.downloads a{display:inline-block;padding:.3rem .7rem;border:1px solid var(--koha-border);border-radius:999px;background:#fff;text-decoration:none;font-size:.85rem}
.downloads a:hover{border-color:var(--koha-green);background:#e8f1e8}
hr{border:0;border-top:1px solid var(--koha-border);margin:1.5rem 0}
</style>
CSS
    $html .= "</head>\n<body>\n";
    $html .= "<header class='bibframe-public-header'><div class='inner'><span class='brand'>$library</span><span class='kind'>BIBFRAME record</span></div></header>\n";
    $html .= "<main><article class='card'>\n";
    $html .= "<span class='pill'>Biblio $biblio</span>\n";
    $html .= "<h1>" . $esc->($title) . "</h1>\n";
    $html .= "<p class='subtitle'>BIBFRAME / BFFI linked data record</p>\n";
    $html .= "<dl>\n";
    if ($work->{original_title}) {
        $html .= "<dt>Original title</dt><dd>" . $esc->($work->{original_title}) . "</dd>\n";
    }
    if ($work->{language}) {
        $html .= "<dt>Language</dt><dd>" . $esc->($work->{language}) . "</dd>\n";
    }
    if ($work->{work_type}) {
        $html .= "<dt>Work type</dt><dd>" . $esc->($work->{work_type}) . "</dd>\n";
    }
    if ($work->{uri}) {
        $html .= "<dt>URI</dt><dd><a href='" . $esc->($work->{uri}) . "' target='_blank' rel='noopener'>" . $esc->($work->{uri}) . "</a></dd>\n";
    }
    $html .= "</dl>\n";

    if ($data->{agents} && @{$data->{agents}}) {
        $html .= "<section><h2>Agents</h2><ul>\n";
        for my $a (@{$data->{agents}}) {
            $html .= "<li>" . $esc->($a->{name} || '') . " (" . $esc->($a->{role} || '') . ")</li>\n";
        }
        $html .= "</ul></section>\n";
    }

    if ($data->{instances} && @{$data->{instances}}) {
        $html .= "<section><h2>Instances</h2>\n";
        for my $inst (@{$data->{instances}}) {
            $html .= "<div class='instance'>\n";
            $html .= "<p><strong>" . $esc->($inst->{publication_date} || '') . "</strong>";
            $html .= " — " . $esc->($inst->{publication_place} || '') if $inst->{publication_place};
            $html .= " — " . $esc->($inst->{publisher_name} || '') if $inst->{publisher_name};
            $html .= "</p>\n";
            if ($inst->{extent}) { $html .= "<p class='meta'>" . $esc->($inst->{extent}) . "</p>\n"; }
            if ($inst->{uri})   { $html .= "<p class='meta'><a href='" . $esc->($inst->{uri}) . "' target='_blank' rel='noopener'>" . $esc->($inst->{uri}) . "</a></p>\n"; }
            $html .= "</div>\n";
        }
        $html .= "</section>\n";
    }

    $html .= "<hr>\n";
    $html .= "<p class='meta mb-0'>BIBFRAME 2.0</p>\n";
    $html .= "<div class='downloads'><a href='?format=turtle'>Turtle</a><a href='?format=json-ld'>JSON-LD</a><a href='?format=rdf-xml'>RDF/XML</a><a href='?format=ntriples'>N-Triples</a></div>\n";
    $html .= "<p class='meta mt-3 mb-0'>BFFI (four-level WEMI)</p>\n";
    $html .= "<div class='downloads'><a href='?standard=bffi&amp;format=turtle'>Turtle</a><a href='?standard=bffi&amp;format=json-ld'>JSON-LD</a><a href='?standard=bffi&amp;format=rdf-xml'>RDF/XML</a><a href='?standard=bffi&amp;format=ntriples'>N-Triples</a><a href='?format=bffi'>Turtle (shorthand)</a></div>\n";
    $html .= "</article></main>\n";
    $html .= "</body>\n</html>\n";

    print $q->header(-type => 'text/html; charset=utf-8');
    $html = encode_utf8($html) if is_utf8($html);
    print $html;
    exit;
}

# --- content-negotiate format if not explicitly given -----------------------
unless (defined $format && length $format) {
    if    ($accept =~ /application\/ld\+json/i)              { $format = 'json-ld'; }
    elsif ($accept =~ /application\/rdf\+xml/i)              { $format = 'rdf-xml'; }
    elsif ($accept =~ /application\/n-triples/i)             { $format = 'ntriples'; }
    elsif ($accept =~ /application\/json/i)                  { $format = 'json'; }
    else                                                     { $format = 'turtle'; }
}

# --- generate triples -------------------------------------------------------
my $triples;
try {
    if ($standard eq 'bffi') {
        my $base_uri = $q->param('base_uri') || "http://" . ($ENV{HTTP_HOST} || 'localhost') . "/biblios/bibframe/";
        my $gen = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::BFFIGenerator->new();
        $triples = $gen->generate_triples(biblio_id => $biblio, base_uri => $base_uri);
    } else {
        my $gen = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::BibframeGenerator->new();
        $triples = $gen->generate_triples(biblio_id => $biblio);
    }
} catch {
    print $q->header(-status => 500, -type => 'text/plain', -charset => 'utf-8');
    print "Internal error: $_\n";
    exit;
};

unless ($triples && @$triples) {
    print $q->header(-status => 404, -type => 'text/plain', -charset => 'utf-8');
    print "No stored BIBFRAME record for biblionumber $biblio\n";
    exit;
}

# --- serialize --------------------------------------------------------------
my $serialized;
try {
    my $db = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Database->new();
    $serialized = $db->serializeTriples($triples, $format);
} catch {
    print $q->header(-status => 500, -type => 'text/plain', -charset => 'utf-8');
    print "Serialization error: $_\n";
    exit;
};

my %ct = (
    'turtle'   => 'text/turtle; charset=utf-8',
    'json'     => 'application/json; charset=utf-8',
    'json-ld'  => 'application/ld+json; charset=utf-8',
    'rdf-xml'  => 'application/rdf+xml; charset=utf-8',
    'rdfxml'   => 'application/rdf+xml; charset=utf-8',
    'ntriples' => 'application/n-triples; charset=utf-8',
);
my $content_type = $ct{$format} || 'text/turtle; charset=utf-8';

print $q->header(-type => $content_type);
$serialized = encode_utf8($serialized) if is_utf8($serialized);
print $serialized;
exit;
