#!/usr/bin/perl

# Copyright 2026 KohaSuomi
#
# This script fetches MARC21 records from the Koha database and converts
# them to BIBFRAME. Two conversion engines are available:
#
#   --engine=xslt   (default) Runs the marc2bibframe2 XSLT converter
#                   (https://github.com/lcnetdev/marc2bibframe2) over a
#                   marc:collection of records in one pass and writes a
#                   single RDF/XML output file.
#
#   --engine=plugin Uses the plugin's own Bibframe conversion module
#                   (Finnish BIBFRAME Implementation) and stores the result
#                   in per-record files.

use Modern::Perl;
use Getopt::Long qw(GetOptions);
use utf8;
use open ':std', ':encoding(UTF-8)';
use Pod::Usage;
use FindBin qw($Bin);
use C4::Context;
use Koha::Plugins;
use MARC::Record;
use MARC::File::XML (BinaryEncoding => 'utf8');
use Koha::Biblios;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Bibframe;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Database;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SemanticStore;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::ComponentPartsSync;
use XML::LibXML;
use Encode qw(encode_utf8);
use File::Temp qw(tempfile);
use File::Basename qw(dirname);

# Path to the marc2bibframe2 stylesheet bundled with this plugin -
# adjust or override with --xsl
my $DEFAULT_XSL = "$Bin/../config/marc2bibframe2.xsl";

# Default base filename for plugin-engine output when --output is not given
my $DEFAULT_PLUGIN_OUTPUT = 'bibframe';

# File extensions for plugin-engine output formats
my %PLUGIN_EXTENSIONS = (
    'turtle'   => '.ttl',
    'json-ld'  => '.jsonld',
    'ntriples' => '.nt',
    'rdfxml'   => '.rdf',
    'json'     => '.json',
);

# Options
my $biblionumber_str;
my $from_file;
my $range;
my $start;
my $end;
my $all = 0;
my $limit;
my $offset;
my $engine = 'xslt';
my $format = 'turtle';
my $output_file;
my $xsl = $DEFAULT_XSL;
my $baseuri = 'http://example.org/';
my $idsource;
my $keep_marcxml;
my $dry_run;
my $verbose;
my $store_to_database;
my $help;

GetOptions(
    'biblionumber=s'  => \$biblionumber_str,
    'biblionumbers=s'  => \$biblionumber_str,
    'file=s'           => \$from_file,
    'range=s'          => \$range,
    'start=i'          => \$start,
    'end=i'            => \$end,
    'all'              => \$all,
    'limit=i'          => \$limit,
    'offset=i'         => \$offset,
    'engine=s'         => \$engine,
    'format=s'         => \$format,
    'output=s'         => \$output_file,
    'xsl=s'            => \$xsl,
    'baseuri=s'        => \$baseuri,
    'idsource=s'       => \$idsource,
    'keep-marcxml=s'   => \$keep_marcxml,
    'dry-run'          => \$dry_run,
    'verbose'          => \$verbose,
    'store'            => \$store_to_database,
    'help|?'           => \$help,
) or pod2usage(2);

pod2usage(1) if $help;

# Validate engine
$engine = lc $engine;
my %valid_engines = ( 'xslt' => 1, 'plugin' => 1 );
unless ($valid_engines{$engine}) {
    die "Invalid engine: $engine. Valid engines are: xslt, plugin\n";
}

die "--store requires --engine=xslt\n" if $store_to_database && $engine ne 'xslt';

# Validate format (plugin engine only)
my %valid_formats = (
    'turtle'   => 1,
    'json-ld'  => 1,
    'ntriples' => 1,
    'rdfxml'   => 1,
    'json'     => 1,
);
unless ($valid_formats{$format}) {
    die "Invalid format: $format. Valid formats are: " . join(', ', sort keys %valid_formats) . "\n";
}

if ($engine eq 'xslt' && $format ne 'turtle' && $format ne 'json') {
    warn "Warning: --format=$format is not supported by the xslt engine (use turtle or json)\n";
}

