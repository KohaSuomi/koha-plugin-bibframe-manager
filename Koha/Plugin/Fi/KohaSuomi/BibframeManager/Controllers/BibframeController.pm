package Koha::Plugin::Fi::KohaSuomi::BibframeManager::Controllers::BibframeController;

use Modern::Perl;
use Mojo::Base 'Mojolicious::Controller';
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Bibframe;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Database;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::BibframeGenerator;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::BFFIGenerator;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::BFFIProjector;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SummaryReader;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SearchIndex;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SemanticStore;
use C4::Context;
use JSON;
use Koha::Biblios;
use MARC::Record;
use MARC::File::USMARC;
use MARC::File::XML;
use MIME::Base64;
use Try::Tiny;

=head1 NAME

Koha::Plugin::Fi::KohaSuomi::BibframeManager::Controllers::BibframeController

=head1 DESCRIPTION

Controller for Bibframe conversion API endpoints

=head1 API METHODS

=head2 convert

POST /api/v1/contrib/kohasuomi/bibframe/convert

Converts a MARC21 record to Bibframe format

=cut

sub convert {
    my $c = shift->openapi->valid_input or return;

    return try {
        # Get parameters from JSON body
        my $body = $c->req->json;
        my $method = $body->{method} || 'biblio';
        my $base_uri = $body->{base_uri};
        if ( !defined $base_uri || $base_uri eq '' ) {
            eval {
                require Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Config;
                my $cfg = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Config->new();
                $base_uri = $cfg->base_uri();
            };
            $base_uri = 'http://urn.fi/URN:NBN:fi:bib:' unless defined $base_uri && $base_uri =~ /\S/;
        }
        my $format = $body->{format} || 'turtle';
        my $save_to_db = $body->{save_to_db} ? 1 : 0;

        if ($save_to_db && $method ne 'biblio') {
            return $c->render(
                status => 400,
                openapi => { error => 'save_to_db requires method=biblio' }
            );
        }

        my $marc_record;
        my $biblionumber;

        # Get MARC record based on input method
        if ($method eq 'biblio') {
            $biblionumber = $body->{biblionumber};
            unless ($biblionumber) {
                return $c->render(
                    status => 400,
                    openapi => { error => 'Biblionumber is required' }
                );
            }

            my $biblio = Koha::Biblios->find($biblionumber);
            unless ($biblio) {
                return $c->render(
                    status => 404,
                    openapi => { error => "No record found for biblionumber $biblionumber" }
                );
            }

            $marc_record = $biblio->metadata->record;
            
        } elsif ($method eq 'marc') {
            # Handle base64 encoded MARC file from JSON body
            my $marc_file_b64 = $body->{marc_file};
            unless ($marc_file_b64) {
                return $c->render(
                    status => 400,
                    openapi => { error => 'MARC file (base64 encoded) is required' }
                );
            }

            # Decode base64
            require MIME::Base64;
            my $marc_data = MIME::Base64::decode_base64($marc_file_b64);
            $marc_record = eval { MARC::Record->new_from_usmarc($marc_data) };
            
            if ($@) {
                return $c->render(
                    status => 400,
                    openapi => { error => "Invalid MARC file: $@" }
                );
            }
            
        } elsif ($method eq 'text') {
            my $marc_text = $body->{marc_text};
            unless ($marc_text) {
                return $c->render(
                    status => 400,
                    openapi => { error => 'MARC text is required' }
                );
            }

            # Try to parse MARC text (could be MARCXML or other format)
            $marc_record = eval { MARC::Record->new_from_xml($marc_text) };
            
            if ($@) {
                return $c->render(
                    status => 400,
                    openapi => { error => "Invalid MARC text: $@" }
                );
            }
        } else {
            return $c->render(
                status => 400,
                openapi => { error => "Invalid method: $method" }
            );
        }

        unless ($marc_record) {
            return $c->render(
                status => 400,
                openapi => { error => 'Failed to load MARC record' }
            );
        }

        # Determine conversion standard
        my $standard = $body->{standard} || 'bibframe2';

        # Convert to Bibframe
        my $converter = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Bibframe->new();

        if ($standard eq 'bibframe2') {
            # Use LoC XSLT-based conversion
            my $loc_format = $format eq 'json' ? 'json' : 'rdf-xml';
            my $xslt_path = $body->{xslt_path} || undef;
            my $record_base_uri = $save_to_db
                ? $c->_record_base_uri($base_uri, $biblionumber)
                : $base_uri;

            my %xslt_opts = (
                base_uri => $record_base_uri,
            );
            $xslt_opts{xslt_path} = $xslt_path if $xslt_path;

            my $rdfxml = $converter->convert_record_with_xslt($marc_record, %xslt_opts);

            unless ($rdfxml) {
                return $c->render(
                    status => 500,
                    openapi => { error => 'XSLT conversion produced no output' }
                );
            }

            # Convert to JSON if requested
            my $formatted_output;
            if ($format eq 'json') {
                $formatted_output = $converter->rdf_to_json($rdfxml);
            } else {
                $formatted_output = $rdfxml;
            }

            # Parse RDF/XML into triples so the editor can be populated
            my $triples = $converter->rdf_to_triples($rdfxml);
            my $storage;
            if ($save_to_db) {
                $storage = $c->_store_bibframe_conversion(
                    $rdfxml,
                    $triples,
                    $biblionumber,
                    $marc_record,
                    $record_base_uri,
                );
            }

            return $c->render(
                status => 200,
                openapi => _defined_response({
                    triples => $triples,
                    formatted => $formatted_output,
                    format => $loc_format,
                    standard => 'bibframe2',
                    triple_count => scalar(@$triples),
                    biblionumber => $biblionumber,
                    stored => $save_to_db,
                    storage => $storage,
                    message => $save_to_db
                        ? 'MARC21 record successfully converted to BIBFRAME and stored'
                        : 'MARC21 record successfully converted to BIBFRAME via LoC XSLT'
                })
            );
        }

        # Convert to BFFI (4-level WEMI) by first running the LoC XSLT conversion
        # and then deriving the 4-level structure from the LoC 3-level output.
        my $xslt_path = $body->{xslt_path} || undef;
        my $record_base_uri = $save_to_db
            ? $c->_record_base_uri($base_uri, $biblionumber)
            : $base_uri;
        my %xslt_opts = ( base_uri => $record_base_uri );
        $xslt_opts{xslt_path} = $xslt_path if $xslt_path;

        my $rdfxml = $converter->convert_record_with_xslt($marc_record, %xslt_opts);
        unless ($rdfxml) {
            return $c->render(
                status => 500,
                openapi => { error => 'XSLT conversion produced no output' }
            );
        }

        # Parse LoC output into triples
        my $loc_triples = $converter->rdf_to_triples($rdfxml);

        # Derive BFFI 4-level WEMI from the LoC 3-level triples
        my $full_base_uri = $save_to_db ? $record_base_uri : $base_uri;
        if (!$save_to_db && $biblionumber) {
            $full_base_uri .= $biblionumber;
        }
        $full_base_uri =~ s{/?$}{/};

        my $projector = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::BFFIProjector->new(
            base_uri => $full_base_uri,
        );
        my $triples = $projector->project($loc_triples, base_uri => $full_base_uri);

        unless ($triples && @$triples) {
            return $c->render(
                status => 500,
                openapi => { error => 'WEMI derivation produced no triples' }
            );
        }

        my $storage;
        if ($save_to_db) {
            $storage = $c->_store_bibframe_conversion(
                $rdfxml,
                $loc_triples,
                $biblionumber,
                $marc_record,
                $record_base_uri,
            );
        }

        # Format the output
        my $db = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Database->new();
        my $formatted_output = $db->serializeTriples($triples, $format);

        # Return response
        return $c->render(
            status => 200,
            openapi => _defined_response({
                triples => $triples,
                formatted => $formatted_output,
                format => $format,
                standard => $standard,
                triple_count => scalar(@$triples),
                biblionumber => $biblionumber,
                stored => $save_to_db,
                storage => $storage,
                message => $save_to_db
                    ? 'MARC21 record successfully converted to BFFI and stored as LoC BIBFRAME'
                    : 'MARC21 record successfully converted to BFFI (4-level WEMI derived from LoC BIBFRAME)'
            })
        );

    } catch {
        warn "Bibframe conversion error: $_";
        return $c->render(
            status => 500,
            openapi => { error => "Internal server error: $_" }
        );
    };
}

