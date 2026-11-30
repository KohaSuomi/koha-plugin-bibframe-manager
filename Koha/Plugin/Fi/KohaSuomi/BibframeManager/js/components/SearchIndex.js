const { ref } = Vue;

export default {
    name: 'SearchIndex',
    emits: ['edit'],
    setup(props, { emit }) {
        const query = ref('');
        const results = ref([]);
        const loading = ref(false);
        const error = ref(null);
        const rdfModal = ref(false);
        const rdfLoading = ref(false);
        const rdfContent = ref('');
        const rdfBiblio = ref(null);

        const viewRdf = async (biblioId) => {
            rdfBiblio.value = biblioId;
            rdfModal.value = true;
            rdfLoading.value = true;
            rdfContent.value = '';
            try {
                const res = await fetch('/api/v1/contrib/kohasuomi/bibframe/summary?biblio_id=' + biblioId);
                if (!res.ok) throw new Error('Failed to load linked data');
                const data = await res.json();
                const lines = [];
                const w = data.work || {};
                lines.push('WORK');
                if (w.title) lines.push('  Title: ' + w.title);
                if (w.original_title) lines.push('  Original title: ' + w.original_title);
                if (w.language) lines.push('  Language: ' + w.language);
                if (w.work_type) lines.push('  Work type: ' + w.work_type);
                if (w.uri) lines.push('  URI: ' + w.uri);
                if (w.subjects && w.subjects.length) lines.push('  Subjects: ' + w.subjects.map(s => s.term).join(', '));
                lines.push('');
                lines.push('AGENTS');
                (data.agents || []).forEach(a => {
                    lines.push('  ' + (a.name || '') + (a.role ? ' (' + a.role + ')' : ''));
                });
                lines.push('');
                lines.push('INSTANCES');
                (data.instances || []).forEach(inst => {
                    lines.push('  Publisher: ' + (inst.publisher_name || ''));
                    lines.push('  Place: ' + (inst.publication_place || ''));
                    lines.push('  Date: ' + (inst.publication_date || ''));
                    if (inst.identifiers && inst.identifiers.length) {
                        lines.push('  Identifiers: ' + inst.identifiers.map(i => i.value).join(', '));
                    }
                    if (inst.uri) lines.push('  URI: ' + inst.uri);
                    lines.push('');
                });
                rdfContent.value = lines.join('\\n');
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
                const res = await fetch('/api/v1/contrib/kohasuomi/bibframe/search?q=' + encodeURIComponent(query.value));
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

        const editRecord = (biblioId) => {
            emit('edit', biblioId);
        };

        return { query, results, loading, error, search, editRecord, viewRdf, closeRdf, rdfModal, rdfLoading, rdfContent, rdfBiblio };
    },
    template: `
    <div class="search-index">
        <form @submit.prevent="search" class="mb-3">
            <div class="input-group">
                <input v-model="query" type="text" class="form-control" placeholder="Search title, subject, agent..." :disabled="loading" />
                <button type="submit" class="btn btn-primary" :disabled="loading">
                    <i class="fas" :class="loading ? 'fa-spinner fa-spin' : 'fa-search'"></i>
                    {{ loading ? 'Searching...' : 'Search' }}
                </button>
            </div>
        </form>

        <div v-if="error" class="alert alert-danger">{{ error }}</div>

        <div class="list-group">
            <div v-for="r in results" :key="r.id" class="list-group-item">
                <div class="d-flex justify-content-between align-items-start">
                    <div>
                        <strong>{{ r.source && r.source.work ? r.source.work.label : r.id }}</strong>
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
                                <i class="fas fa-puzzle-piece"></i>
                                {{ cp.component_title || cp.host_title || '' }}
                                <span v-if="cp.host_title && cp.component_title"> (host: {{ cp.host_title }})</span>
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
                            <a :href="'/cgi-bin/koha/catalogue/detail.pl?biblionumber=' + r.source.biblio_id"
                               target="_blank" class="btn btn-sm btn-outline-secondary me-2">
                                <i class="fas fa-eye"></i> View record
                            </a>
                            <button type="button" class="btn btn-sm btn-outline-primary" @click="editRecord(r.source.biblio_id)">
                                <i class="fas fa-edit"></i> Edit in builder
                            </button>
                            <button type="button" class="btn btn-sm btn-outline-info ms-2" @click="viewRdf(r.source.biblio_id)">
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
                        <pre v-else class="mb-0" style="white-space: pre-wrap;">{{ rdfContent }}</pre>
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