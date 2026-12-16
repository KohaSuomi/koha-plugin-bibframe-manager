const { ref, onMounted, onUnmounted, computed } = Vue;

export default {
    name: 'SearchIndex',
    props: {
        canEdit: {
            type: Boolean,
            default: false
        }
    },
    emits: ['edit', 'detail'],
    setup(props, { emit }) {
        const query = ref('');
        const results = ref([]);
        const facets = ref({});
        const loading = ref(false);
        const offset = ref(0);
        const total = ref(0);
        const loadingMore = ref(false);
        const pageSize = 20;
        const sentinel = ref(null);
        const searchInput = ref(null);
        let observer = null;
        const selectedIndex = ref(-1);

        const scrollHighlightedIntoView = () => {
            Vue.nextTick(() => {
                const el = document.querySelector('.bf-results .list-group-item.bf-result-active');
                if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            });
        };

        const onKeydown = (e) => {
            if (!results.value.length || rdfModal.value) return;
            const tag = document.activeElement && document.activeElement.tagName
                ? document.activeElement.tagName.toLowerCase() : '';
            if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (selectedIndex.value < 0) selectedIndex.value = 0;
                else selectedIndex.value = Math.min(results.value.length - 1, selectedIndex.value + 1);
                scrollHighlightedIntoView();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (selectedIndex.value <= 0) {
                    selectedIndex.value = -1;
                    if (searchInput.value) searchInput.value.focus();
                } else {
                    selectedIndex.value = selectedIndex.value - 1;
                    scrollHighlightedIntoView();
                }
            } else if (e.key === 'Enter' && selectedIndex.value >= 0) {
                e.preventDefault();
                const r = results.value[selectedIndex.value];
                const bid = r && r.source && r.source.biblio_id;
                if (bid) window.open('/cgi-bin/koha/catalogue/detail.pl?biblionumber=' + bid, '_blank');
            }
        };
        const field = ref('all');
        const dateFrom = ref('');
        const dateTo = ref('');
        const format = ref([]);
        const workType = ref([]);
        const language = ref([]);
        const sort = ref('relevance');

        const clearFilters = () => {
            field.value = 'all';
            dateFrom.value = '';
            dateTo.value = '';
            format.value = [];
            workType.value = [];
            language.value = [];
            sort.value = 'relevance';
        };

        const applyFilters = () => {
            search();
            if (window.bootstrap) {
                const toggle = document.getElementById('bibframe-filter-toggle');
                if (toggle) window.bootstrap.Dropdown.getOrCreateInstance(toggle).hide();
            }
        };

        const searchHistory = ref([]);
        try {
            const stored = JSON.parse(localStorage.getItem('bibframe_search_history') || '[]');
            searchHistory.value = Array.isArray(stored) ? stored : [];
        } catch (e) {
            searchHistory.value = [];
        }

        const showHistory = ref(false);
        const historyIndex = ref(-1);

        const rememberSearch = (term) => {
            const value = term.trim();
            if (!value) return;
            searchHistory.value = [
                value,
                ...searchHistory.value.filter(q => q.toLowerCase() !== value.toLowerCase())
            ].slice(0, 20);
            localStorage.setItem('bibframe_search_history', JSON.stringify(searchHistory.value));
        };

        const matchingHistory = computed(() => {
            const term = query.value.trim().toLowerCase();
            if (!term) return [];
            return searchHistory.value
                .filter(q => q.toLowerCase().includes(term))
                .slice(0, 8);
        });

        const onQueryInput = () => {
            showHistory.value = query.value.trim().length > 0;
            historyIndex.value = -1;
        };

        const onQueryKeydown = (e) => {
            const items = matchingHistory.value || [];
            if (e.key === 'ArrowDown') {
                if (!items.length) return;
                e.preventDefault();
                showHistory.value = true;
                historyIndex.value = historyIndex.value < items.length - 1 ? historyIndex.value + 1 : 0;
            } else if (e.key === 'ArrowUp') {
                if (!items.length) return;
                e.preventDefault();
                showHistory.value = true;
                historyIndex.value = historyIndex.value > 0 ? historyIndex.value - 1 : items.length - 1;
            } else if (e.key === 'Enter') {
                if (showHistory.value && historyIndex.value >= 0 && items[historyIndex.value]) {
                    e.preventDefault();
                    pickSearch(items[historyIndex.value]);
                }
            } else if (e.key === 'Escape') {
                showHistory.value = false;
                historyIndex.value = -1;
            }
        };

        const hideHistory = () => {
            showHistory.value = false;
            historyIndex.value = -1;
        };

        const pickSearch = (term) => {
            query.value = term;
            showHistory.value = false;
            historyIndex.value = -1;
            search();
        };

        const activeFilterChips = computed(() => {
            const chips = [];
            if (field.value && field.value !== 'all') chips.push('Field: ' + field.value);
            if (dateFrom.value) chips.push('From: ' + dateFrom.value);
            if (dateTo.value) chips.push('To: ' + dateTo.value);
            format.value.forEach(v => chips.push('Format: ' + v));
            workType.value.forEach(v => chips.push('Type: ' + v));
            language.value.forEach(v => chips.push('Lang: ' + v));
            return chips;
        });
        const error = ref(null);
        const rdfModal = ref(false);
        const rdfLoading = ref(false);
        const rdfContent = ref('');
        const rdfBiblio = ref(null);
        const detail = ref(null);
        const triples = ref([]);
        const componentParts = ref([]);
        const itemsExpanded = ref({});

        const viewRdf = async (biblioId, parts = []) => {
            rdfBiblio.value = biblioId;
            rdfModal.value = true;
            rdfLoading.value = true;
            rdfContent.value = '';
            detail.value = null;
            triples.value = [];
            componentParts.value = parts || [];
            try {
                const [summaryRes, storeRes] = await Promise.all([
                    fetch('/api/v1/contrib/kohasuomi/bibframe/summary?biblio_id=' + biblioId),
                    fetch('/api/v1/contrib/kohasuomi/bibframe/store', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                        body: JSON.stringify({ method: 'biblio_id', biblio_id: biblioId, format: 'json', standard: 'bibframe2' })
                    })
                ]);
                if (!summaryRes.ok) throw new Error('Failed to load linked data');
                detail.value = await summaryRes.json();
                if (storeRes.ok) {
                    const storeData = await storeRes.json();
                    triples.value = storeData.triples || [];
                }
            } catch (e) {
                rdfContent.value = 'Error: ' + e.message;
            } finally {
                rdfLoading.value = false;
            }
        };

        const closeRdf = () => {
            rdfModal.value = false;
        };

        const buildParams = (off) => {
            const params = new URLSearchParams();
            params.set('q', query.value);
            if (field.value && field.value !== 'all') params.set('field', field.value);
            if (dateFrom.value) params.set('date_from', dateFrom.value);
            if (dateTo.value) params.set('date_to', dateTo.value);
            if (format.value.length) params.set('format', format.value.join(','));
            if (workType.value.length) params.set('work_type', workType.value.join(','));
            if (language.value.length) params.set('language', language.value.join(','));
            if (sort.value && sort.value !== 'relevance') params.set('sort', sort.value);
            params.set('size', pageSize);
            params.set('offset', off);
            return params;
        };

        const search = async () => {
            if (!query.value.trim()) return;
            rememberSearch(query.value);
            showHistory.value = false;
            loading.value = true;
            error.value = null;
            offset.value = 0;
            total.value = 0;
            results.value = [];
            try {
                const params = buildParams(0);
                const res = await fetch('/api/v1/contrib/kohasuomi/bibframe/search?' + params.toString());
                if (!res.ok) throw new Error('Search failed');
                const data = await res.json();
                results.value = data.results || [];
                facets.value = data.facets || {};
                total.value = (typeof data.total === 'number') ? data.total : results.value.length;
                offset.value = results.value.length;
                selectedIndex.value = results.value.length ? 0 : -1;
                if (results.value.length < total.value && sentinel.value) {
                    const rect = sentinel.value.getBoundingClientRect();
                    if (rect.top < window.innerHeight + 300) loadMore();
                }
            } catch (e) {
                error.value = e.message;
                results.value = [];
            } finally {
                loading.value = false;
            }
        };

        const loadMore = async () => {
            if (loading.value || loadingMore.value) return;
            if (!query.value.trim()) return;
            if (results.value.length >= total.value && total.value > 0) return;
            loadingMore.value = true;
            error.value = null;
            try {
                const params = buildParams(offset.value);
                const res = await fetch('/api/v1/contrib/kohasuomi/bibframe/search?' + params.toString());
                if (!res.ok) throw new Error('Search failed');
                const data = await res.json();
                results.value = results.value.concat(data.results || []);
                offset.value = results.value.length;
                if (typeof data.total === 'number') total.value = data.total;
                if (results.value.length < total.value && sentinel.value) {
                    const rect = sentinel.value.getBoundingClientRect();
                    if (rect.top < window.innerHeight + 300) loadMore();
                }
            } catch (e) {
                error.value = e.message;
            } finally {
                loadingMore.value = false;
            }
        };

        onMounted(() => {
            const q = new URLSearchParams(window.location.search).get('q');
            if (q) {
                query.value = q;
                search();
            }
            Vue.nextTick(() => {
                if (!sentinel.value || !('IntersectionObserver' in window)) return;
                observer = new IntersectionObserver((entries) => {
                    if (entries[0] && entries[0].isIntersecting) {
                        loadMore();
                    }
                }, { rootMargin: '300px' });
                observer.observe(sentinel.value);
            });
            window.addEventListener('keydown', onKeydown);
        });

        onUnmounted(() => {
            window.removeEventListener('keydown', onKeydown);
            if (observer) observer.disconnect();
        });

        const editRecord = (biblioId) => {
            emit('edit', biblioId);
        };

        const viewDetail = (biblioId) => {
            emit('detail', biblioId);
        };

        const parseIdentifiers = (value) => {
            if (!value) return '';
            try {
                const arr = JSON.parse(value);
                return arr.map(x => x.value).filter(Boolean).join(', ');
            } catch (e) {
                return value;
            }
        };

        const itemsKey = (r) => (r && (r.id || (r.source && r.source.biblio_id))) || '';

        const isItemsExpanded = (r) => !!itemsExpanded.value[itemsKey(r)];

        const toggleItems = (r) => {
            const key = itemsKey(r);
            itemsExpanded.value = { ...itemsExpanded.value, [key]: !itemsExpanded.value[key] };
        };

        const itemStatusLabel = (it) => {
            const av = it && it.availability;
            if (!av) return '';
            if (av.available) return 'Available';
            const un = av.unavailabilities || {};
            const keys = Object.keys(un);
            if (!keys.length) return 'Unavailable';
            const key = keys[0];
            const reason = String(key).split('::').pop();
            const map = {
                CheckedOut: 'Checked out',
                Held: 'On hold',
                Transfer: 'In transit',
                Lost: 'Lost',
                Damaged: 'Damaged',
                NotForLoan: 'Not for loan',
                Withdrawn: 'Withdrawn',
                Restricted: 'Restricted',
                Recalled: 'Recalled'
            };
            let label = map[reason] || reason;
            const info = un[key] || {};
            if (info.due_date) label += ' (due ' + String(info.due_date).substring(0, 10) + ')';
            return label;
        };

        const isUrl = (v) => typeof v === 'string' && /^https?:\/\//i.test(v.trim());

        return { query, results, facets, loading, loadingMore, error, total, search, loadMore, editRecord, viewDetail, viewRdf, closeRdf, rdfModal, rdfLoading, rdfContent, rdfBiblio, detail, triples, componentParts, parseIdentifiers, itemStatusLabel, isItemsExpanded, toggleItems, field, dateFrom, dateTo, format, workType, language, sort, clearFilters, applyFilters, activeFilterChips, matchingHistory, showHistory, onQueryInput, onQueryKeydown, hideHistory, pickSearch, isUrl, sentinel, searchInput, selectedIndex, historyIndex };
    },
    template: `
    <div class="search-index">
        <form @submit.prevent="search" class="mb-3 bf-searchbar">
            <div class="row g-2 align-items-center">
                <div class="col-12">
                    <div class="input-group position-relative">
                        <div class="dropdown">
                            <button type="button"
                                    class="btn btn-secondary btn-lg"
                                    id="bibframe-filter-toggle"
                                    data-bs-toggle="dropdown"
                                    data-bs-auto-close="outside"
                                    aria-expanded="false"
                                    :aria-label="activeFilterChips.length ? 'Search filters (' + activeFilterChips.length + ' active)' : 'Search filters'"
                                    title="Search filters">
                                <span aria-hidden="true" style="font-size: 1.25rem; line-height: 1;">+</span>
                                <span v-if="activeFilterChips.length" class="badge bg-success ms-1">{{ activeFilterChips.length }}</span>
                            </button>
                            <div class="dropdown-menu dropdown-menu-start p-3 shadow" style="min-width: 440px; max-height: 75vh; overflow-y: auto;" aria-labelledby="bibframe-filter-toggle">
                                <div class="fw-bold small mb-2">Search filters</div>

                                <div class="mb-2">
                                    <label class="form-label small mb-0" for="bibframe-field">Field</label>
                                    <select id="bibframe-field" v-model="field" class="form-select form-select-sm">
                                        <option value="all">All fields</option>
                                        <option value="work.label">Title</option>
                                        <option value="agent_names">Author/Agent</option>
                                        <option value="subject_terms">Subject</option>
                                        <option value="manifestation.publisher">Publisher</option>
                                        <option value="component_part_titles">Component part</option>
                                    </select>
                                </div>

                                <div class="row g-2 mb-2">
                                    <div class="col-6">
                                        <label class="form-label small mb-0" for="bibframe-date-from">From date</label>
                                        <input id="bibframe-date-from" v-model="dateFrom" type="date" class="form-control form-control-sm" />
                                    </div>
                                    <div class="col-6">
                                        <label class="form-label small mb-0" for="bibframe-date-to">To date</label>
                                        <input id="bibframe-date-to" v-model="dateTo" type="date" class="form-control form-control-sm" />
                                    </div>
                                </div>

                                <div class="mb-2">
                                    <label class="form-label small mb-0" for="bibframe-sort">Sort</label>
                                    <select id="bibframe-sort" v-model="sort" class="form-select form-select-sm">
                                        <option value="relevance">Relevance</option>
                                        <option value="date_desc">Newest first</option>
                                        <option value="date_asc">Oldest first</option>
                                        <option value="title">Title A-Z</option>
                                    </select>
                                </div>

                                <div v-if="facets.formats && facets.formats.length || facets.work_types && facets.work_types.length || facets.languages && facets.languages.length">
                                    <div class="dropdown-divider"></div>
                                    <div v-if="facets.formats && facets.formats.length" class="mb-2">
                                        <div class="fw-bold small mb-1">Format</div>
                                        <div class="form-check" v-for="b in facets.formats" :key="'fmt-' + b.key">
                                            <input class="form-check-input" type="checkbox" :value="b.key" v-model="format" :id="'fmt-' + b.key" />
                                            <label class="form-check-label small" :for="'fmt-' + b.key">{{ b.key }} ({{ b.count }})</label>
                                        </div>
                                    </div>
                                    <div v-if="facets.work_types && facets.work_types.length" class="mb-2">
                                        <div class="fw-bold small mb-1">Work type</div>
                                        <div class="form-check" v-for="b in facets.work_types" :key="'wt-' + b.key">
                                            <input class="form-check-input" type="checkbox" :value="b.key" v-model="workType" :id="'wt-' + b.key" />
                                            <label class="form-check-label small" :for="'wt-' + b.key">{{ b.key }} ({{ b.count }})</label>
                                        </div>
                                    </div>
                                    <div v-if="facets.languages && facets.languages.length">
                                        <div class="fw-bold small mb-1">Language</div>
                                        <div class="form-check" v-for="b in facets.languages" :key="'lang-' + b.key">
                                            <input class="form-check-input" type="checkbox" :value="b.key" v-model="language" :id="'lang-' + b.key" />
                                            <label class="form-check-label small" :for="'lang-' + b.key">{{ b.key }} ({{ b.count }})</label>
                                        </div>
                                    </div>
                                </div>

                                <div class="dropdown-divider"></div>
                                <div class="d-flex justify-content-between gap-2">
                                    <button type="button" class="btn btn-outline-secondary btn-sm" @click="clearFilters">Clear</button>
                                    <button type="button" class="btn btn-primary btn-sm" @click="applyFilters">Apply</button>
                                </div>
                            </div>
                        </div>
                        <input ref="searchInput" v-model="query" type="text" class="form-control form-control-lg" placeholder="Search title, subject, agent..." title="Use * as a wildcard, for example cya*" :disabled="loading" autocomplete="off" @input="onQueryInput" @focus="onQueryInput" @blur="hideHistory" @keydown="onQueryKeydown" />
                        <button type="submit" class="btn btn-primary btn-lg" :disabled="loading">
                            <i class="fas" :class="loading ? 'fa-spinner fa-spin' : 'fa-search'"></i>
                            {{ loading ? 'Searching...' : 'Search' }}
                        </button>
                        <div v-if="showHistory && matchingHistory.length" class="dropdown-menu show w-100 shadow" style="top: 100%; left: 0; margin-top: 2px; max-height: 280px; overflow-y: auto;">
                            <button type="button" class="dropdown-item" :class="{ active: historyIndex === i }" v-for="(h, i) in matchingHistory" :key="h" @mousedown.prevent @click="pickSearch(h)" @mouseenter="historyIndex = i">
                                {{ h }}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </form>

        <div v-if="error" class="alert alert-danger mt-3">{{ error }}</div>

        <div v-if="loading" class="text-center mt-3">
            <i class="fas fa-spinner fa-spin fa-2x"></i>
        </div>

        <div class="list-group bf-results mt-3">
            <div v-for="(r, index) in results" :key="r.id" class="list-group-item" :class="{ 'bf-result-active': selectedIndex === index }">
                <div class="d-flex justify-content-between align-items-start">
                    <div class="d-flex align-items-start gap-3">
                        <img v-if="r.source && r.source.cover_image_url" :src="r.source.cover_image_url" alt="Cover image" class="bf-cover" @error="$event.target.style.display='none'" />
                        <div>
                            <strong>
                            <a v-if="r.source && r.source.biblio_id" href="#" @click.prevent="viewDetail(r.source.biblio_id)">{{ r.source && r.source.work ? r.source.work.label : r.id }}</a>
                            <a v-if="r.source && r.source.biblio_id" :href="'/cgi-bin/koha/catalogue/detail.pl?biblionumber=' + r.source.biblio_id" target="_blank" class="ms-2 small text-muted" title="Open in Koha catalogue">
                                <i class="fas fa-external-link-alt"></i>
                            </a>
                            <span v-else>{{ r.source && r.source.work ? r.source.work.label : r.id }}</span>
                        </strong>
                        <div v-if="r.source && r.source.agents && r.source.agents.length">
                            <small class="text-muted">
                                <i class="fas fa-user"></i>
                                {{ (r.source.agents || []).map(a => a.name + (a.role ? ' (' + a.role + ')' : '')).join(', ') }}
                            </small>
                        </div>
                        <div v-if="r.source && r.source.manifestation">
                            <small class="text-muted">
                                <i class="fas fa-building"></i>
                                {{ r.source.manifestation.publisher || '' }}
                                <span v-if="r.source.manifestation.date"> — {{ r.source.manifestation.date }}</span>
                                <span v-if="r.source.manifestation.formats && r.source.manifestation.formats.length">
                                    ({{ r.source.manifestation.formats.join(', ') }})
                                </span>
                            </small>
                        </div>
                        <div v-if="r.source && r.source.work && r.source.work.subjects && r.source.work.subjects.length">
                            <small class="text-muted">
                                <i class="fas fa-tags"></i>
                                {{ (r.source.work.subjects || []).map(s => s.term).join(', ') }}
                            </small>
                        </div>
                        <div v-if="r.source && r.source.component_parts && r.source.component_parts.length">
                            <small class="text-muted" v-for="(cp, i) in r.source.component_parts" :key="i">
                                <i class="fas fa-puzzle-piece"></i>&nbsp;
                                <a v-if="cp.component_biblio_id" :href="'/cgi-bin/koha/catalogue/detail.pl?biblionumber=' + cp.component_biblio_id" target="_blank">{{ cp.component_title || cp.host_title || '' }}</a>
                                <span v-else>{{ cp.component_title || cp.host_title || '' }}</span>
                                <span v-if="cp.host_title && cp.component_title">
                                    (host:
                                    <a v-if="cp.host_biblio_id" :href="'/cgi-bin/koha/catalogue/detail.pl?biblionumber=' + cp.host_biblio_id" target="_blank">{{ cp.host_title }}</a>
                                    <span v-else>{{ cp.host_title }}</span>
                                    )
                                </span>
                                <span v-if="cp.host_issn"> (ISSN {{ cp.host_issn }})</span>
                                <span v-if="cp.volume"> — {{ cp.volume }}</span>
                                <br v-if="i < r.source.component_parts.length - 1" />
                            </small>
                        </div>
                        <div v-if="r.source && ((r.source.items && r.source.items.length) || (r.source.item_availabilities && r.source.item_availabilities.length))" class="mt-2">
                            <div class="fw-bold small mb-1" style="cursor: pointer;" tabindex="0" role="button" @click="toggleItems(r)" @keydown.enter.prevent="toggleItems(r)" @keydown.space.prevent="toggleItems(r)">
                                <i class="fas me-1" :class="isItemsExpanded(r) ? 'fa-chevron-down' : 'fa-chevron-right'"></i>
                                <i class="fas fa-barcode"></i> Items ({{ (r.source.items || r.source.item_availabilities || []).length }}): {{ (r.source.items || r.source.item_availabilities || []).filter(it => it.availability && it.availability.available).length }} available, {{ (r.source.items || r.source.item_availabilities || []).filter(it => !(it.availability && it.availability.available)).length }} unavailable
                            </div>
                            <div v-if="isItemsExpanded(r)" class="d-flex flex-column gap-1">
                                <div v-for="(it, i) in (r.source.items || r.source.item_availabilities || [])" :key="i" class="d-flex align-items-center gap-2">
                                    <i class="fas" :class="it.availability && it.availability.available ? 'fa-check-circle text-success' : 'fa-times-circle text-danger'" :title="itemStatusLabel(it)"></i>
                                    <a :href="'/cgi-bin/koha/catalogue/moredetail.pl?biblionumber=' + r.source.biblio_id + '&itemnumber=' + it.item_id"
                                       target="_blank">
                                        {{ it.external_id || it.item_id }}
                                    </a>
                                    <small class="text-muted">{{ itemStatusLabel(it) }}</small>
                                </div>
                            </div>
                        </div>
                        <div v-else-if="r.source && r.source.items_total === 0" class="mt-2">
                            <small class="text-muted"><i class="fas fa-barcode"></i> No items</small>
                        </div>

                        </div>
                    </div>
                    <div class="text-end">
                        <div class="d-flex gap-2 justify-content-end">
                            <button v-if="canEdit" type="button" class="btn btn-sm btn-success" @click="editRecord(r.source.biblio_id)">
                                <i class="fas fa-edit"></i> Edit in builder
                            </button>
                            <button type="button" class="btn btn-sm btn-info" @click="viewRdf(r.source.biblio_id, r.source.component_parts)">
                                <i class="fas fa-project-diagram"></i> View linked data
                            </button>
                            <button type="button" class="btn btn-sm btn-outline-primary" @click="viewDetail(r.source.biblio_id)">
                                <i class="fas fa-file-alt"></i> View details
                            </button>
                        </div>
                    </div>
                </div>
                <small class="text-muted">score: {{ r.score }}</small>
            </div>
        </div>
        <p v-if="!loading && results.length === 0 && query" class="text-muted mt-2">No results.</p>

        <p v-if="results.length" class="text-muted small mb-2">
            <i class="fas fa-keyboard"></i> Use ↑/↓ to move between results, Enter to open.
        </p>

        <div class="text-center mt-3" v-if="results.length > 0 && results.length < total">
            <button class="btn btn-outline-secondary" @click="loadMore" :disabled="loadingMore">
                <i class="fas fa-chevron-down"></i> Load more
            </button>
        </div>
        <div ref="sentinel" class="text-center py-2">
            <i v-if="loadingMore && results.length < total" class="fas fa-spinner fa-spin text-muted"></i>
        </div>

        <!-- Linked data modal -->
        <div v-if="rdfModal" class="modal fade show d-block" tabindex="-1" style="background: rgba(0,0,0,0.5);">
            <div class="modal-dialog modal-xl modal-dialog-scrollable modal-dialog-centered bibframe-record-modal">
                <div class="modal-content">
                    <div class="modal-header">
                        <h4 class="modal-title">Record details — biblio {{ rdfBiblio }}</h4>
                        <button type="button" class="btn-close" @click="closeRdf"></button>
                    </div>
                    <div class="modal-body">
                        <div v-if="rdfLoading" class="text-center py-4">
                            <i class="fas fa-spinner fa-spin"></i> Loading...
                        </div>
                        <div v-else-if="rdfContent" class="alert alert-danger">{{ rdfContent }}</div>
                        <div v-else-if="detail">
                            <h3>
                                <a v-if="rdfBiblio" :href="'/cgi-bin/koha/catalogue/detail.pl?biblionumber=' + rdfBiblio" target="_blank">{{ (detail.work && detail.work.title) || 'Untitled' }}</a>
                                <span v-else>{{ (detail.work && detail.work.title) || 'Untitled' }}</span>
                            </h3>
                            <p v-if="detail.work && detail.work.original_title" class="mb-1"><strong>Original title:</strong> {{ detail.work.original_title }}</p>
                            <p v-if="detail.work && detail.work.language" class="mb-1"><strong>Language:</strong> {{ detail.work.language.replace('http://id.loc.gov/vocabulary/languages/', '').replace('http://id.loc.gov/vocabulary/lan', '') || detail.work.language }}</p>
                            <p v-if="detail.work && detail.work.work_type" class="mb-1"><strong>Work type:</strong> {{ detail.work.work_type }}</p>
                            <p v-if="detail.work && detail.work.subjects && detail.work.subjects.length" class="mb-1"><strong>Subjects:</strong> {{ detail.work.subjects.map(s => s.term).join(', ') }}</p>
                            <p v-if="detail.work && detail.work.uri" class="mb-1"><small class="text-muted"><a v-if="isUrl(detail.work.uri)" :href="detail.work.uri" target="_blank" rel="noopener">{{ detail.work.uri }}</a><span v-else>{{ detail.work.uri }}</span></small></p>

                            <div v-if="detail.agents && detail.agents.length" class="mt-3">
                                <h6>Agents</h6>
                                <ul class="mb-0">
                                    <li v-for="a in detail.agents" :key="a.id || a.name">
                                        {{ a.name }}<span v-if="a.role"> ({{ a.role }})</span>
                                    </li>
                                </ul>
                            </div>

                            <div v-if="detail.instances && detail.instances.length" class="mt-3">
                                <h6>Instances</h6>
                                <div v-for="(inst, i) in detail.instances" :key="i" class="border rounded p-2 mb-2">
                                    <p v-if="inst.publisher_name" class="mb-1"><strong>Publisher:</strong> {{ inst.publisher_name }}</p>
                                    <p v-if="inst.publication_place" class="mb-1"><strong>Place:</strong> {{ inst.publication_place }}</p>
                                    <p v-if="inst.publication_date" class="mb-1"><strong>Date:</strong> {{ inst.publication_date }}</p>
                                    <p v-if="inst.identifiers && inst.identifiers.length" class="mb-1">
                                        <strong>Identifiers:</strong>
                                        <span v-for="(id, j) in inst.identifiers" :key="j">
                                            {{ parseIdentifiers(id.value) }}<span v-if="j < inst.identifiers.length - 1">, </span>
                                        </span>
                                    </p>
                                    <p v-if="inst.uri" class="mb-0"><small class="text-muted"><a v-if="isUrl(inst.uri)" :href="inst.uri" target="_blank" rel="noopener">{{ inst.uri }}</a><span v-else>{{ inst.uri }}</span></small></p>
                                </div>
                            </div>
                        </div>

                        <div v-if="componentParts && componentParts.length" class="mt-3">
                            <h6>Component parts ({{ componentParts.length }})</h6>
                            <ol class="mb-0">
                                <li v-for="(cp, i) in componentParts" :key="i">
                                    <a v-if="cp.component_biblio_id" :href="'/cgi-bin/koha/catalogue/detail.pl?biblionumber=' + cp.component_biblio_id" target="_blank">{{ cp.component_title || cp.host_title || 'Part' }}</a>
                                    <span v-else>{{ cp.component_title || cp.host_title || 'Part' }}</span>
                                    <span v-if="cp.host_title && cp.component_title">
                                        (host:
                                        <a v-if="cp.host_biblio_id" :href="'/cgi-bin/koha/catalogue/detail.pl?biblionumber=' + cp.host_biblio_id" target="_blank">{{ cp.host_title }}</a>
                                        <span v-else>{{ cp.host_title }}</span>
                                        )
                                    </span>
                                    <span v-if="cp.host_issn"> — ISSN {{ cp.host_issn }}</span>
                                    <span v-if="cp.volume"> — {{ cp.volume }}</span>
                                </li>
                            </ol>
                        </div>

                        <div v-if="triples && triples.length" class="mt-3">
                            <h6>All linked triples ({{ triples.length }})</h6>
                            <div class="table-responsive" style="max-height: 300px; overflow-y: auto;">
                                <table class="table table-sm table-striped mb-0">
                                    <thead>
                                        <tr><th>Subject</th><th>Predicate</th><th>Object</th></tr>
                                    </thead>
                                    <tbody>
                                        <tr v-for="(t, i) in triples" :key="i">
                                            <td><small><a v-if="isUrl(t.subject)" :href="t.subject" target="_blank" rel="noopener">{{ t.subject }}</a><span v-else>{{ t.subject }}</span></small></td>
                                            <td><small><a v-if="isUrl(t.predicate)" :href="t.predicate" target="_blank" rel="noopener">{{ t.predicate }}</a><span v-else>{{ t.predicate }}</span></small></td>
                                            <td><small><a v-if="isUrl(t.object)" :href="t.object" target="_blank" rel="noopener">{{ t.object }}</a><span v-else>{{ t.object }}</span></small></td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" @click="closeRdf">Close</button>
                    </div>
                </div>
            </div>
        </div>
    </div>
    `
};