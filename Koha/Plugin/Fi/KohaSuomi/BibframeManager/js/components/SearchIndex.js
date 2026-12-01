const { ref, onMounted } = Vue;

export default {
    name: 'SearchIndex',
    emits: ['edit'],
    setup(props, { emit }) {
        const query = ref('');
        const results = ref([]);
        const loading = ref(false);
        const field = ref('all');
        const dateFrom = ref('');
        const dateTo = ref('');
        const format = ref('');
        const workType = ref('');
        const language = ref('');
        const error = ref(null);
        const rdfModal = ref(false);
        const rdfLoading = ref(false);
        const rdfContent = ref('');
        const rdfBiblio = ref(null);
        const detail = ref(null);
        const triples = ref([]);
        const componentParts = ref([]);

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

        const search = async () => {
            if (!query.value.trim()) return;
            loading.value = true;
            error.value = null;
            try {
                const params = new URLSearchParams();
                params.set('q', query.value);
                if (field.value && field.value !== 'all') params.set('field', field.value);
                if (dateFrom.value) params.set('date_from', dateFrom.value);
                if (dateTo.value) params.set('date_to', dateTo.value);
                if (format.value) params.set('format', format.value);
                if (workType.value) params.set('work_type', workType.value);
                if (language.value) params.set('language', language.value);
                const res = await fetch('/api/v1/contrib/kohasuomi/bibframe/search?' + params.toString());
                if (!res.ok) throw new Error('Search failed');
                const data = await res.json();
                results.value = data.results || [];
            } catch (e) {
                error.value = e.message;
                results.value = [];
            } finally {
                loading.value = false;
            }
        };

        onMounted(() => {
            const q = new URLSearchParams(window.location.search).get('q');
            if (q) {
                query.value = q;
                search();
            }
        });

        const editRecord = (biblioId) => {
            emit('edit', biblioId);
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

        return { query, results, loading, error, search, editRecord, viewRdf, closeRdf, rdfModal, rdfLoading, rdfContent, rdfBiblio, detail, triples, componentParts, parseIdentifiers, field, dateFrom, dateTo, format, workType, language };
    },
    template: `
    <div class="search-index">
        <form @submit.prevent="search" class="mb-3">
            <div class="input-group">
                <input v-model="query" type="text" class="form-control form-control-lg" placeholder="Search title, subject, agent..." :disabled="loading" />
                <button type="submit" class="btn btn-primary btn-lg" :disabled="loading">
                    <i class="fas" :class="loading ? 'fa-spinner fa-spin' : 'fa-search'"></i>
                    {{ loading ? 'Searching...' : 'Search' }}
                </button>
            </div>
        </form>

        <div class="row g-2 mb-3">
            <div class="col-md-2">
                <select v-model="field" class="form-select">
                    <option value="all">All fields</option>
                    <option value="work.label">Title</option>
                    <option value="agent_names">Author/Agent</option>
                    <option value="subject_terms">Subject</option>
                    <option value="manifestation.publisher">Publisher</option>
                    <option value="component_part_titles">Component part</option>
                </select>
            </div>
            <div class="col-md-2">
                <input v-model="dateFrom" type="date" class="form-control" placeholder="From date" />
            </div>
            <div class="col-md-2">
                <input v-model="dateTo" type="date" class="form-control" placeholder="To date" />
            </div>
            <div class="col-md-2">
                <input v-model="format" type="text" class="form-control" placeholder="Format" />
            </div>
            <div class="col-md-2">
                <input v-model="workType" type="text" class="form-control" placeholder="Work type" />
            </div>
            <div class="col-md-2">
                <input v-model="language" type="text" class="form-control" placeholder="Language" />
            </div>
        </div>

        <div v-if="error" class="alert alert-danger">{{ error }}</div>

        <div class="list-group mt-3">
            <div v-for="r in results" :key="r.id" class="list-group-item">
                <div class="d-flex justify-content-between align-items-start">
                    <div>
                        <strong>
                            <a v-if="r.source && r.source.biblio_id" :href="'/cgi-bin/koha/catalogue/detail.pl?biblionumber=' + r.source.biblio_id" target="_blank">{{ r.source && r.source.work ? r.source.work.label : r.id }}</a>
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
                        <div>
                            <small class="text-muted">biblio_id: {{ r.source.biblio_id }}</small>
                        </div>
                    </div>
                    <div class="text-end">
                        <div>
                            <button type="button" class="btn btn-sm btn-success" @click="editRecord(r.source.biblio_id)">
                                <i class="fas fa-edit"></i> Edit in builder
                            </button>
                            <button type="button" class="btn btn-sm btn-info ms-3" @click="viewRdf(r.source.biblio_id, r.source.component_parts)">
                                <i class="fas fa-project-diagram"></i> View linked data
                            </button>
                        </div>
                    </div>
                </div>
                <small class="text-muted">score: {{ r.score }}</small>
            </div>
        </div>
        <p v-if="!loading && results.length === 0 && query" class="text-muted mt-2">No results.</p>

        <!-- Linked data modal -->
        <div v-if="rdfModal" class="modal fade show d-block" tabindex="-1" style="background: rgba(0,0,0,0.5);">
            <div class="modal-dialog modal-lg modal-dialog-scrollable">
                <div class="modal-content">
                    <div class="modal-header">
                        <h5 class="modal-title">Record details — biblio {{ rdfBiblio }}</h5>
                        <button type="button" class="btn-close" @click="closeRdf"></button>
                    </div>
                    <div class="modal-body">
                        <div v-if="rdfLoading" class="text-center py-4">
                            <i class="fas fa-spinner fa-spin"></i> Loading...
                        </div>
                        <div v-else-if="rdfContent" class="alert alert-danger">{{ rdfContent }}</div>
                        <div v-else-if="detail">
                            <h5>
                                <a v-if="rdfBiblio" :href="'/cgi-bin/koha/catalogue/detail.pl?biblionumber=' + rdfBiblio" target="_blank">{{ (detail.work && detail.work.title) || 'Untitled' }}</a>
                                <span v-else>{{ (detail.work && detail.work.title) || 'Untitled' }}</span>
                            </h5>
                            <p v-if="detail.work && detail.work.original_title" class="mb-1"><strong>Original title:</strong> {{ detail.work.original_title }}</p>
                            <p v-if="detail.work && detail.work.language" class="mb-1"><strong>Language:</strong> {{ detail.work.language.replace('http://id.loc.gov/vocabulary/languages/', '').replace('http://id.loc.gov/vocabulary/lan', '') || detail.work.language }}</p>
                            <p v-if="detail.work && detail.work.work_type" class="mb-1"><strong>Work type:</strong> {{ detail.work.work_type }}</p>
                            <p v-if="detail.work && detail.work.subjects && detail.work.subjects.length" class="mb-1"><strong>Subjects:</strong> {{ detail.work.subjects.map(s => s.term).join(', ') }}</p>
                            <p v-if="detail.work && detail.work.uri" class="mb-1"><small class="text-muted">{{ detail.work.uri }}</small></p>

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
                                    <p v-if="inst.uri" class="mb-0"><small class="text-muted">{{ inst.uri }}</small></p>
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
                                            <td><small>{{ t.subject }}</small></td>
                                            <td><small>{{ t.predicate }}</small></td>
                                            <td><small>{{ t.object }}</small></td>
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