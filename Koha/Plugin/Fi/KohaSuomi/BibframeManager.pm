package Koha::Plugin::Fi::KohaSuomi::BibframeManager;

## It's good practice to use Modern::Perl
use Modern::Perl;

## Required for all plugins
use base qw(Koha::Plugins::Base);
## We will also need to include any Koha libraries we want to access
use C4::Auth qw(haspermission);
use C4::Context;
use utf8;
use JSON;
use File::Slurp;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Database;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Bibframe;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Config;
use Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SearchIndex;

## Here we set our plugin version
our $VERSION = "2.0.0";

## Here is our metadata, some keys are required, some are optional
our $metadata = {
    name            => 'Bibframe Manager',
    author          => 'Johanna Räisä',
    date_authored   => '2025-11-11',
    date_updated    => '2025-11-11',
    minimum_version => '25.05',
    maximum_version => '',
    version         => $VERSION,
    description     => 'Manage Bibframe metadata - convert MARC21 to Bibframe, store, retrieve, and export in multiple RDF formats',
};

## This is the minimum code required for a plugin's 'new' method
## More can be added, but none should be removed
sub new {
    my ( $class, $args ) = @_;

    ## We need to add our metadata here so our base class can access it
    $args->{'metadata'} = $metadata;
    $args->{'metadata'}->{'class'} = $class;

    ## Here, we call the 'new' method for our base class
    ## This runs some additional magic and checking
    ## and returns our actual 
    my $self = $class->SUPER::new($args);

    return $self;
}

## The 'tool' method provides the UI for Bibframe record creation
sub tool {
    my ( $self, $args ) = @_;
    my $cgi = $self->{'cgi'};

    my $userenv = C4::Context->userenv;
    my $can_edit_catalogue = 0;
    if ($userenv) {
        $can_edit_catalogue = (
                haspermission( $userenv->{id}, { superlibrarian => 1 } )
            || haspermission( $userenv->{id}, { editcatalogue => 'edit_catalogue' } )
        ) ? 1 : 0;
    }

    my $template = $self->get_template({ file => 'tool.tt' });

    my $default_standard = 'bffi';
    my $base_uri = 'http://urn.fi/URN:NBN:fi:bib:';
    eval {
        require Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Config;
        my $cfg = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Config->new();
        $default_standard = $cfg->default_standard();
        $base_uri = $cfg->base_uri();
    };

    $template->param(
        can_edit_catalogue => $can_edit_catalogue,
        default_standard   => $default_standard,
        base_uri           => $base_uri,
    );
    print $cgi->header(-charset => 'utf-8');
    print $template->output();
}

