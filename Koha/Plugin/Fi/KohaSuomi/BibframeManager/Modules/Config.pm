package Koha::Plugin::Fi::KohaSuomi::BibframeManager::Modules::Config;

## Module for loading and storing the plugin's Elasticsearch configuration.

use Modern::Perl;
use utf8;

use C4::Context;

our $VERSION = "1.0.0";

sub new {
    my ( $class, $params ) = @_;

    my $self = {};
    bless $self, $class;

    return $self;
}

sub _plugin_class {
    return 'Koha::Plugin::Fi::KohaSuomi::BibframeManager';
}

sub _get_plugin_data {
    my ( $self, $key ) = @_;

    my $dbh = C4::Context->dbh;
    my $sth = $dbh->prepare(
        "SELECT plugin_value FROM plugin_data WHERE plugin_key = ? AND plugin_class = ?"
    );
    $sth->execute( $key, $self->_plugin_class );
    my $row = $sth->fetchrow_hashref;
    $sth->finish;

    return $row ? $row->{plugin_value} : undef;
}

sub _store_plugin_data {
    my ( $self, $key, $value ) = @_;

    my $dbh = C4::Context->dbh;
    my $sth = $dbh->prepare(
        "REPLACE INTO plugin_data (plugin_class, plugin_key, plugin_value) VALUES (?, ?, ?)"
    );
    $sth->execute( $self->_plugin_class, $key, $value );
    $sth->finish;
}

sub _delete_plugin_data {
    my ( $self, $key ) = @_;

    my $dbh = C4::Context->dbh;
    my $sth = $dbh->prepare(
        "DELETE FROM plugin_data WHERE plugin_key = ? AND plugin_class = ?"
    );
    $sth->execute( $key, $self->_plugin_class );
    $sth->finish;
}

## Runtime accessors (return undef when nothing is stored, so callers can
## fall back to koha-conf.xml / environment variables).
sub es_server {
    my ($self) = @_;
    return $self->_get_plugin_data('bibframe_es_server');
}

sub es_index {
    my ($self) = @_;
    return $self->_get_plugin_data('bibframe_es_index');
}

sub es_username {
    my ($self) = @_;
    return $self->_get_plugin_data('bibframe_es_username');
}

sub es_password {
    my ($self) = @_;
    return $self->_get_plugin_data('bibframe_es_password');
}

## Returns the stored value verbatim (undef when unset) so callers can tell
## "not configured" apart from "explicitly disabled".
sub es_enabled_raw {
    my ($self) = @_;
    return $self->_get_plugin_data('bibframe_es_enabled');
}

sub default_standard {
    my ($self) = @_;
    my $v = $self->_get_plugin_data('bibframe_default_standard');
    return ( defined $v && $v =~ /^(bffi|bibframe2)$/ ) ? $v : 'bffi';
}

sub base_uri {
    my ($self) = @_;
    my $v = $self->_get_plugin_data('bibframe_base_uri');
    if ( defined $v && $v =~ /\S/ ) {
        $v =~ s{\s+$}{};
        $v .= '/' unless $v =~ m{/$};
        return $v;
    }
    # Fall back to env var, then default.
    if ( defined $ENV{BIBFRAME_BASE_URI} && $ENV{BIBFRAME_BASE_URI} =~ /\S/ ) {
        my $e = $ENV{BIBFRAME_BASE_URI};
        $e =~ s{\s+$}{};
        $e .= '/' unless $e =~ m{/$};
        return $e;
    }
    return 'http://urn.fi/URN:NBN:fi:bib:';
}

## Configure-page helpers.
sub load_for_configure {
    my ($self) = @_;

    $self->{es_server_for_display}   = $self->_get_plugin_data('bibframe_es_server')   // '';
    $self->{es_index_for_display}    = $self->_get_plugin_data('bibframe_es_index')    // '';
    $self->{es_username_for_display} = $self->_get_plugin_data('bibframe_es_username') // '';
    $self->{es_enabled_for_display}  = $self->_get_plugin_data('bibframe_es_enabled')  // '';
    $self->{default_standard_for_display} = $self->_get_plugin_data('bibframe_default_standard') // 'bffi';
    $self->{base_uri_for_display}        = $self->_get_plugin_data('bibframe_base_uri') // '';

    return $self;
}

sub loadedServerForDisplay {
    my ($self) = @_;
    return $self->{es_server_for_display} // '';
}

sub loadedIndexForDisplay {
    my ($self) = @_;
    return $self->{es_index_for_display} // '';
}

sub loadedUsernameForDisplay {
    my ($self) = @_;
    return $self->{es_username_for_display} // '';
}