sub _record_base_uri {
    my ($self, $base_uri, $biblionumber) = @_;

    return $base_uri unless defined $biblionumber;
    $base_uri .= $biblionumber;
    $base_uri .= '/' unless $base_uri =~ m{/$};
    return $base_uri;
}

sub _store_bibframe_conversion {
    my ($self, $rdfxml, $triples, $biblionumber, $marc_record, $record_base_uri) = @_;

    my $store = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SemanticStore->new();
    return $store->store_bibframe_rdf(
        $triples,
        biblio_id => $biblionumber,
        source_format => 'bibframe',
        replace => 1,
        record_base_uri => $record_base_uri,
        serialized_data => $rdfxml,
        marc_record => $marc_record,
    );
}

=head2 store_export

POST /api/v1/contrib/kohasuomi/bibframe/store

Reads a stored record from the semantic store and exports it as LoC 3-level
(default) or BFFI 4-level WEMI RDF, depending on the requested standard.

=cut

sub store_export {
    my $c = shift->openapi->valid_input or return;

    return try {
        my $body = $c->req->json;
        my $method = $body->{method} || 'biblio_id';
        my $base_uri = $body->{base_uri};
        if ( !defined $base_uri || $base_uri eq '' ) {
            eval {
                require Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Config;
                my $cfg = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Config->new();
                $base_uri = $cfg->base_uri();
            };
            $base_uri = 'http://urn.fi/URN:NBN:fi:bib:' unless defined $base_uri && $base_uri =~ /\S/;
        }
        my $format = $body->{format} || 'json';
        my $standard = $body->{standard} || 'bibframe2';

        my %lookup;
        if ($method eq 'resource_id') {
            $lookup{resource_id} = $body->{resource_id};
            unless ($lookup{resource_id}) {
                return $c->render(
                    status => 400,
                    openapi => { error => 'resource_id is required for method=resource_id' }
                );
            }
        } else {
            $lookup{biblio_id} = $body->{biblio_id};
            unless ($lookup{biblio_id}) {
                return $c->render(
                    status => 400,
                    openapi => { error => 'biblio_id is required for method=biblio_id' }
                );
            }
        }

        my $triples;
        my $formatted_output;
        my $message;

        if ($standard eq 'bibframe2') {
            my $gen = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::BibframeGenerator->new();
            $triples = $gen->generate_triples(%lookup);
            $formatted_output = $gen->generate(%lookup, format => $format);
            $message = 'Record exported as LoC 3-level BIBFRAME from the semantic store';
        } else {
            my $gen = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::BFFIGenerator->new();
            $triples = $gen->generate_triples(%lookup, base_uri => $base_uri);
            $formatted_output = $gen->generate(%lookup, format => $format, base_uri => $base_uri);
            $message = 'Record exported as BFFI 4-level WEMI (derived from LoC 3-level store)';
        }

        unless ($triples && @$triples) {
            return $c->render(
                status => 404,
                openapi => { error => 'No stored semantic data found for the requested record' }
            );
        }

        return $c->render(
            status => 200,
            openapi => _defined_response({
                triples => $triples,
                formatted => $formatted_output,
                format => $format,
                standard => $standard,
                triple_count => scalar(@$triples),
                resource_id => $lookup{resource_id},
                biblio_id => $lookup{biblio_id},
                message => $message
            })
        );

    } catch {
        warn "Bibframe store export error: $_";
        return $c->render(
            status => 500,
            openapi => { error => "Internal server error: $_" }
        );
    };
}