## The 'configure' method provides the administration page for the plugin's
## Elasticsearch settings.  The settings are stored in plugin_data and are the
## runtime source of truth for sync_search_index.pl / SearchIndex.
sub configure {
    my ( $self, $args ) = @_;

    my $cgi = $self->{'cgi'};
    my @messages;
    my $saved = 0;

    my $config = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Config->new({});
    $config->load_for_configure;

    my $es_server           = $config->loadedServerForDisplay();
    my $es_index            = $config->loadedIndexForDisplay();
    my $es_username         = $config->loadedUsernameForDisplay();
    my $es_enabled          = $config->loadedEnabledForDisplay();
    my $default_standard    = $config->loadedDefaultStandardForDisplay();
    my $base_uri            = $config->loadedBaseUriForDisplay();

    # Each action below is exclusive and all are POSTs needing a valid token.
    if ( $cgi->request_method eq 'POST' && $cgi->param('save') ) {

        # Show what was submitted so a failed save keeps the typed values.
        $es_server        = $cgi->param('es_server')        // '';
        $es_index         = $cgi->param('es_index')         // '';
        $es_username      = $cgi->param('es_username')      // '';
        $es_enabled       = ( $cgi->param('es_enabled') ? 1 : 0 );
        $default_standard = $cgi->param('default_standard') // $default_standard;
        $base_uri         = $cgi->param('base_uri')         // $base_uri;

        if ( !$self->_csrf_token_valid($cgi) ) {
            push @messages, { alert_class => 'danger', text => 'CSRF token validation failed.' };
        }
        elsif ( $config->save($cgi) ) {
            $saved = 1;
            push @messages, { alert_class => 'success', text => 'Configuration saved.' };
            $config->load_for_configure;
            $es_server        = $config->loadedServerForDisplay();
            $es_index         = $config->loadedIndexForDisplay();
            $es_username      = $config->loadedUsernameForDisplay();
            $es_enabled       = $config->loadedEnabledForDisplay();
            $default_standard = $config->loadedDefaultStandardForDisplay();
            $base_uri         = $config->loadedBaseUriForDisplay();
        }
        else {
            my $err = $config->last_save_error || 'unknown';
            push @messages, { alert_class => 'danger', text => "Failed to save configuration: $err" };
        }
    }
    my $has_stored_config = ( ( $config->es_server() // '' ) =~ /\S/ )
        || ( ( $config->es_index() // '' ) =~ /\S/ )
        ? 1 : 0;

    my $template = $self->get_template( { file => 'config.tt' } );
    $template->param(
        es_server            => $es_server,
        es_index             => $es_index,
        es_username          => $es_username,
        es_enabled           => $es_enabled,
        default_standard     => $default_standard,
        base_uri             => $base_uri,
        messages             => \@messages,
        saved                => $saved,
        has_stored_config    => $has_stored_config,
    );

    print $cgi->header( -charset => 'utf-8' );
    print $template->output();
}

sub _csrf_token_valid {
    my ( $self, $cgi ) = @_;

    return unless $cgi;

    return Koha::Token->new->check_csrf(
        {
            session_id => scalar $cgi->cookie('CGISESSID'),
            token      => scalar $cgi->param('csrf_token'),
        }
    );
}

## The 'search' method provides a simple search UI over the Elasticsearch index.
sub search {
    my ( $self, $args ) = @_;

    my $cgi = $self->{'cgi'};
    my $q   = $cgi->param('q') // '';
    my $results = [];

    if ( $q =~ /\S/ ) {
        my $si = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SearchIndex->new();
        eval { $results = $si->search( $q, 20 )->{results}; };
        if ($@) {
            warn "Bibframe search error: $@";
        }
    }

    if ( ( $cgi->param('format') // '' ) eq 'json' ) {
        print $cgi->header( -type => 'application/json', -charset => 'utf-8' );
        print JSON->new->utf8->encode( { q => $q, results => $results } );
        return;
    }

    my $template = $self->get_template( { file => 'search.tt' } );
    $template->param(
        q       => $q,
        results => $results,
    );

    print $cgi->header( -charset => 'utf-8' );
    print $template->output();
}

## Inject a Bibframe search box into Koha's top-bar catalogue search on the
## plugin's own pages, without modifying Koha core templates.
sub intranet_js {
    my ( $self, $args ) = @_;

    my $pluginpath = $self->get_plugin_http_path();
    return '<script src="'.$pluginpath.'/js/header-search.js"></script>'
         . '<script src="'.$pluginpath.'/js/biglinks.js"></script>'
         . '<script src="'.$pluginpath.'/js/search-bridge.js"></script>';
}

## Auto-convert a MARC record to BIBFRAME when Koha saves it (Phase 26).
## Guarded by a feature flag (BIBFRAME_AUTO_CONVERT_ON_SAVE env var or
## plugin_data 'auto_convert_on_save', default off) and an escape hatch
## (BIBFRAME_SKIP_AUTO_CONVERT env var). Failures are logged and never
## abort the Koha save. Manual (BIBFRAME-first) records are protected
## from overwrite.
sub after_biblio_action {
    my ( $self, $params ) = @_;

    my $action   = ( $params && $params->{action} ) // '';
    my $payload  = ( $params && $params->{payload} ) || {};
    my $biblio_id = $payload->{biblio_id};
    my $biblio    = $payload->{biblio};

    # Escape hatch: skip entirely when set.
    if ( $ENV{BIBFRAME_SKIP_AUTO_CONVERT} && $ENV{BIBFRAME_SKIP_AUTO_CONVERT} =~ /\S/ ) {
        return;
    }

    # Feature flag (default off).
    my $enabled = $ENV{BIBFRAME_AUTO_CONVERT_ON_SAVE};
    if ( !defined $enabled || $enabled eq '' ) {
        eval {
            my $dbh = C4::Context->dbh;
            my $sth = $dbh->prepare(
                "SELECT plugin_value FROM plugin_data WHERE plugin_key = ? AND plugin_class = ?"
            );
            $sth->execute( 'auto_convert_on_save', 'Koha::Plugin::Fi::KohaSuomi::BibframeManager' );
            my $row = $sth->fetchrow_hashref;
            $sth->finish;
            $enabled = $row ? $row->{plugin_value} : undef;
        };
        if ($@) {
            warn "Bibframe auto-convert: failed to read feature flag: $@";
            return;
        }
    }
    return unless defined $enabled && $enabled =~ /^(1|true|yes|on)$/i;

    # Delete handling.
    if ( $action eq 'delete' ) {
        eval {
            require Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SemanticStore;
            my $store = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SemanticStore->new();
            $store->delete_for_biblio($biblio_id) if defined $biblio_id;
        };
        if ($@) {
            warn "Bibframe auto-convert: delete cleanup failed for biblio "
                . ( defined $biblio_id ? $biblio_id : '?' ) . ": $@";
        }
        return;
    }

    return unless $action eq 'create' || $action eq 'modify';

    eval {
        my $marc_record;
        if ( $biblio && ref $biblio ) {
            eval { $marc_record = $biblio->metadata->record; };
        }
        if ( !$marc_record && defined $biblio_id ) {
            require Koha::Biblios;
            my $b = Koha::Biblios->find($biblio_id);
            if ($b) {
                eval { $marc_record = $b->metadata->record; };
            }
        }
        return unless $marc_record;

        require Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SemanticStore;
        my $store = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::SemanticStore->new();

        # Protect manual (BIBFRAME-first) records from overwrite.
        if ( defined $biblio_id ) {
            my $dbh = C4::Context->dbh;
            my ($manual_count) = $dbh->selectrow_array(
                "SELECT COUNT(*) FROM record_resources WHERE biblio_id = ? AND source_format = 'manual'",
                undef, $biblio_id
            );
            return if $manual_count && $manual_count > 0;
        }

        require Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Bibframe;
        my $converter = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Bibframe->new();

        my $base_uri = 'http://urn.fi/URN:NBN:fi:bib/';
        eval {
            require Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Config;
            my $cfg = Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Config->new();
            $base_uri = $cfg->base_uri();
        };
        $base_uri .= '/' unless $base_uri =~ m{/$};
        my $record_base_uri = defined $biblio_id
            ? "$base_uri$biblio_id/"
            : "${base_uri}new/";

        my $rdfxml = $converter->convert_record_with_xslt(
            $marc_record,
            base_uri => $record_base_uri,
        );
        return unless $rdfxml;

        my $triples = $converter->rdf_to_triples($rdfxml);
        return unless $triples && ref($triples) eq 'ARRAY' && @$triples;

        $store->store_bibframe_rdf(
            $triples,
            biblio_id         => $biblio_id,
            source_format     => 'bibframe',
            replace           => 1,
            record_base_uri   => $record_base_uri,
            serialized_data   => $rdfxml,
            marc_record       => $marc_record,
        );
    };
    if ($@) {
        warn "Bibframe auto-convert failed for biblio "
            . ( defined $biblio_id ? $biblio_id : '?' ) . ": $@";
    }

    return;
}

## API routes configuration
sub api_routes {
    my ( $self, $args ) = @_;

    my $spec_dir = $self->mbf_dir();
    my $spec_file = $spec_dir . '/openapi.yaml';

    my $schema = JSON::Validator::Schema::OpenAPIv2->new;
    $schema->resolve( $spec_file );

    return $schema->bundle->data;
}

## API namespace
sub api_namespace {
    my ( $self ) = @_;
    
    return 'kohasuomi';
}

## Executes one SQL file statement by statement. The database connection
## does not accept multi-statement queries, so the file cannot be passed
## to $dbh->do() in one piece.
sub _run_sql_file {
    my ( $self, $dbh, $sql_path ) = @_;

    my $sql_content = eval { read_file($sql_path) };
    if ($@) {
        warn "Failed to read SQL file $sql_path: $@";
        return 0;
    }

    # Strip -- comments (they may contain semicolons), then split on ;
    $sql_content =~ s/--[^\n]*//g;
    for my $statement ( split /;/, $sql_content ) {
        $statement =~ s/^\s+//;
        $statement =~ s/\s+$//;
        next unless length $statement;
        $dbh->do($statement) or do {
            warn "Failed to execute SQL from $sql_path: " . $dbh->errstr;
            return 0;
        };
    }

    return 1;
}

## Adds columns introduced after the initial table DDL. CREATE TABLE
## IF NOT EXISTS cannot add columns to tables that already exist, so
## upgrades of installed schemas need explicit ALTER statements.
sub _ensure_columns {
    my ( $self, $dbh ) = @_;

    my @columns = (
        [ 'record_links', 'updated_at', 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP' ],
        [ 'record_instance_summary', 'identifiers', 'JSON' ],
        [ 'record_work_summary', 'original_title', 'VARCHAR(1024)' ],
    );

    for my $c (@columns) {
        my ( $table, $column, $ddl ) = @$c;
        my ($exists) = $dbh->selectrow_array(
            'SELECT COUNT(*) FROM information_schema.COLUMNS
              WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
            undef, $table, $column
        );
        next if $exists;
        $dbh->do("ALTER TABLE $table ADD COLUMN $column $ddl") or do {
            warn "Failed to add $table.$column: " . $dbh->errstr;
            return 0;
        };
    }

    return 1;
}

## This is the 'install' method. Any database tables or other setup that should
## be done when the plugin if first installed should be executed in this method.
## The installation method should always return true if the installation succeeded
## or false if it failed.
sub install() {
    my ( $self, $args ) = @_;

    my $sql_dir = $self->mbf_dir() . '/sql';
    my @sql_files = (
        '01_core_tables.sql',
        '02_summary_tables.sql',
        '03_component_parts.sql',
        '04_format_mappings_graphs.sql',
        '05_work_clustering.sql',
    );

    my $dbh = C4::Context->dbh;
    for my $sql_file (@sql_files) {
        $self->_run_sql_file( $dbh, "$sql_dir/$sql_file" ) or return 0;
    }
    $self->_ensure_columns($dbh) or return 0;

    return 1;
}

## This is the 'upgrade' method. It will be triggered when a newer version of a
## plugin is installed over an existing older version of a plugin
sub upgrade {
    my ( $self, $args ) = @_;

    my $sql_dir = $self->mbf_dir() . '/sql';
    my @sql_files = (
        '01_core_tables.sql',
        '02_summary_tables.sql',
        '03_component_parts.sql',
        '04_format_mappings_graphs.sql',
        '05_work_clustering.sql',
    );

    my $dbh = C4::Context->dbh;
    for my $sql_file (@sql_files) {
        $self->_run_sql_file( $dbh, "$sql_dir/$sql_file" ) or return 0;
    }
    $self->_ensure_columns($dbh) or return 0;

    return 1;
}

## This method will be run just before the plugin files are deleted
## when a plugin is uninstalled. It is good practice to clean up
## after ourselves!
sub uninstall() {
    my ( $self, $args ) = @_;

    my $dbh = C4::Context->dbh;
    my @tables = qw(
        record_graph_resources
        record_graphs
        record_format_mappings
        record_component_parts
        work_match_candidates
        record_agent_summary
        record_instance_summary
        record_work_summary
        record_properties
        record_links
        record_resources
    );

    for my $table (@tables) {
        $dbh->do("DROP TABLE IF EXISTS $table");
    }

    return 1;
}

1;