sub loadedEnabledForDisplay {
    my ($self) = @_;
    my $v = $self->{es_enabled_for_display} // '';
    return ( $v =~ /^(1|true|yes|on)$/i ) ? 1 : 0;
}

sub loadedDefaultStandardForDisplay {
    my ($self) = @_;
    my $v = $self->{default_standard_for_display} // 'bffi';
    return ( $v =~ /^(bffi|bibframe2)$/ ) ? $v : 'bffi';
}

sub loadedBaseUriForDisplay {
    my ($self) = @_;
    return $self->{base_uri_for_display} // '';
}

sub save {
    my ( $self, $args ) = @_;

    my ( $server, $index, $username, $password, $enabled, $default_standard, $base_uri );

    if ( ref $args eq 'CGI' ) {
        $server            = $args->param('es_server')           // '';
        $index             = $args->param('es_index')            // '';
        $username          = $args->param('es_username')         // '';
        $password          = $args->param('es_password')         // '';
        $enabled           = $args->param('es_enabled')          // '';
        $default_standard  = $args->param('default_standard')    // '';
        $base_uri          = $args->param('base_uri')           // '';
    }
    else {
        $server            = $args->{es_server}           // '';
        $index             = $args->{es_index}            // '';
        $username          = $args->{es_username}         // '';
        $password          = $args->{es_password}         // '';
        $enabled           = $args->{es_enabled}          // '';
        $default_standard  = $args->{default_standard}    // '';
        $base_uri          = $args->{base_uri}           // '';
    }

    $self->{last_save_error} = undef;

    $server   =~ s/^\s+//; $server   =~ s/\s+$//;
    $index    =~ s/^\s+//; $index    =~ s/\s+$//;
    $username =~ s/^\s+//; $username =~ s/\s+$//;

    my $is_enabled = ( $enabled =~ /^(1|true|yes|on)$/i ) ? 1 : 0;

    if ( $is_enabled && !$server ) {
        $self->{last_save_error} = 'empty_server';
        return 0;
    }

    # Only overwrite the ES server when one is actually submitted, so an
    # empty field (e.g. a stale/cached form) does not wipe a previously
    # stored value.
    if ( defined $server && $server ne '' ) {
        $self->_store_plugin_data( 'bibframe_es_server', $server );
    }
    $self->_store_plugin_data( 'bibframe_es_index',    $index );
    $self->_store_plugin_data( 'bibframe_es_username', $username );
    $self->_store_plugin_data( 'bibframe_es_enabled',  $is_enabled ? '1' : '0' );

    # Default record display standard (LoC 3-level vs WEMI 4-level).
    $default_standard =~ s/^\s+//; $default_standard =~ s/\s+$//;
    if ( $default_standard =~ /^(bffi|bibframe2)$/ ) {
        $self->_store_plugin_data( 'bibframe_default_standard', $default_standard );
    }

    # Base URI for minted resource URIs.
    $base_uri =~ s/^\s+//; $base_uri =~ s/\s+$//;
    if ( $base_uri =~ /\S/ ) {
        $base_uri .= '/' unless $base_uri =~ m{/$};
        $self->_store_plugin_data( 'bibframe_base_uri', $base_uri );
    }

    # Only overwrite the password when one is actually submitted, so an empty
    # field does not wipe a previously stored secret.
    if ( defined $password && $password ne '' ) {
        $self->_store_plugin_data( 'bibframe_es_password', $password );
    }

    return 1;
}

sub last_save_error {
    my ($self) = @_;
    return $self->{last_save_error};
}

sub koha_conf_section_present {
    my ($self) = @_;

    my $conf = C4::Context->config('bibframe_manager');
    return ( ref $conf eq 'HASH' && scalar keys %$conf ) ? 1 : 0;
}

## Populate the display fields from the koha-conf.xml <bibframe_manager> section
## so the configure page can offer them as a starting point.  Returns 1 on
## success, undef when there is nothing to copy.
sub config_from_koha_conf {
    my ($self) = @_;

    $self->{last_copy_error} = undef;

    my $conf = C4::Context->config('bibframe_manager');

    unless ( ref $conf eq 'HASH' && scalar keys %$conf ) {
        $self->{last_copy_error} = 'empty';
        return;
    }

    $self->{es_server_for_display}   = $conf->{es_server}   // '';
    $self->{es_index_for_display}    = $conf->{es_index}    // '';
    $self->{es_username_for_display} = $conf->{es_username} // '';
    $self->{es_enabled_for_display}  = $conf->{es_enabled}  // '';

    return 1;
}

sub last_copy_error {
    my ($self) = @_;
    return $self->{last_copy_error};
}

1;