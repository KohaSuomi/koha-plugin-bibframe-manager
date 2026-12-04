(function () {
    function ready(fn) {
        if (document.readyState !== 'loading') fn();
        else document.addEventListener('DOMContentLoaded', fn);
    }
    ready(function () {
        var container = document.getElementById('header_search');
        if (!container || document.getElementById('bibframe_search_panel')) return;
        var tabContent = container.querySelector('.tab-content');
        var tabBar = container.querySelector('ul.nav.nav-tabs, ul.nav-tabs');
        if (!tabContent || !tabBar) return;

        var panel = document.createElement('div');
        panel.id = 'bibframe_search_panel';
        panel.className = 'tab-pane';
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('aria-labelledby', 'bibframe_search-tab');
        panel.tabIndex = 0;

        var form = document.createElement('form');
        form.action = '/cgi-bin/koha/plugins/run.pl';
        form.method = 'get';

        function hidden(name, value) {
            var i = document.createElement('input');
            i.type = 'hidden';
            i.name = name;
            i.value = value;
            return i;
        }
        form.appendChild(hidden('class', 'Koha::Plugin::Fi::KohaSuomi::BibframeManager'));
        form.appendChild(hidden('method', 'tool'));

        var title = document.createElement('div');
        title.className = 'form-title';
        var label = document.createElement('label');
        label.className = 'control-label';
        label.setAttribute('for', 'bibframe-search-form');
        label.innerHTML = '<span class="control-text">Bibframe search</span> <i class="fa fa-fw fa-search" aria-hidden="true"></i>';
        title.appendChild(label);
        form.appendChild(title);

        var content = document.createElement('div');
        content.className = 'form-content';
        var input = document.createElement('input');
        input.type = 'text';
        input.name = 'q';
        input.id = 'bibframe-search-form';
        input.className = 'query form-text head-searchbox form-control';
        input.placeholder = 'Search Bibframe index';
        content.appendChild(input);
        form.appendChild(content);

        var submit = document.createElement('button');
        submit.type = 'submit';
        submit.setAttribute('aria-label', 'Search');
        submit.innerHTML = '<i class="fa fa-arrow-right"></i>';
        form.appendChild(submit);

        panel.appendChild(form);
        tabContent.appendChild(panel);

        var li = document.createElement('li');
        li.className = 'nav-item';
        li.setAttribute('role', 'presentation');
        var a = document.createElement('a');
        a.className = 'nav-link';
        a.href = '#bibframe_search_panel';
        a.id = 'bibframe_search-tab';
        a.setAttribute('data-tabname', 'bibframe_search');
        a.setAttribute('aria-controls', 'bibframe_search_panel');
        a.setAttribute('role', 'tab');
        a.setAttribute('data-bs-toggle', 'tab');
        a.setAttribute('data-bs-target', '#bibframe_search_panel');
        a.innerHTML = '<i class="fa fa-fw fa-project-diagram" aria-hidden="true"></i> <span class="tab-title">Bibframe search</span>';
        li.appendChild(a);
        tabBar.appendChild(li);

        function hideOtherPanels() {
            tabContent.querySelectorAll('.tab-pane').forEach(function (p) {
                p.classList.remove('show', 'active');
            });
            tabBar.querySelectorAll('a.nav-link').forEach(function (link) {
                link.classList.remove('active');
            });
        }

        function activateBibframePanel() {
            hideOtherPanels();
            panel.classList.add('show', 'active');
            a.classList.add('active');
        }

        // If arriving with a search query, make the Bibframe tab active
        if (new URLSearchParams(window.location.search).has('q')) {
            activateBibframePanel();
        }

        // Explicitly manage the injected tab so other panels cannot stay visible
        a.addEventListener('click', function (event) {
            event.preventDefault();
            activateBibframePanel();
        });

        // Ensure the Bibframe panel hides when another tab is selected
        tabBar.addEventListener('click', function (e) {
            var link = e.target.closest('a.nav-link');
            if (!link || link === a) return;
            panel.classList.remove('show', 'active');
        });

    // Add a "Search Bibframe index" button to Koha's advanced search form
    if (window.location.pathname.indexOf('search.pl') !== -1) {
        var advForm = document.querySelector('form[action="search.pl"], form[action*="search.pl"]');
        if (advForm && !document.getElementById('bibframe-adv-search-btn')) {
            var qInput = advForm.querySelector('input[name="q"]');
            var btn = document.createElement('button');
            btn.id = 'bibframe-adv-search-btn';
            btn.type = 'button';
            btn.className = 'btn btn-success ms-4';
            btn.innerHTML = '<i class="fa fa-search"></i> Search Bibframe index';
            btn.addEventListener('click', function () {
                var q = qInput ? qInput.value.trim() : '';
                if (!q) return;
                var url = '/cgi-bin/koha/plugins/run.pl?class=' +
                    encodeURIComponent('Koha::Plugin::Fi::KohaSuomi::BibframeManager') +
                    '&method=tool&q=' + encodeURIComponent(q);
                window.location.href = url;
            });
            var submitBtn = advForm.querySelector('button[type="submit"]');
            if (submitBtn && submitBtn.parentNode) {
                submitBtn.parentNode.appendChild(btn);
            } else {
                advForm.appendChild(btn);
            }
        }
    }

    });
})();