const { ref, onMounted, computed } = Vue;

export default {
    name: 'RecordDetail',
    props: {
        biblioId: { type: [String, Number], default: null },
    },
    setup(props, { emit }) {
        const loading = ref(false);
        const error = ref(null);
        const detail = ref(null);
        const triples = ref([]);
        const componentParts = ref([]);
        const standard = ref((window.BIBFRAME_DEFAULT_STANDARD === 'bibframe2') ? 'bibframe2' : 'bffi');

        const isUrl = (v) => typeof v === 'string' && /^https?:\/\//.test(v);

        const parseIdentifiers = (v) => {
            if (v == null) return '';
            if (typeof v === 'string') return v;
            return JSON.stringify(v);
        };

        const fetchTriples = async (bid, std) => {
            try {
                const storeRes = await fetch('/api/v1/contrib/kohasuomi/bibframe/store', {
                    method: 'POST', credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ method: 'biblio_id', biblio_id: bid, format: 'json', standard: std }),
                });
                if (storeRes.ok) {
                    const j = await storeRes.json();
                    triples.value = Array.isArray(j.triples) ? j.triples : [];
                }
            } catch (e) { /* optional */ }
        };

        const load = async (bid) => {
            if (!bid) return;
            loading.value = true;
            error.value = null;
            detail.value = null;
            triples.value = [];
            componentParts.value = [];
            try {
                const res = await fetch('/api/v1/contrib/kohasuomi/bibframe/summary?biblio_id=' + encodeURIComponent(bid), { credentials: 'same-origin' });
                if (!res.ok) throw new Error('Failed to load linked data (' + res.status + ')');
                detail.value = await res.json();
                componentParts.value = (detail.value && detail.value.component_parts) ? detail.value.component_parts : [];
                await fetchTriples(bid, standard.value);
            } catch (e) {
                error.value = e.message || String(e);
            } finally {
                loading.value = false;
            }
        };

        // Re-fetch triples when the standard toggle changes.
        const onStandardChange = () => {
            if (props.biblioId) fetchTriples(props.biblioId, standard.value);
        };

        onMounted(() => { load(props.biblioId); });

        // Reload when biblioId changes.
        // (Vue watch not imported; use a simple watcher via onMounted re-run is enough for URL-driven usage.)

        const title = computed(() => (detail.value && detail.value.work && detail.value.work.title) || 'Untitled');

        const goEdit = () => {
            emit('edit', props.biblioId);
        };
        const goBack = () => { emit('back'); };

        return { loading, error, detail, triples, componentParts, isUrl, parseIdentifiers, title, goEdit, goBack, standard, onStandardChange };
    },
    template: `
        <div class="bf-detail">
            <div class="d-flex justify-content-between align-items-center mb-3">
                <h4 class="mb-0">Record details — biblio {{ biblioId }}</h4>
                <div class="d-flex align-items-center gap-2">
                    <select v-model="standard" @change="onStandardChange" class="form-select form-select-sm" style="width: 12rem;">
                        <option value="bffi">WEMI (4-level)</option>
                        <option value="bibframe2">LoC (3-level)</option>
                    </select>
                    <button v-if="biblioId" type="button" class="btn btn-sm btn-success" @click="goEdit">
                        <i class="fas fa-edit"></i> Edit in builder
                    </button>
                    <button type="button" class="btn btn-sm btn-secondary" @click="goBack">
                        <i class="fas fa-arrow-left"></i> Back
                    </button>
                </div>
            </div>

            <div v-if="loading" class="text-center py-5">
                <i class="fas fa-spinner fa-spin fa-2x"></i>
                <p class="mt-2 text-muted">Loading linked data…</p>
            </div>
            <div v-else-if="error" class="alert alert-danger">{{ error }}</div>
            <div v-else-if="detail">
                <h3>
                    <a v-if="biblioId" :href="'/cgi-bin/koha/catalogue/detail.pl?biblionumber=' + biblioId" target="_blank">{{ title }}</a>
                    <span v-else>{{ title }}</span>
                </h3>
                <p v-if="detail.work && detail.work.original_title" class="mb-1"><strong>Original title:</strong> {{ detail.work.original_title }}</p>
                <p v-if="detail.work && detail.work.language" class="mb-1"><strong>Language:</strong> {{ (detail.work.language + '').replace('http://id.loc.gov/vocabulary/languages/', '').replace('http://id.loc.gov/vocabulary/lan', '') || detail.work.language }}</p>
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

                <div v-if="detail.instances && detail.instances.length" class="mt-3">
                    <h6>Instances</h6>
                    <div v-for="(inst, i) in detail.instances" :key="i" class="border rounded p-2 mb-2">
                        <p v-if="inst.publisher_name" class="mb-1"><strong>Publisher:</strong> {{ inst.publisher_name }}</p>
                        <p v-if="inst.publication_place" class="mb-1"><strong>Place:</strong> {{ inst.publication_place }}</p>
                        <p v-if="inst.publication_date" class="mb-1"><strong>Date:</strong> {{ inst.publication_date }}</p>
                        <p v-if="inst.extent" class="mb-1"><strong>Extent:</strong> {{ inst.extent }}</p>
                        <p v-if="inst.identifiers && inst.identifiers.length" class="mb-1">
                            <strong>Identifiers: </strong>
                            <span v-for="(id, j) in inst.identifiers" :key="j">
                                {{ parseIdentifiers(id.value) }}<span v-if="j < inst.identifiers.length - 1">, </span>
                            </span>
                        </p>
                        <p v-if="inst.uri" class="mb-0"><small class="text-muted"><a v-if="isUrl(inst.uri)" :href="inst.uri" target="_blank" rel="noopener">{{ inst.uri }}</a><span v-else>{{ inst.uri }}</span></small></p>
                    </div>
                </div>

                <div v-if="triples && triples.length" class="mt-3">
                    <h6>All linked triples ({{ triples.length }})</h6>
                    <div class="table-responsive" style="max-height: 400px; overflow-y: auto;">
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
            <div v-else class="text-muted">No stored summary for this record.</div>
        </div>
    `,
};
