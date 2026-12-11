package Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::AuthorityMatcher;

use strict;
use warnings;
use utf8;
use C4::Context;

=head1 NAME

Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::AuthorityMatcher

=head1 DESCRIPTION

Creator/agent identity corroboration helper (Hybrid Plan Phase 19).

Given two stored Agent resources (record_resources rows), decides whether
they refer to the same person/organization by combining name normalization
with dates and any available authority identifiers (ISNI, VIAF, ...).

=cut

sub new {
    my ($class, %args) = @_;
    bless { %args }, $class;
}

sub dbh {
    return C4::Context->dbh;
}

sub _properties {
    my ($self, $agent_id) = @_;
    my $dbh = $self->dbh;
    my $sth = $dbh->prepare(
        "SELECT property_key, value_text, value_resource_id
         FROM record_properties WHERE resource_id = ?"
    );
    $sth->execute($agent_id);
    my %props;
    while (my $r = $sth->fetchrow_hashref()) {
        push @{ $props{ $r->{property_key} } }, $r->{value_text};
        push @{ $props{ $r->{property_key} . '_res' } }, $r->{value_resource_id}
            if defined $r->{value_resource_id};
    }
    return \%props;
}

sub _agent_label {
    my ($self, $agent_id) = @_;
    my $dbh = $self->dbh;
    my ($label, $norm) = $dbh->selectrow_array(
        "SELECT label, label_normalized FROM record_resources WHERE id = ?",
        undef, $agent_id
    );
    return ($label, $norm);
}

# Collect authority-ish identifiers for an agent from its properties.
sub _identifiers {
    my ($self, $props) = @_;
    my %ids;
    for my $key (qw(identifier isni viaf lccn gnd)) {
        for my $v (@{ $props->{$key} || [] }) {
            next unless defined $v && length $v;
            (my $norm = $v) =~ s/^\s+|\s+$//g;
            $ids{lc $norm} = 1 if length $norm;
        }
    }
    # Also scan free-text properties for ISNI/VIAF-shaped values.
    for my $key (keys %$props) {
        next if $key =~ /_res$/;
        for my $v (@{ $props->{$key} || [] }) {
            next unless defined $v;
            if ($v =~ /\b(?:ISNI|VIAF)\b/i || $v =~ /^\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}$/) {
                (my $norm = $v) =~ s/^\s+|\s+$//g;
                $ids{lc $norm} = 1 if length $norm;
            }
        }
    }
    return \%ids;
}

# Returns 1 if the two agents are corroborated as the same identity.
sub match {
    my ($self, $id_a, $id_b) = @_;
    return 0 if !$id_a || !$id_b || $id_a == $id_b;

    my ($label_a, $norm_a) = $self->_agent_label($id_a);
    my ($label_b, $norm_b) = $self->_agent_label($id_b);

    $norm_a = $self->_normalize_name($norm_a || $label_a || '');
    $norm_b = $self->_normalize_name($norm_b || $label_b || '');

    return 0 unless length $norm_a && length $norm_b;
    return 0 unless $norm_a eq $norm_b;

    my $props_a = $self->_properties($id_a);
    my $props_b = $self->_properties($id_b);

    # Shared authority identifier -> strong corroboration.
    my $ids_a = $self->_identifiers($props_a);
    my $ids_b = $self->_identifiers($props_b);
    for my $id (keys %$ids_a) {
        return 1 if $ids_b->{$id};
    }

    # Date corroboration.
    my @dates_a = @{ $props_a->{date} || [] };
    my @dates_b = @{ $props_b->{date} || [] };
    for my $da (@dates_a) {
        for my $db (@dates_b) {
            return 1 if defined $da && defined $db && $da eq $db;
        }
    }

    # If neither side has any date/identifier, fall back to exact name only
    # when both are anonymous-ish? Require at least one corroborating signal
    # otherwise, so common names don't auto-corroborate.
    my $has_signal_a = (@dates_a || keys %$ids_a) ? 1 : 0;
    my $has_signal_b = (@dates_b || keys %$ids_b) ? 1 : 0;
    if (!$has_signal_a && !$has_signal_b) {
        # Both lack dates/ids: corroborate only if the name is long/specific.
        return 1 if length($norm_a) >= 12;
        return 0;
    }

    # One side has a signal and the other doesn't: not corroborated.
    return 0;
}

# Corroborate two lists of creator hashes (as produced by WorkClusterer).
# Returns 1 if any creator in A matches any creator in B.
sub corroborate_creators {
    my ($self, $creators_a, $creators_b) = @_;
    for my $ca (@{ $creators_a || [] }) {
        for my $cb (@{ $creators_b || [] }) {
            next unless defined $ca->{normalized} && defined $cb->{normalized};
            next unless $ca->{normalized} eq $cb->{normalized} && length $ca->{normalized};
            # If both carry dates, require agreement.
            if ($ca->{date} && $cb->{date}) {
                return 1 if $ca->{date} eq $cb->{date};
                next;
            }
            # Fall back to stored-agent match when ids are available.
            if ($ca->{agent_id} && $cb->{agent_id}) {
                return 1 if $self->match($ca->{agent_id}, $cb->{agent_id});
            }
            # No dates on either side: corroborate only via match() above;
            # otherwise treat as not corroborated.
        }
    }
    return 0;
}

sub _normalize_name {
    my ($self, $name) = @_;
    return '' unless defined $name;
    $name = lc $name;
    $name =~ s/[^a-z0-9 ]//g;
    $name =~ s/\s+/ /g;
    $name =~ s/^\s+|\s+$//g;
    return $name;
}

1;