# Resolve record selection into an SQL condition
my @biblionumbers;
if ($biblionumber_str) {
    @biblionumbers = grep { length } split(/,/, $biblionumber_str);
} elsif (defined $from_file) {
    die "--file $from_file not found\n" unless -f $from_file;
    open my $fh, '<', $from_file or die "Cannot open $from_file: $!\n";
    @biblionumbers = grep { /^\d+$/ } map { s/\s+//gr } <$fh>;
    close $fh;
    die "No biblionumbers found in $from_file\n" unless @biblionumbers;
} elsif (defined $range && $range =~ /^(\d+)-(\d+)$/) {
    $start = $1;
    $end   = $2;
}

my @selectors;
if (@biblionumbers) {
    my $placeholders = join ',', ('?') x @biblionumbers;
    @selectors = ("biblionumber IN ($placeholders)", @biblionumbers);
} elsif (defined $start && defined $end) {
    die "--end must be >= --start\n" if $end < $start;
    @selectors = ("biblionumber BETWEEN ? AND ?", $start, $end);
} elsif (defined $start) {
    @selectors = ("biblionumber >= ?", $start);
} elsif (defined $end) {
    @selectors = ("biblionumber <= ?", $end);
} elsif ($all) {
    # no additional condition
} else {
    pod2usage("Error: You must specify --biblionumber, --biblionumbers, --file, --range, --start/--end, or --all\n");
}

if ($engine eq 'xslt') {
    die "xsltproc not found in PATH - please install xsltproc\n"
        unless system('which', 'xsltproc') == 0;
    die "Stylesheet not found: $xsl\n" unless -f $xsl;
}

# Fetch the selected records from biblio_metadata
my $dbh = C4::Context->dbh;

my $sql = "SELECT biblionumber, metadata FROM biblio_metadata WHERE format = 'marcxml'";
$sql .= ' AND ' . shift @selectors if @selectors;
$sql .= " ORDER BY biblionumber";
$sql .= " LIMIT $limit" if defined $limit;
if (defined $offset) {
    die "--offset requires --limit\n" unless defined $limit;
    $sql .= " OFFSET $offset";
}

print "SQL: $sql\n" if $verbose;

my $sth = $dbh->prepare($sql);
$sth->execute(@selectors);

my @rows;
while (my $row = $sth->fetchrow_hashref) {
    push @rows, $row;
}

my $total = scalar @rows;
die "No records to convert\n" if $total == 0;

print "Fetched $total record(s) from the database.\n" if $verbose;

if ($engine eq 'xslt') {
    convert_with_xslt(\@rows);
} else {
    convert_with_plugin(\@rows);
}

sub convert_with_xslt {
    my ($rows) = @_;

    my $output = $output_file || ($format eq 'json' ? 'bibframe.json' : 'bibframe.rdf');

    my @records;
    my $skipped = 0;
    my $parser = XML::LibXML->new();

    foreach my $row (@$rows) {
        my $biblionumber = $row->{biblionumber};
        my $xml = $row->{metadata};

        my $doc = eval { $parser->parse_string($xml) };
        if ($@ || !$doc) {
            warn "  Skipping biblionumber $biblionumber: invalid MARCXML ($@)\n";
            $skipped++;
            next;
        }

        # Re-serialize the record through libxml2 so it is always valid,
        # canonical UTF-8, regardless of how the bytes are stored in the
        # database. Convert it to a plain byte string so later string
        # operations do not re-encode it.
        $xml = encode_utf8($doc->documentElement->toString(0));
        push @records, { biblionumber => $biblionumber, xml => $xml };
    }

    my $converted = scalar @records;
    die "No valid records to convert\n" if $converted == 0;

    my @record_xml = map { $_->{xml} } @records;

    my $marcxml = join "\n", "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
        '<marc:collection',
        '    xmlns:marc="http://www.loc.gov/MARC21/slim"',
        '    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
        '    xsi:schemaLocation="http://www.loc.gov/MARC21/slim http://www.loc.gov/standards/marcxml/schema/MARC21slim.xsd">',
        @record_xml,
        '</marc:collection>',
        '';

    if (defined $keep_marcxml) {
        open my $kfh, '>', $keep_marcxml or die "Cannot write $keep_marcxml: $!\n";
        print $kfh $marcxml;
        close $kfh;
        print "MARCXML collection written to $keep_marcxml\n" if $verbose;
    }

    if ($dry_run) {
        print "Dry run: not writing $output\n" if $verbose;
        print "Would convert $converted record(s) to BIBFRAME.\n";
        print "Would store $converted record(s) in the semantic store.\n" if $store_to_database;
        return;
    }

    if ($store_to_database) {
        convert_and_store_records(\@records, $output);
        return;
    }

    print "Converting $converted record(s) to BIBFRAME...\n" if $verbose;
    print "  xslt:    $xsl\n" if $verbose;
    print "  baseuri: $baseuri\n" if $verbose;

    my ($fh, $tmpfile) = tempfile('marc2bibframe-XXXXXX', SUFFIX => '.xml', UNLINK => 1);
    print $fh $marcxml;
    close $fh;

    # XSLT always produces RDF/XML; use a temp file as intermediate
    my $rdfxml_output = ($format eq 'json') ? $output . '.rdfxml' : $output;

    my @cmd = ('xsltproc', '--stringparam', 'baseuri', $baseuri);
    push @cmd, ('--stringparam', 'idsource', $idsource) if defined $idsource;
    push @cmd, ('-o', $rdfxml_output, $xsl, $tmpfile);

    print "  cmd: @cmd\n" if $verbose;

    system(@cmd);
    if ($? != 0) {
        warn "Conversion failed (exit status $?)\n";
        exit 1;
    }

    print "RDF/XML written to $rdfxml_output\n" if $verbose;
    print "  " . (-s $rdfxml_output) . " bytes\n" if $verbose;

    # Convert RDF/XML to JSON if requested
    if ($format eq 'json') {
        print "  Converting RDF/XML to structured JSON...\n" if $verbose;

        open my $rfh, '<:raw', $rdfxml_output
            or die "Cannot read $rdfxml_output: $!\n";
        my $rdfxml_bytes = do { local $/; <$rfh> };
        close $rfh;

        my $converter = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Bibframe->new();
        my $json_str = $converter->rdf_to_json($rdfxml_bytes);

        open my $jfh, '>:raw', $output
            or die "Cannot write $output: $!\n";
        print $jfh $json_str;
        close $jfh;

        # Clean up intermediate RDF/XML file
        unlink $rdfxml_output unless $verbose;

        print "  Structured JSON written to $output\n";
        print "  " . (-s $output) . " bytes\n" if $verbose;
    } else {
        print "BIBFRAME output written to $output\n";
        print "  " . (-s $output) . " bytes\n" if $verbose;
    }

    if ($skipped) {
        print "  Skipped $skipped invalid record(s)\n";
    }
}

sub convert_and_store_records {
    my ($records, $output) = @_;

    my $converter = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Bibframe->new();
    my $store = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SemanticStore->new();
    my $stored = 0;
    my $errors = 0;

    for my $record (@$records) {
        my $biblionumber = $record->{biblionumber};
        my $tmpfile;
        eval {
            my $marc_record = MARC::Record::new_from_xml($record->{xml}, 'UTF-8', 'MARC21');
            die "No MARC21 record found for biblionumber $biblionumber\n" unless $marc_record;

            my $record_base_uri = record_base_uri($baseuri, $biblionumber);
            my %options = (
                base_uri => $record_base_uri,
                xslt_path => $xsl,
            );
            $options{idsource} = $idsource if defined $idsource;
            my $rdfxml = $converter->convert_record_with_xslt($marc_record, %options);
            die "XSLT conversion produced no output for biblionumber $biblionumber\n"
                unless $rdfxml;
            my $triples = $converter->rdf_to_triples($rdfxml);
            die "RDF parsing produced no triples for biblionumber $biblionumber\n"
                unless $triples && @$triples;

            my $filename = xslt_output_filename($output, $biblionumber, scalar(@$records));
            my $serialized = $format eq 'json'
                ? $converter->rdf_to_json($rdfxml)
                : $rdfxml;
            my $tmpfh;
            ($tmpfh, $tmpfile) = tempfile(
                'marc2bibframe-store-XXXXXX',
                DIR    => dirname($filename),
                SUFFIX => ($format eq 'json' ? '.json' : '.rdf'),
                UNLINK => 0,
            );
            binmode $tmpfh, ':raw';
            print {$tmpfh} $serialized
                or die "Cannot write temporary output for $filename: $!\n";
            close $tmpfh
                or die "Cannot close temporary output for $filename: $!\n";

            my $storage;
            eval {
                $storage = $store->store_bibframe_rdf(
                    $triples,
                    biblio_id => $biblionumber,
                    source_format => 'bibframe',
                    replace => 1,
                    record_base_uri => $record_base_uri,
                    serialized_data => $rdfxml,
                    marc_record => $marc_record,
                );
            };
            if ($@) {
                unlink $tmpfile;
                die $@;
            }

            $stored++;
            say "  Stored biblionumber $biblionumber: $filename" if $verbose;
            say "  Resources: $storage->{resources_stored}, properties: $storage->{properties_stored}, links: $storage->{links_stored}" if $verbose;

            rename $tmpfile, $filename
                or die "Stored biblionumber $biblionumber, but cannot write $filename: $!\n";
        };
        if ($@) {
            unlink $tmpfile if $tmpfile;
            warn "Error storing biblionumber $biblionumber: $@\n";
            $errors++;
        }
    }

    # Resolve component-part host references to local host biblios (DB update).
    # Rebuilding the search index for the affected hosts is left to
    # sync_search_index.pl so conversion stays focused on storage.
    my $parts_sync = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::ComponentPartsSync->new();
    my $affected_hosts = eval { $parts_sync->resolve_hosts() };
    if ($@) {
        warn "Component-part host resolution failed: $@\n";
    } elsif ($affected_hosts && @$affected_hosts) {
        say "Resolved component parts for " . scalar(@$affected_hosts) . " host biblio(s)" if $verbose;
    }

    say "=" x 60;
    say "Storage Summary:";
    say "  Total biblionumbers: $total";
    say "  Stored: $stored";
    say "  Errors: $errors";
    say "=" x 60;
    exit($errors > 0 ? 1 : 0);
}

sub record_base_uri {
    my ($base, $biblionumber) = @_;

    $base .= $biblionumber;
    $base .= '/' unless $base =~ m{/$};
    return $base;
}

sub xslt_output_filename {
    my ($output, $biblionumber, $count) = @_;

    my $extension = $format eq 'json' ? '.json' : '.rdf';
    if ($count > 1) {
        $output =~ s/(\.[^.]*)?$/_$biblionumber$extension/;
    } elsif ($output !~ /\Q$extension\E$/) {
        $output .= $extension;
    }
    return $output;
}

sub convert_with_plugin {
    my ($rows) = @_;

    my $converter = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Bibframe->new();

    my $processed = 0;
    my $errors = 0;
    my $skipped = 0;

    say "Processing $total biblionumber(s)..." if $verbose;
    say "Output format: $format" if $verbose;
    say "Output file: " . ($output_file || "$DEFAULT_PLUGIN_OUTPUT" . ($PLUGIN_EXTENSIONS{$format} || ".$format")) if $verbose;
    say "";

    foreach my $row (@$rows) {
        my $biblionumber = $row->{biblionumber};

        eval {
            say "Processing biblionumber $biblionumber..." if $verbose;

            my $marc_record = eval { MARC::Record::new_from_xml($row->{metadata}, 'UTF-8', 'MARC21') };
            unless ($marc_record) {
                warn "  Warning: No MARC21 record found for biblionumber $biblionumber\n";
                $skipped++;
                return;
            }

            say "  Converting to Bibframe..." if $verbose;
            my $triples = $converter->convert_record_to_Bibframe(
                $marc_record,
                base_uri => "http://urn.fi/URN:NBN:fi:bib:$biblionumber"
            );

            unless ($triples && @$triples) {
                warn "  Warning: Conversion produced no triples for biblionumber $biblionumber\n";
                $skipped++;
                return;
            }

            say "  Generated " . scalar(@$triples) . " triples" if $verbose;

            if ($dry_run) {
                say "  Dry run: not saving biblionumber $biblionumber" if $verbose;
            } else {
                save_to_file($biblionumber, $triples, $format, $output_file || $DEFAULT_PLUGIN_OUTPUT, $total);
            }

            $processed++;
            say "  Success!\n" if $verbose;
        };

        if ($@) {
            warn "Error processing biblionumber $biblionumber: $@\n";
            $errors++;
        }
    }

    say "=" x 60;
    say "Conversion Summary:";
    say "  Total biblionumbers: $total";
    say "  Successfully processed: $processed";
    say "  Skipped (no record): $skipped";
    say "  Errors: $errors";
    say "=" x 60;

    exit($errors > 0 ? 1 : 0);
}

=head2 save_to_file

Saves converted Bibframe data to a file

=cut

sub save_to_file {
    my ($biblionumber, $triples, $format, $output_file, $count) = @_;

    my $db = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Database->new();
    my $serialized = $db->serializeTriples($triples, $format);

    # If processing multiple biblios, append biblionumber to filename
    my $filename = $output_file;
    if ($count > 1) {
        my $ext = $PLUGIN_EXTENSIONS{$format} || ".$format";
        $filename =~ s/(\.[^.]+)?$/_$biblionumber$ext/;
    } else {
        # Ensure the file has the correct extension
        my $ext = $PLUGIN_EXTENSIONS{$format} || ".$format";
        $filename .= $ext unless $filename =~ /\Q$ext\E$/;
    }

    open my $fh, '>:encoding(UTF-8)', $filename
        or die "Cannot open $filename for writing: $!";
    print $fh $serialized;
    close $fh;

    say "  Saved to file: $filename" if $verbose;
}

__END__

=head1 NAME

convert_marc_to_Bibframe.pl - Convert MARC21 records to Bibframe

=head1 SYNOPSIS

convert_marc_to_Bibframe.pl [options]

=head1 OPTIONS

=over 4

=item B<--engine=ENGINE>

Conversion engine: C<xslt> (default) or C<plugin>. The xslt engine runs
the marc2bibframe2 XSLT converter over all selected records in one pass and
writes a single RDF/XML file. The plugin engine uses the plugin's own
Bibframe module (Finnish BIBFRAME Implementation) and stores the result in
per-record files.

=item B<--biblionumber=N> / B<--biblionumbers=N,M,...>

Convert one or more biblionumbers, comma-separated.

=item B<--file=FILE>

Convert the records listed in FILE, one biblionumber per line.

=item B<--range=N-M>

Convert a range of biblionumbers (inclusive).

=item B<--start=N> / B<--end=M>

Same as --range.

=item B<--all>

Convert all records in the database.

=item B<--limit=N>

Only convert up to N records (after --offset).

=item B<--offset=N>

Skip the first N records.

=item B<--format=FORMAT>

Plugin engine: turtle (default), json-ld, ntriples, rdfxml, json.
XSLT engine: turtle (default, RDF/XML output), json (structured JSON after
RDF/XML conversion).

=item B<--store>

Store each XSLT conversion in the semantic store. This requires
B<--engine=xslt> (the default) and a Koha database connection. Stored LoC
BIBFRAME is replaced transactionally on each run. The output is written per
record with a biblionumber suffix when multiple records are selected.

=item B<--output=PATH>

xslt engine: the single RDF/XML output file (default: bibframe.rdf).
plugin engine: the output file (default: bibframe.EXT); a biblionumber
suffix is appended when multiple records are selected.

=item B<--xsl=PATH>

xslt engine only: path to marc2bibframe2.xsl (defaults to the copy
bundled in config/).

=item B<--baseuri=URI>

xslt engine only: URI stem used for minting entity URIs
(default: http://example.org/).

=item B<--idsource=URI>

xslt engine only: URI identifying the source of the record identifiers.

=item B<--keep-marcxml=FILE>

xslt engine only: also save the generated MARCXML collection.

=item B<--dry-run>

Do not write any output (plugin engine) or output file (xslt engine).

=item B<--verbose>

Print detailed output.

=item B<--help>

Print this help message.

=back

=head1 DESCRIPTION

This script fetches MARC21 records from the biblio_metadata table and
converts them to BIBFRAME using one of two engines:

=over 4

=item * xslt (default) - The official marc2bibframe2 XSLT converter
(https://github.com/lcnetdev/marc2bibframe2) is run with xsltproc over a
marc:collection of all selected records, producing one RDF/XML document.
Requires xsltproc and XML::LibXML.

=item * plugin - The plugin's Bibframe module produces RDF triples using
the Finnish BIBFRAME Implementation mapping. Results are written to
per-record output files.

=back

=head1 EXAMPLES

Export a single record to RDF/XML with marc2bibframe2:

  ./convert_marc_to_Bibframe.pl --biblionumber=123 --output=123.rdf

Export a range of records with a custom URI stem:

  ./convert_marc_to_Bibframe.pl --range=100-200 --baseuri=http://mylibrary.org/

Export a single record to structured JSON via XSLT:

  ./convert_marc_to_Bibframe.pl --biblionumber=123 --format=json --output=123.json

Export a range of records to structured JSON with verbose output:

  ./convert_marc_to_Bibframe.pl --range=100-200 --format=json --output=records.json --verbose

Convert all biblios to JSON-LD files (plugin engine):

  ./convert_marc_to_Bibframe.pl --all --engine=plugin --format=json-ld --verbose

Export biblios to Turtle files (one per record):

  ./convert_marc_to_Bibframe.pl --range=100-105 --engine=plugin --format=turtle --output=/tmp/biblio.ttl --verbose

=head1 AUTHOR

Koha-Suomi Oy

=head1 LICENSE

This file is part of Koha.

Koha is free software; you can redistribute it and/or modify it under the
terms of the GNU General Public License as published by the Free Software
Foundation; either version 2 of the License, or (at your option) any later
version.

=cut
