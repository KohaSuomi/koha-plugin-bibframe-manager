#!/usr/bin/perl
# Koha-Suomi Bibframe Manager - public URI resolver
#
# Serves a stored BIBFRAME record for a URI of the form
#     https://<host>/biblios/bibframe/<biblionumber>/<control_number>#<Type>
# and, for browsers, redirects to the Koha catalogue record page.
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

use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::BibframeGenerator;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::BFFIGenerator;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Database;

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

# --- browser request -> redirect to the Koha catalogue record ---------------
my $wants_html = ($accept =~ /text\/html/i)
    && ($accept !~ /application\/(ld\+json|rdf\+xml)|text\/turtle|application\/n-triples/i)
    && !defined $format;
if ($wants_html) {
    print $q->redirect(-uri    => "/cgi-bin/koha/catalogue/detail.pl?biblionumber=$biblio",
                       -status => 303);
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
print $serialized;
exit;