=head2 store_edited

POST /api/v1/contrib/kohasuomi/bibframe/store_edited

Stores edited BIBFRAME triples (from the record builder) into the semantic store.

=cut

sub store_edited {
    my $c = shift->openapi->valid_input or return;

    return try {
        my $body = $c->req->json;
        my $biblio_id = $body->{biblio_id};
        my $triples   = $body->{triples};
        my $base_uri  = $body->{base_uri};

        my $has_biblio = defined $biblio_id && $biblio_id =~ /^\d+$/ && $biblio_id > 0;
        $biblio_id = $has_biblio ? $biblio_id + 0 : undef;

        unless ( ref($triples) eq 'ARRAY' && @$triples ) {
            return $c->render(
                status  => 400,
                openapi => { error => 'triples are required' }
            );
        }

        my $default_base = $has_biblio
            ? "http://urn.fi/URN:NBN:fi:bib:$biblio_id"
            : "http://urn.fi/URN:NBN:fi:bib:new";
        my $record_base_uri = (defined $base_uri && length $base_uri)
            ? $base_uri
            : $default_base;

        my $store = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SemanticStore->new();
        my $result = $store->store_bibframe_rdf(
            $triples,
            biblio_id        => $biblio_id,
            source_format    => 'manual',
            replace          => $has_biblio ? 1 : 0,
            record_base_uri  => $record_base_uri,
        );

        return $c->render(
            status  => 200,
            openapi => _defined_response( {
                biblio_id          => $biblio_id + 0,
                resources_stored    => $result->{resources_stored},
                properties_stored   => $result->{properties_stored},
                links_stored        => $result->{links_stored},
                message            => 'Edited record stored successfully',
            } )
        );

    } catch {
        warn "Bibframe store_edited error: $_";
        return $c->render(
            status  => 500,
            openapi => { error => "Internal server error: $_" }
        );
    };
}

