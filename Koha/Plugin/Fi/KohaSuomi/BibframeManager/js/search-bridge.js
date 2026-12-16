(function () {
    function ready(fn) {
        if (document.readyState !== 'loading') fn();
        else document.addEventListener('DOMContentLoaded', fn);
    }

    var pluginBase = '/cgi-bin/koha/plugins/run.pl?class=' +
        encodeURIComponent('Koha::Plugin::Fi::KohaSuomi::BibframeManager') +
        '&method=tool';

    function bibframeUrl(biblionumber) {
        return pluginBase + '&biblio_id=' + encodeURIComponent(biblionumber);
    }

    function injectSearchResults() {
        var rows = document.querySelectorAll('tr[id^="row"]');
        for (var i = 0; i < rows.length; i++) {
            var row = rows[i];
            if (row.getAttribute('data-bf-injected')) continue;
            var m = (row.id || '').match(/^row(\d+)$/);
            if (!m) continue;
            var bid = m[1];
            var holdP = row.querySelector('p.hold');
            if (!holdP) continue;
            if (holdP.querySelector('.bf-bridge-link')) continue;
            var sep = document.createTextNode(' | ');
            var a = document.createElement('a');
            a.className = 'bf-bridge-link';
            a.href = bibframeUrl(bid);
            a.target = '_blank';
            a.textContent = 'BIBFRAME';
            holdP.appendChild(sep);
            holdP.appendChild(a);
            row.setAttribute('data-bf-injected', '1');
        }
    }

    function injectDetail() {
        var container = document.getElementById('catalogue_detail_biblio');
        if (!container || container.getAttribute('data-bf-injected')) return;
        var m = window.location.search.match(/biblionumber=(\d+)/);
        if (!m) return;
        var bid = m[1];
        var span = document.createElement('span');
        span.className = 'results_summary';
        span.innerHTML = '<span class="label">BIBFRAME:</span> ' +
            '<a href="' + bibframeUrl(bid) + '" target="_blank">Open in Bibframe Manager</a>';
        // insert after the MARC preview summary if present, else append
        var marc = document.getElementById('catalogue_detail_marc_preview');
        if (marc && marc.parentNode) {
            marc.parentNode.insertBefore(span, marc.nextSibling);
        } else {
            container.appendChild(span);
        }
        container.setAttribute('data-bf-injected', '1');
    }

    ready(function () {
        var path = window.location.pathname || '';
        if (path.indexOf('search.pl') !== -1) {
            injectSearchResults();
            // Re-run after Koha's own JS mutates the table (pagination, etc.)
            var obs = new MutationObserver(function () { injectSearchResults(); });
            var sr = document.getElementById('searchresults');
            if (sr) obs.observe(sr, { childList: true, subtree: true });
        }
        if (path.indexOf('detail.pl') !== -1) {
            injectDetail();
        }
    });
})();