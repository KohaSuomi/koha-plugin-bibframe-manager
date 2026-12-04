#!/usr/bin/perl

# Copyright 2026 KohaSuomi
#
# Rebuilds the derived summary tables (record_work_summary,
# record_instance_summary, record_agent_summary) from the canonical core
# tables. Run after code fixes or data imports that change how summary
# fields are derived.
#
# Usage:
#   perl rebuild_summaries.pl

use Modern::Perl;
use utf8;
use open ':std', ':encoding(UTF-8)';
use C4::Context;
use Koha::Plugins;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SummaryRebuilder;

my $rebuilder = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SummaryRebuilder->new();
my $result = $rebuilder->rebuild_all();

say "Summary rebuild complete:";
say "  work_summary:     $result->{work_summary}";
say "  instance_summary: $result->{instance_summary}";
say "  agent_summary:    $result->{agent_summary}";

=head1 NAME

rebuild_summaries.pl

=head1 DESCRIPTION

Rebuilds the derived summary tables from the canonical core storage layer.

=cut