=head2 summary

GET /api/v1/contrib/kohasuomi/bibframe/summary

Serves the stored semantic data for a biblio from the typed summary tables
(record_work_summary, record_instance_summary, record_agent_summary) instead
of biblio_metadata. Returns the Work, its Instances and its Agents.

=cut

sub summary {
    my $c = shift->openapi->valid_input or return;

    return try {
        my $biblio_id = $c->param('biblio_id');

        unless (defined $biblio_id && length $biblio_id) {
            return $c->render(
                status => 400,
                openapi => { error => 'biblio_id is required' }
            );
        }

        my $reader = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SummaryReader->new();
        my $data = $reader->get_for_biblio($biblio_id + 0);

        return $c->render(
            status => 200,
            openapi => _defined_response({
                biblio_id       => $biblio_id + 0,
                work            => $data->{work},
                instances       => $data->{instances},
                agents          => $data->{agents},
                component_parts => $data->{component_parts},
            })
        );

    } catch {
        warn "Bibframe summary read error: $_";
        return $c->render(
            status => 500,
            openapi => { error => "Internal server error: $_" }
        );
    };
}

=head2 search_index

GET /api/v1/contrib/kohasuomi/bibframe/search

Searches the Elasticsearch index.

=cut

sub search_index {
    my $c = shift->openapi->valid_input or return;

    return try {
        my $q    = $c->param('q');
        my $size = $c->param('size') || 20;
        my $offset = $c->param('offset') || 0;

        unless ( defined $q && $q =~ /\S/ ) {
            return $c->render(
                status  => 400,
                openapi => { error => 'q is required' }
            );
        }

        my %filters = (
            field      => $c->param('field'),
            date_from  => $c->param('date_from'),
            date_to    => $c->param('date_to'),
            format     => $c->param('format'),
            work_type  => $c->param('work_type'),
            language   => $c->param('language'),
            sort       => $c->param('sort'),
            offset     => $offset,
        );
        my $si      = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SearchIndex->new();
        my $search_result = $si->search( $q, $size, %filters );

        # Ensure cover image URLs are present even for documents indexed
        # before the field existed.
        for my $r ( @{ $search_result->{results} || [] } ) {
            my $src = $r->{source} || {};
            next if defined $src->{cover_image_url};
            my $bid = $src->{biblio_id};
            $src->{cover_image_url} = $bid ? $si->cover_image_url($bid) : undef;
            $r->{source} = $src;
        }

        # Enrich each result with its items and their availability statuses.
        # koha-plugin-rest-di provides the item availability calculation, so
        # prefer it when it is installed; degrade gracefully otherwise.
        for my $r ( @{ $search_result->{results} || [] } ) {
            my $src = $r->{source} || {};
            my $bid = $src->{biblio_id};
            next unless $bid;
            next if exists $src->{items};
            eval {
                require Koha::Plugins;
                require Koha::Biblios;
                require Koha::Plugin::Fi::KohaSuomi::DI::Koha::Availability::Search;
                my $biblio = Koha::Biblios->find($bid);
                if ($biblio) {
                    my $avail_obj = Koha::Plugin::Fi::KohaSuomi::DI::Koha::Availability::Search->new({});
                    my $availability = $avail_obj->biblio( { biblio => $biblio } );
                    $availability = $availability->in_opac( {} );
                    my $api = $availability->to_api;
                    $src->{items}              = $api->{item_availabilities};
                    $src->{item_availabilities} = $api->{item_availabilities};
                    $src->{items_total}        = $api->{items_total};
                    $src->{items_checked}      = $api->{items_checked};
                    $src->{availability}       = $api->{availability};
                }
            };
            if ($@) {
                warn "Bibframe availability enrichment error: $@";
            }
            $r->{source} = $src;
        }

        return $c->render(
            status  => 200,
            openapi => _defined_response( {
                q       => $q,
                results => $search_result->{results},
                facets  => $search_result->{facets},
                total   => $search_result->{total},
            } )
        );

    } catch {
        warn "Bibframe search error: $_";
        return $c->render(
            status  => 500,
            openapi => { error => "Internal server error: $_" }
        );
    };
}

