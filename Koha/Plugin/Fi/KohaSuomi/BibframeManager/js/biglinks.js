(function () {
    function ready(fn) {
        if (document.readyState !== 'loading') fn();
        else document.addEventListener('DOMContentLoaded', fn);
    }
    ready(function () {
        if (document.body && document.body.id !== 'main_intranet-main') return;
        if (document.getElementById('bibframe-biglink')) return;
        var lists = document.querySelectorAll('ul.biglinks-list');
        if (!lists || !lists.length) return;

        // Prefer the column that contains the Cataloging link
        var targetList = lists[lists.length - 1];
        for (var i = 0; i < lists.length; i++) {
            if (lists[i].querySelector('a') && /catalog/i.test(lists[i].textContent || '')) {
                targetList = lists[i];
                break;
            }
        }

        var li = document.createElement('li');
        li.id = 'bibframe-biglink';

        var a = document.createElement('a');
        a.className = 'icon_general';
        a.href = '/cgi-bin/koha/plugins/run.pl?class=' +
            encodeURIComponent('Koha::Plugin::Fi::KohaSuomi::BibframeManager') +
            '&method=tool';
        a.innerHTML = '<i class="fa fa-fw fa-project-diagram"></i>Bibframe Manager';

        li.appendChild(a);

        // Insert after the Cataloging entry if present, otherwise append
        var inserted = false;
        var items = targetList.querySelectorAll('li');
        for (var j = 0; j < items.length; j++) {
            var link = items[j].querySelector('a');
            if (link && /cataloging/i.test(link.textContent || '')) {
                if (items[j].nextSibling) {
                    targetList.insertBefore(li, items[j].nextSibling);
                } else {
                    targetList.appendChild(li);
                }
                inserted = true;
                break;
            }
        }
        if (!inserted) targetList.appendChild(li);
    });
})();