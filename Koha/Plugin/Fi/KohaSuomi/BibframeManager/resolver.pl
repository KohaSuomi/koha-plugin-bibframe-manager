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

    my $html = "<!DOCTYPE html>\n<html lang='en'>\n<head>\n<meta charset='utf-8'>\n";
    $html .= "<title>" . $esc->($title) . "</title>\n";
    $html .= "<style>body{font-family:sans-serif;max-width:800px;margin:2rem auto;padding:0 1rem;} h1{font-size:1.5rem;} .meta{color:#555;font-size:.9rem;} ul{padding-left:1.2rem;}</style>\n";
    $html .= "</head>\n<body>\n";
    $html .= "<h1>" . $esc->($title) . "</h1>\n";
    $html .= "<p class='meta'>Biblionumber: $biblio</p>\n";
    if ($work->{original_title}) {
        $html .= "<p><strong>Original title:</strong> " . $esc->($work->{original_title}) . "</p>\n";
    }
    if ($work->{language}) {
        $html .= "<p><strong>Language:</strong> " . $esc->($work->{language}) . "</p>\n";
    }
    if ($work->{work_type}) {
        $html .= "<p><strong>Work type:</strong> " . $esc->($work->{work_type}) . "</p>\n";
    }
    if ($work->{uri}) {
        $html .= "<p class='meta'><a href='" . $esc->($work->{uri}) . "' target='_blank' rel='noopener'>" . $esc->($work->{uri}) . "</a></p>\n";
    }

    if ($data->{agents} && @{$data->{agents}}) {
        $html .= "<h2>Agents</h2><ul>\n";
        for my $a (@{$data->{agents}}) {
            $html .= "<li>" . $esc->($a->{name} || '') . " (" . $esc->($a->{role} || '') . ")</li>\n";
        }
        $html .= "</ul>\n";
    }

    if ($data->{instances} && @{$data->{instances}}) {
        $html .= "<h2>Instances</h2>\n";
        for my $inst (@{$data->{instances}}) {
            $html .= "<div>\n";
            $html .= "<p><strong>" . $esc->($inst->{publication_date} || '') . "</strong>";
            $html .= " — " . $esc->($inst->{publication_place} || '') if $inst->{publication_place};
            $html .= " — " . $esc->($inst->{publisher_name} || '') if $inst->{publisher_name};
            $html .= "</p>\n";
            if ($inst->{extent}) { $html .= "<p class='meta'>" . $esc->($inst->{extent}) . "</p>\n"; }
            if ($inst->{uri})   { $html .= "<p class='meta'><a href='" . $esc->($inst->{uri}) . "' target='_blank' rel='noopener'>" . $esc->($inst->{uri}) . "</a></p>\n"; }
            $html .= "</div>\n";
        }
    }

    $html .= "<hr><p class='meta'>RDF: <a href='?format=turtle'>Turtle</a> | <a href='?format=json-ld'>JSON-LD</a> | <a href='?format=rdf-xml'>RDF/XML</a> | <a href='?format=ntriples'>N-Triples</a></p>\n";
    $html .= "<p class='meta'>BFFI: <a href='?standard=bffi&format=turtle'>Turtle</a> | <a href='?standard=bffi&format=json-ld'>JSON-LD</a> | <a href='?standard=bffi&format=rdf-xml'>RDF/XML</a> | <a href='?standard=bffi&format=ntriples'>N-Triples</a> | <a href='?format=bffi'>Turtle (shorthand)</a></p>\n";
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