=head2 match_candidates

GET /api/v1/contrib/kohasuomi/bibframe/match_candidates

Lists work_match_candidates (default status=pending) with resource labels and
parsed evidence JSON for review.

=cut

sub match_candidates {
    my $c = shift->openapi->valid_input or return;

    return try {
        my $status = $c->param('status') || 'pending';
        my $limit  = $c->param('limit')  || 50;
        my $offset = $c->param('offset') || 0;
        my $q      = $c->param('q');

        my $dbh = C4::Context->dbh;

        my $where = "WHERE c.status = ?";
        my @bind = ($status);
        if (defined $q && length $q) {
            $where .= " AND (a.label LIKE ? OR b.label LIKE ? OR CAST(c.id AS CHAR) = ?)";
            push @bind, "%$q%", "%$q%", $q;
        }

        my $count_sth = $dbh->prepare(
            "SELECT COUNT(*) FROM work_match_candidates c
             JOIN record_resources a ON a.id = c.resource_a_id
             JOIN record_resources b ON b.id = c.resource_b_id
             $where"
        );
        $count_sth->execute(@bind);
        my ($total) = $count_sth->fetchrow_array();

        my $sth = $dbh->prepare(
            "SELECT c.id, c.resource_a_id, c.resource_b_id, c.match_tier,
                    c.relationship_type, c.work_type_a, c.work_type_b,
                    c.match_evidence, c.status, c.review_note, c.reviewed_by,
                    c.reviewed_at, c.created_at,
                    a.label AS label_a, b.label AS label_b,
                    a.uri AS uri_a, b.uri AS uri_b,
                    br.firstname AS reviewer_firstname, br.surname AS reviewer_surname
             FROM work_match_candidates c
             JOIN record_resources a ON a.id = c.resource_a_id
             JOIN record_resources b ON b.id = c.resource_b_id
             LEFT JOIN borrowers br ON br.borrowernumber = c.reviewed_by
             $where
             ORDER BY c.created_at DESC, c.id DESC
             LIMIT ? OFFSET ?"
        );
        $sth->execute(@bind, $limit, $offset);

        my @candidates;
        while (my $row = $sth->fetchrow_hashref()) {
            my $evidence;
            if (defined $row->{match_evidence} && length $row->{match_evidence}) {
                my $raw = $row->{match_evidence};
                $evidence = eval {
                    # DBD::mysql may return either a byte string or a
                    # character (UTF-8 flagged) string depending on
                    # mysql_enable_utf8. JSON::decode_json expects raw
                    # bytes, so pick the right decoder for each case.
                    if (utf8::is_utf8($raw)) {
                        JSON->new->utf8(0)->decode($raw);
                    } else {
                        JSON::decode_json($raw);
                    }
                };
                if ($@) {
                    warn "Bibframe match_candidates: failed to decode match_evidence "
                        . "for candidate " . ($row->{id} // '?') . ": $@";
                    $evidence = undef;
                }
            }
            push @candidates, {
                id                => $row->{id} + 0,
                resource_a_id     => $row->{resource_a_id} + 0,
                resource_b_id     => $row->{resource_b_id} + 0,
                label_a           => $row->{label_a},
                label_b           => $row->{label_b},
                uri_a             => $row->{uri_a},
                uri_b             => $row->{uri_b},
                match_tier        => $row->{match_tier} + 0,
                relationship_type => $row->{relationship_type},
                work_type_a       => $row->{work_type_a},
                work_type_b       => $row->{work_type_b},
                status            => $row->{status},
                review_note       => $row->{review_note},
                reviewed_by       => $row->{reviewed_by},
                reviewer_name     => _reviewer_name($row),
                reviewed_at       => $row->{reviewed_at},
                created_at        => $row->{created_at},
                evidence          => $evidence,
            };
        }

        return $c->render(
            status => 200,
            openapi => {
                total       => $total + 0,
                candidates  => \@candidates,
            }
        );

    } catch {
        warn "Bibframe match_candidates error: $_";
        return $c->render(
            status => 500,
            openapi => { error => "Internal server error: $_" }
        );
    };
}

=head2 review_match_candidate

POST /api/v1/contrib/kohasuomi/bibframe/match_candidates/{id}/review

Applies a review action (accept|reject|skip|revert) to a work_match_candidates row.
Accept merges the two Works (or links them for free translations).

=cut

sub review_match_candidate {
    my $c = shift->openapi->valid_input or return;

    return try {
        my $body = $c->req->json || {};
        my $id = $body->{id} // $c->param('id');
        $id = $c->stash('id') unless defined $id;
        die "id required" unless defined $id && length $id;

        my $action = $body->{action} // $c->param('action') // 'accept';
        die "invalid action" unless $action =~ /^(?:accept|reject|skip|revert)$/;

        my $reviewed_by;
        my $env = eval { C4::Context->userenv };
        if ($env && ref $env eq 'HASH') {
            $reviewed_by = $env->{number} || $env->{borrowernumber} || $env->{id};
        }
        $reviewed_by = 'reviewer' unless defined $reviewed_by && length $reviewed_by;
        my $note = $body->{review_note} // $c->param('review_note');

        require Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::WorkClusterer;
        my $clusterer = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::WorkClusterer->new();

        if ($action eq 'accept') {
            $clusterer->accept_candidate($id, reviewed_by => $reviewed_by, note => $note);
        }
        elsif ($action eq 'reject') {
            $clusterer->reject_candidate($id, reviewed_by => $reviewed_by, note => $note);
        }
        elsif ($action eq 'skip') {
            $clusterer->skip_candidate($id, reviewed_by => $reviewed_by, note => $note);
        }
        elsif ($action eq 'revert') {
            $clusterer->revert_candidate($id, reviewed_by => $reviewed_by, note => $note);
        }

        # reload
        my $dbh = C4::Context->dbh;
        my $sth = $dbh->prepare(
            "SELECT id, status, reviewed_by, reviewed_at, review_note
             FROM work_match_candidates WHERE id = ?"
        );
        $sth->execute($id);
        my $row = $sth->fetchrow_hashref() or die "candidate not found";

        my $resp = {
            id     => $row->{id} + 0,
            status => $row->{status},
        };
        $resp->{reviewed_by}  = "$row->{reviewed_by}" if defined $row->{reviewed_by};
        $resp->{reviewed_at}  = $row->{reviewed_at}   if defined $row->{reviewed_at};
        $resp->{review_note}  = $row->{review_note}    if defined $row->{review_note};
        return $c->render(
            status => 200,
            openapi => $resp
        );
    } catch {
        warn "Bibframe review_match_candidate error: $_";
        return $c->render(
            status => 500,
            openapi => { error => "Internal server error: $_" }
        );
    };
}

=head2 review_match_candidates_batch

POST /api/v1/contrib/kohasuomi/bibframe/match_candidates/review_batch

Applies one action to many candidate ids.

=cut

sub review_match_candidates_batch {
    my $c = shift->openapi->valid_input or return;

    return try {
        my $body = $c->req->json || {};
        my $ids_raw = $body->{ids} // $c->param('ids') // '';
        if (ref($ids_raw) eq 'ARRAY') { $ids_raw = join(',', @$ids_raw); }
        my @ids = grep { length $_ } split /[,\s]+/, $ids_raw;
        die "ids required" unless @ids;

        my $action = $body->{action} // $c->param('action') // 'accept';
        die "invalid action" unless $action =~ /^(?:accept|reject|skip)$/;

        my $reviewed_by;
        my $env = eval { C4::Context->userenv };
        if ($env && ref $env eq 'HASH') {
            $reviewed_by = $env->{number} || $env->{borrowernumber} || $env->{id};
        }
        $reviewed_by = 'reviewer' unless defined $reviewed_by && length $reviewed_by;
        my $note = $body->{review_note} // $c->param('review_note');

        require Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::WorkClusterer;
        my $clusterer = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::WorkClusterer->new();

        my $res = $clusterer->review_batch(\@ids, action => $action,
            reviewed_by => $reviewed_by, note => $note);

        return $c->render(
            status => 200,
            openapi => $res,
        );
    } catch {
        warn "Bibframe review_match_candidates_batch error: $_";
        return $c->render(
            status => 500,
            openapi => { error => "Internal server error: $_" }
        );
    };
}

sub _reviewer_name {
    my ($row) = @_;
    my $first = $row->{reviewer_firstname};
    my $last  = $row->{reviewer_surname};
    my $name = join(' ', grep { defined $_ && length $_ } ($first, $last));
    return length $name ? $name : $row->{reviewed_by};
}

# Mojolicious::Plugin::OpenAPI validates every response against openapi.yaml,
# and a JSON null fails fields declared as e.g. "type: integer". Optional
# fields the controller cannot fill (resource_id when method=biblio_id,
# biblionumber when method=marc/text, storage when not saving) are therefore
# omitted rather than returned as undef.
sub _defined_response {
    my ($hash) = @_;
    return { map { $_ => _clean_value($hash->{$_}) } grep { defined $hash->{$_} } keys %$hash };
}

sub _clean_value {
    my ($value) = @_;
    if (ref($value) eq 'HASH') {
        return _defined_response($value);
    }
    if (ref($value) eq 'ARRAY') {
        my @cleaned;
        for my $item (@$value) {
            push @cleaned, (ref($item) ? _clean_value($item) : $item) if defined $item;
        }
        return \@cleaned;
    }
    return $value;
}

1;
