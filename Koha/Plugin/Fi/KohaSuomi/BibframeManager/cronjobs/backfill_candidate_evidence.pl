#!/usr/bin/perl

# Copyright 2026 KohaSuomi
#
# Backfill match_evidence for work_match_candidates rows that were stored
# without it (NULL / {} / "null"). Recomputes the evidence payload from the
# stored Work signals and updates only the match_evidence column.
#
# Usage:
#   perl backfill_candidate_evidence.pl            # run and update
#   perl backfill_candidate_evidence.pl --dry-run  # report only
#   perl backfill_candidate_evidence.pl --report   # count affected rows

use Modern::Perl;
use Getopt::Long qw(GetOptions);
use utf8;
use open ':std', ':encoding(UTF-8)';
use Pod::Usage;
use C4::Context;
use Koha::Plugins;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::WorkClusterer;

my $dry_run;
my $report;
my $help;

GetOptions(
    'dry-run' => \$dry_run,
    'report'  => \$report,
    'help|?'  => \$help,
) or pod2usage(2);
pod2usage(1) if $help;

my $clusterer = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::WorkClusterer->new();

if ($report) {
    my $dbh = C4::Context->dbh;
    my ($n) = $dbh->selectrow_array(
        "SELECT COUNT(*) FROM work_match_candidates
         WHERE match_evidence IS NULL
            OR match_evidence = ''
            OR JSON_TYPE(match_evidence) = 'NULL'
            OR JSON_UNQUOTE(match_evidence) = '{}'
            OR JSON_UNQUOTE(match_evidence) = 'null'"
    );
    say "Affected rows: $n";
    exit 0;
}

say "Backfilling candidate evidence" . ($dry_run ? " (dry run)" : "") . "...";
my $res = $clusterer->backfill_evidence(dry_run => $dry_run);
say "Examined: $res->{examined}";
say "Updated:  $res->{updated}";
say "Skipped:  $res->{skipped}";

=head1 NAME

backfill_candidate_evidence.pl

=head1 DESCRIPTION

Backfill match_evidence for work_match_candidates rows lacking it.

=cut
