package Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SummaryRebuilder;

use strict;
use warnings;
use utf8;
use Try::Tiny;
use JSON;
use C4::Context;

=head1 NAME

Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SummaryRebuilder

=head1 DESCRIPTION

Rebuilds the summary tables (record_work_summary, record_instance_summary,
record_agent_summary) from the canonical core storage layer
(record_resources, record_properties, record_links).

The summary tables are derived, not authoritative. They are rebuilt whenever
the core tables change so that common read queries stay fast without doing
EAV pivots on every request.

=cut

sub new {
    my ($class, %args) = @_;
    my $self = { %args };
    bless($self, $class);
    return $self;
}

sub dbh {
    return C4::Context->dbh;
}

=head1 PUBLIC METHODS

=head2 rebuild_all

    $rebuilder->rebuild_all();

Wipes and rebuilds all three summary tables in a single transaction.

=cut

sub rebuild_all {
    my ($self) = @_;

    my $dbh = $self->dbh;

    my $result = {
        work_summary => 0,
        instance_summary => 0,
        agent_summary => 0,
    };

    eval {
        $dbh->begin_work();

        $dbh->do('TRUNCATE TABLE record_work_summary');
        $dbh->do('TRUNCATE TABLE record_instance_summary');
        $dbh->do('TRUNCATE TABLE record_agent_summary');

        $result->{work_summary} = $self->_rebuild_work_summary();
        $result->{instance_summary} = $self->_rebuild_instance_summary();
        $result->{agent_summary} = $self->_rebuild_agent_summary();

        $dbh->commit();
    };

    if ($@) {
        $dbh->rollback();
        die "Summary rebuild failed: $@";
    }

    return $result;
}

=head2 rebuild_work_summary

    $rebuilder->rebuild_work_summary($resource_id);

Rebuilds the work_summary row for a single Work resource.

=cut

sub rebuild_work_summary {
    my ($self, $resource_id) = @_;

    my $dbh = $self->dbh;

    $dbh->do(
        'DELETE FROM record_work_summary WHERE resource_id = ?',
        undef, $resource_id
    );

    $self->_rebuild_work_summary($resource_id);
}

=head2 rebuild_instance_summary

    $rebuilder->rebuild_instance_summary($resource_id);

Rebuilds the instance_summary row for a single Instance resource.

=cut

sub rebuild_instance_summary {
    my ($self, $resource_id) = @_;

    my $dbh = $self->dbh;

    $dbh->do(
        'DELETE FROM record_instance_summary WHERE resource_id = ?',
        undef, $resource_id
    );

    $self->_rebuild_instance_summary($resource_id);
}

=head2 rebuild_agent_summary

    $rebuilder->rebuild_agent_summary($resource_id);

Rebuilds the agent_summary row for a single Agent resource.

=cut

sub rebuild_agent_summary {
    my ($self, $resource_id) = @_;

    my $dbh = $self->dbh;

    $dbh->do(
        'DELETE FROM record_agent_summary WHERE resource_id = ?',
        undef, $resource_id
    );

    $self->_rebuild_agent_summary($resource_id);
}

=head1 PRIVATE METHODS

=cut

sub _rebuild_work_summary {
    my ($self, $only_resource_id) = @_;

    my $dbh = $self->dbh;

    my $where = $only_resource_id
        ? 'AND id = ?'
        : '';

    my $sth = $dbh->prepare(
        "SELECT id, biblio_id, label
         FROM record_resources
         WHERE resource_type = 'Work' $where"
    );

    if ($only_resource_id) {
        $sth->execute($only_resource_id);
    } else {
        $sth->execute();
    }

    my $insert = $dbh->prepare(
        "INSERT INTO record_work_summary
             (resource_id, biblio_id, title, title_normalized, original_title,
              language, work_type, original_language, original_resource_id,
              original_pending, contributor_count, subject_count, instance_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    );

    my $count = 0;
    while (my $work = $sth->fetchrow_hashref()) {
        my $rid = $work->{id};

        my $props = $self->_properties_for($rid);

        # Skip Works that have been merged into another Work (Phase 17 soft merge).
        if ($props->{mergedInto} && @{ $props->{mergedInto} }) {
            $dbh->do('DELETE FROM record_work_summary WHERE resource_id = ?', undef, $rid);
            next;
        }
        my $title = $props->{title}->[0] || $props->{mainTitle}->[0] || $work->{label} || '';
        my $work_type = $props->{work_type}->[0];
        my $original_language_raw = $props->{originalLanguage}->[0];
        my $original_language = $original_language_raw;

        # Work-level language. In the LoC 3-level stored model the Work carries
        # the language directly (property key 'language'); in the 4-level model the
        # language sits on the Expression (languageOfExpression).
        my $language = $props->{language}->[0]
            || $original_language
            || $props->{languageOfExpression}->[0];

        # XSLT-converted records store bf:language as a full LoC vocabulary URI
        # (http://id.loc.gov/vocabulary/languages/eng). The summary column is
        # sized for a short code, so collapse such URIs to their trailing code
        # to avoid truncation (e.g. http://id.loc.gov/vocabulary/lan).
        $language = $self->_vocabulary_term($language);
        $original_language = $self->_vocabulary_term($original_language);

        # Identify the local original Expression (or instance-level original) only
        # when an original language is recorded and an Expression/Instance node exists.
        my ($original_resource_id, $original_pending);
        if ($original_language) {
            my ($orig_id) = $self->_find_original_expression($rid, $original_language_raw);
            $original_resource_id = $orig_id;
            $original_pending = $orig_id ? 0 : 1;
        } else {
            $original_pending = 0;
        }

        # Count linked entities
        my ($contributor_count, $subject_count, $instance_count) =
            $self->_count_linked($rid);

        $insert->execute(
            $rid,
            $work->{biblio_id},
            $title,
            $self->_normalize_title($title),
            $props->{originalTitle}->[0],
            $language,
            $work_type,
            $original_language,
            $original_resource_id,
            $original_pending,
            $contributor_count,
            $subject_count,
            $instance_count,
        );
        $count++;
    }

    return $count;
}

sub _rebuild_instance_summary {
    my ($self, $only_resource_id) = @_;

    my $dbh = $self->dbh;

    my $where = $only_resource_id
        ? 'AND id = ?'
        : '';

    my $sth = $dbh->prepare(
        "SELECT id, biblio_id
         FROM record_resources
         WHERE resource_type IN ('Instance', 'Manifestation') $where"
    );

    if ($only_resource_id) {
        $sth->execute($only_resource_id);
    } else {
        $sth->execute();
    }

    my $insert = $dbh->prepare(
        "INSERT INTO record_instance_summary
             (resource_id, work_resource_id, biblio_id,
              publisher_name, publication_place, publication_date, publication_date_sort,
              instance_type, media_type, carrier_type, extent, identifiers)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    );

    my $count = 0;
    while (my $inst = $sth->fetchrow_hashref()) {
        my $rid = $inst->{id};

        my $props = $self->_properties_for($rid);

        my $date = $self->_first_value($props, 'publicationDate', 'date',
            'copyrightDate', 'simpleDate');
        my $date_sort = $self->_parse_date_for_sort($date);

        my $work_resource_id = $self->_derive_work_resource($rid);

        my $identifiers = $self->_identifiers_for($rid);

        $insert->execute(
            $rid,
            $work_resource_id,
            $inst->{biblio_id},
            $self->_first_value($props, 'publisherName', 'simpleAgent'),
            $self->_first_value($props, 'publicationPlace', 'simplePlace', 'place'),
            $date,
            $date_sort,
            $self->_vocabulary_term(
                $self->_first_value($props, 'instanceType', 'issuance')
            ),
            $self->_vocabulary_term(
                $self->_first_value($props, 'mediaType', 'media')
            ),
            $self->_vocabulary_term(
                $self->_first_value($props, 'carrierType', 'carrier')
            ),
            $self->_extent_for($props),
            (@$identifiers ? JSON->new->canonical->encode($identifiers) : undef),
        );
        $count++;
    }

    return $count;
}

# Returns the first defined value among the given property keys. The stored
# vocabulary depends on the conversion engine: the plugin's own BFFI converter
# writes publisherName/publicationPlace/publicationDate, while marc2bibframe2
# writes the LoC forms simpleAgent/simplePlace/date.
sub _first_value {
    my ($self, $props, @keys) = @_;

    for my $key (@keys) {
        for my $value (@{ $props->{$key} || [] }) {
            return $value if defined $value && length $value;
        }
    }
    return undef;
}

# Reduces a controlled-vocabulary URI to its term, so '…/mediaTypes/n' is
# stored as 'n'.
sub _vocabulary_term {
    my ($self, $uri) = @_;

    return undef unless defined $uri;
    return $uri unless $uri =~ m{^(?:https?|urn):\S*/([^/]+)$};
    return $1;
}

# marc2bibframe2 flattens bf:Extent into a plain rdfs:label, which is also used
# for other annotations. Prefer an explicit extent property, then the first
# label that looks like an extent ("328 sivua", "22 cm").
sub _extent_for {
    my ($self, $props) = @_;

    for my $value (@{ $props->{extent} || [] }) {
        return $value if defined $value && length $value;
    }
    for my $value (@{ $props->{label} || [] }) {
        next unless defined $value;
        return $value if $value =~ /\d+\s*(?:siv|p\.|s\.|cm|mm|käytt)/i;
    }
    return undef;
}

# Collects the standard numbers of an Instance. SemanticStore persists the
# value/assigner/qualifier grouping as a JSON property, because the flat
# property stream de-duplicates an assigner shared by several identifiers.
# The stream walk below is only a fallback for rows stored before that.
sub _identifiers_for {
    my ($self, $resource_id) = @_;

    my $stored = $self->_properties_for($resource_id)->{identifiers}[0];
    if (defined $stored && length $stored) {
        my $decoded = eval { JSON->new->decode($stored) };
        return [] unless ref $decoded eq 'ARRAY';
        return $self->_shape_identifiers($decoded);
    }

    my @identifiers;
    my $current;

    for my $property (@{ $self->_property_sequence_for($resource_id) }) {
        my ($key, $value) = @$property;
        next unless defined $value && length $value;

        if ($key eq 'value') {
            $current = { value => $value };
            push @identifiers, $current;
        } elsif ($current && $key =~ /^(?:assigner|source|qualifier)$/) {
            next if exists $current->{$key};
            $current->{$key} = $value;
        }
    }

    return $self->_shape_identifiers(\@identifiers);
}

# Adds the summary-level type and reduces assigner/source URIs to their term.
sub _shape_identifiers {
    my ($self, $identifiers) = @_;

    my @shaped;
    for my $identifier (@$identifiers) {
        my %out = (value => $identifier->{value});
        $out{type} = $self->_identifier_type($identifier->{value});
        $out{qualifier} = $identifier->{qualifier} if defined $identifier->{qualifier};
        for my $key (qw(assigner source)) {
            next unless defined $identifier->{$key};
            $out{$key} = $self->_vocabulary_term($identifier->{$key});
        }
        push @shaped, \%out;
    }
    return \@shaped;
}

sub _identifier_type {
    my ($self, $value) = @_;

    return 'isbn' if $value =~ /^97[89]\d{10}$/ || $value =~ /^\d{9}[\dXx]$/;
    return 'issn' if $value =~ /^\d{4}-?[\dXx]{4}$/;
    return 'identifier';
}

# Returns an ordered [ property_key, value_text ] list, preserving the order
# the properties were stored in. Identifier qualifiers and assigners are only
# associated correctly with their value when the original order is kept.
sub _property_sequence_for {
    my ($self, $resource_id) = @_;

    my $sth = $self->dbh->prepare(
        "SELECT property_key, value_text
         FROM record_properties
         WHERE resource_id = ?
         ORDER BY sequence, id"
    );
    $sth->execute($resource_id);

    my @sequence;
    while (my $row = $sth->fetchrow_hashref()) {
        next unless defined $row->{value_text};
        push @sequence, [ $row->{property_key}, $row->{value_text} ];
    }
    return \@sequence;
}

sub _rebuild_agent_summary {
    my ($self, $only_resource_id) = @_;

    my $dbh = $self->dbh;

    my $where = $only_resource_id
        ? "AND resource_type IN ('Person','Organization','Meeting','Family') AND id = ?"
        : '';

    my $sth = $dbh->prepare(
        "SELECT id, label, label_normalized, resource_type
         FROM record_resources
         WHERE resource_type IN ('Person','Organization','Meeting','Family') $where"
    );

    if ($only_resource_id) {
        $sth->execute($only_resource_id);
    } else {
        $sth->execute();
    }

    my $insert = $dbh->prepare(
        "INSERT INTO record_agent_summary
             (resource_id, agent_type, name, name_normalized, work_count)
         VALUES (?, ?, ?, ?, ?)"
    );

    my $count = 0;
    while (my $agent = $sth->fetchrow_hashref()) {
        my $rid = $agent->{id};

        # Count Works contributed to (creator/contributor links pointing at this agent)
        my $work_count = $self->_count_agent_works($rid);

        $insert->execute(
            $rid,
            $agent->{resource_type},
            $agent->{label} || '',
            $agent->{label_normalized} || $self->_normalize_name($agent->{label} || ''),
            $work_count,
        );
        $count++;
    }

    return $count;
}

# Returns a hashref of property_key -> [value1, value2, ...] for a resource
sub _properties_for {
    my ($self, $resource_id) = @_;

    my $sth = $self->dbh->prepare(
        "SELECT property_key, value_text
         FROM record_properties
         WHERE resource_id = ?
         ORDER BY sequence, id"
    );
    $sth->execute($resource_id);

    my %props;
    while (my $row = $sth->fetchrow_hashref()) {
        next unless defined $row->{value_text};
        push @{$props{$row->{property_key}}}, $row->{value_text};
    }

    return \%props;
}

# Walks up links from an Instance to find its Work resource id.
# In the LoC 3-level stored model the link is directly Instance -> Work (instanceOf).
sub _derive_work_resource {
    my ($self, $instance_resource_id) = @_;

    my $sth = $self->dbh->prepare(
        "SELECT target_resource_id
         FROM record_links
         WHERE source_resource_id = ? AND relationship_type = 'instanceOf'
         LIMIT 1"
    );
    $sth->execute($instance_resource_id);
    my $work = $sth->fetchrow_arrayref();

    unless ($work) {
        # Fallback: walk up the (legacy) 4-level chain Expression -> Work
        my $sth_expr = $self->dbh->prepare(
            "SELECT target_resource_id
             FROM record_links
             WHERE source_resource_id = ? AND relationship_type = 'expressionManifested'
             LIMIT 1"
        );
        $sth_expr->execute($instance_resource_id);
        my $expr = $sth_expr->fetchrow_arrayref();
        return undef unless $expr;

        my $sth2 = $self->dbh->prepare(
            "SELECT target_resource_id
             FROM record_links
             WHERE source_resource_id = ? AND relationship_type = 'expressionOf'
             LIMIT 1"
        );
        $sth2->execute($expr->[0]);
        my $work2 = $sth2->fetchrow_arrayref();
        return $work2 ? $work2->[0] : undef;
    }

    return $work->[0];
}

# Returns (contributor_count, subject_count, instance_count) for a Work
sub _count_linked {
    my ($self, $work_resource_id) = @_;

    my $sth = $self->dbh->prepare(
        "SELECT relationship_type, COUNT(*) AS c
         FROM record_links
         WHERE source_resource_id = ?
         GROUP BY relationship_type"
    );
    $sth->execute($work_resource_id);

    my (%counts);
    while (my $row = $sth->fetchrow_hashref()) {
        $counts{$row->{relationship_type}} = $row->{c};
    }

    my $contributor = ($counts{creator} || 0) + ($counts{contributor} || 0) + ($counts{agent} || 0);
    my $subject = $counts{subject} || 0;
    my $instance = ($counts{hasInstance} || 0) + ($counts{hasExpression} || 0);

    return ($contributor, $subject, $instance);
}

# Finds the local original Expression for a Work (language == original_language,
# and not a translation)
sub _find_original_expression {
    my ($self, $work_resource_id, $original_language) = @_;

    # LoC 3-level stored model: language sits directly on the linked Instance.
    # Find an Instance of the Work whose language matches the original and that
    # is not marked as a translation.
    my $sth = $self->dbh->prepare(
        "SELECT l.target_resource_id AS rid
         FROM record_links l
         JOIN record_properties lg
              ON lg.resource_id = l.target_resource_id
             AND lg.property_key IN ('language','languageOfExpression')
             AND lg.value_text = ?
         LEFT JOIN record_properties tr
              ON tr.resource_id = l.target_resource_id
             AND tr.property_key = 'isTranslation'
         WHERE l.source_resource_id = ?
           AND l.relationship_type IN ('hasInstance','hasExpression')
           AND tr.id IS NULL
         ORDER BY l.id
         LIMIT 1"
    );
    $sth->execute($original_language, $work_resource_id);
    my $row = $sth->fetchrow_arrayref();
    return $row ? ($row->[0]) : ();
}

# Counts Works contributed to by an agent (creator/contributor/agent links pointing at it)
sub _count_agent_works {
    my ($self, $agent_resource_id) = @_;

    my $sth = $self->dbh->prepare(
        "SELECT COUNT(*) AS c
         FROM record_links
         WHERE target_resource_id = ?
           AND relationship_type IN ('creator','contributor','agent')"
    );
    $sth->execute($agent_resource_id);
    my $row = $sth->fetchrow_arrayref();
    return $row ? $row->[0] : 0;
}

sub _normalize_title {
    my ($self, $title) = @_;

    my $normalized = lc($title // '');
    $normalized =~ s/[.,;:!?]//g;
    $normalized =~ s/\s+/ /g;
    $normalized =~ s/^\s+|\s+$//g;
    return $normalized;
}

sub _normalize_name {
    my ($self, $name) = @_;

    my $normalized = lc($name // '');
    $normalized =~ s/[.,;:!?]//g;
    $normalized =~ s/\s+/ /g;
    $normalized =~ s/^\s+|\s+$//g;
    return $normalized;
}

# Parses a publication date string (e.g. "2024", "[2024]", "c2024") into a sortable date
sub _parse_date_for_sort {
    my ($self, $date) = @_;

    return undef unless defined $date;

    my ($year) = $date =~ /(\d{4})/;
    return undef unless $year;

    return "$year-01-01";
}

1;
