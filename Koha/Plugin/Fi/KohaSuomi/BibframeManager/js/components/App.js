// Main App Component
const { onMounted, ref, watch, computed } = Vue;
import { useBibframeStore } from '../store/index.js';
import { useEntityHelpers, useFileOperations } from '../composables/utils.js';
import PropertySuggestions from './PropertySuggestions.js';
import EntityNode from './EntityNode.js';
import OutputViewer from './OutputViewer.js';
import MatchCandidates from './MatchCandidates.js';
import SearchIndex from './SearchIndex.js';
import RecordDetail from './RecordDetail.js';

export default {
    name: 'BibframeApp',
    components: {
        PropertySuggestions,
        EntityNode,
        OutputViewer,
        MatchCandidates,
        SearchIndex,
        RecordDetail
    },
    setup() {
        const store = useBibframeStore();
        const { getEntityIcon } = useEntityHelpers();
        const activeTab = ref('search');
        const detailBiblio = ref(null);
        const canEditCatalogue = !!window.BIBFRAME_CAN_EDIT_CATALOGUE;
    const candTable = ref(null);
    const candDt = ref(null);
    const candStatus = ref('pending');
    const candFilter = ref('');
    const selected = ref({});
    const selectedCount = computed(() => Object.keys(selected.value).length);

        const handleEdit = async (biblioId) => {
            activeTab.value = 'builder';
            await store.convertRecord(biblioId);
        };

        const viewDetail = (biblioId) => {
            detailBiblio.value = biblioId;
            activeTab.value = 'detail';
        };

        const onTabEnter = () => {
            const btn = document.activeElement;
            if (btn && btn.classList && btn.classList.contains('nav-link')) {
                btn.click();
            }
        };

        const initCandDt = () => {
            if (candDt.value) return;
            Vue.nextTick(() => {
                if (!candTable.value || candDt.value) return;
                var DT = window.dataTablesDefaults || {};
                candDt.value = $(candTable.value).DataTable(Object.assign({}, DT, {
                    serverSide: true,
                    processing: true,
                    searching: false,
                    ajax: function (data, callback) {
                        var params = new URLSearchParams();
                        params.set('status', candStatus.value);
                        params.set('limit', data.length);
                        params.set('offset', data.start);
                        if (candFilter.value) params.set('q', candFilter.value);
                        fetch('/api/v1/contrib/kohasuomi/bibframe/match_candidates?' + params.toString(), { credentials: 'same-origin' })
                            .then(function (r) { return r.json(); })
                            .then(function (j) { callback({ draw: data.draw, recordsTotal: j.total || 0, recordsFiltered: j.total || 0, data: j.candidates || [] }); })
                            .catch(function () { callback({ draw: data.draw, recordsTotal: 0, recordsFiltered: 0, data: [] }); });
                    },
                    columns: [
                        { data: 'id', orderable: false, render: function (d, t, row) {
                            if (row.status !== 'pending') return '';
                            var checked = selected.value[d] ? 'checked' : '';
                            return '<input type="checkbox" class="cand-row-select" data-id="' + d + '" ' + checked + ' />';
                        } },
                        { data: 'id' },
                        { data: 'match_tier', render: function (d) { var cls = d >= 9 ? 'bg-dark' : (d >= 7 ? 'bg-warning text-dark' : 'bg-success'); var tip = 'Tier ' + d + ': ' + ({1:'shared identifier + same creator',2:'same uniform title + same creator',3:'identical title, same language',4:'near-identical title, same language',6:'translation link',7:'cross-language match (review)',8:'missing creator/title (review)',11:'date conflict (review)',12:'creator not corroborated (review)',13:'free translation (linked)'}[d] || 'auto-accepted'); return '<span class="badge ' + cls + '" title="' + tip + '">' + d + '</span>'; } },
                        { data: 'relationship_type', render: function (d) { var map = { translation:'bg-info text-dark', edition:'bg-primary', freetranslation:'bg-warning text-dark', adaptation:'bg-dark', unknown:'bg-secondary' }; var cls = map[d] || 'bg-secondary'; return '<span class="badge ' + cls + '">' + (d || '') + '</span>'; } },
                        { data: 'status', render: function (d) { var map = { pending:'bg-warning text-dark', accepted:'bg-success', rejected:'bg-danger', skipped:'bg-secondary', reverted:'bg-info text-dark' }; var cls = map[d] || 'bg-secondary'; return '<span class="badge ' + cls + '">' + d + '</span>'; } },
                        { data: null, render: function (d, t, row) { return row.reviewer_name || row.reviewed_by || '—'; } },
                        { data: null, width: '400px', className: 'cand-work-col', render: function (d, t, row) {
                            var label = row.label_a || '';
                            var m = (row.uri_a || '').match(/bibframe\/(\d+)/);
                            if (m) return '<a href="/cgi-bin/koha/catalogue/detail.pl?biblionumber=' + m[1] + '" target="_blank">' + label + '</a>';
                            return label;
                        } },
                        { data: null, width: '400px', className: 'cand-work-col', render: function (d, t, row) {
                            var label = row.label_b || '';
                            var m = (row.uri_b || '').match(/bibframe\/(\d+)/);
                            if (m) return '<a href="/cgi-bin/koha/catalogue/detail.pl?biblionumber=' + m[1] + '" target="_blank">' + label + '</a>';
                            return label;
                        } },
                        { data: 'evidence', orderable: false, render: function (d, t, row) {
                            window._candEvidence = window._candEvidence || {};
                            window._candEvidence[row.id] = d || {};
                            if (!d || (typeof d === 'object' && Object.keys(d).length === 0)) return '—';
                            return '<button class="btn btn-sm btn-link p-0 cand-ev" data-id="' + row.id + '"><i class="fas fa-chevron-down"></i> Show</button>';
                        } },
                        { data: null, orderable: false, render: function (d, t, row) {
                            if (row.status === 'pending') {
                                return '<button class="btn btn-sm btn-success cand-act" data-id="' + row.id + '" data-action="accept" title="Accept"><i class="fas fa-check"></i></button> ' +
                                       '<button class="btn btn-sm btn-danger cand-act" data-id="' + row.id + '" data-action="reject" title="Reject"><i class="fas fa-times"></i></button> ' +
                                       '<button class="btn btn-sm btn-secondary cand-act" data-id="' + row.id + '" data-action="skip" title="Skip"><i class="fas fa-forward"></i></button>';
                            } else if (row.status === 'accepted') {
                                return '<button class="btn btn-sm btn-warning cand-act" data-id="' + row.id + '" data-action="revert" title="Revert"><i class="fas fa-undo"></i></button>';
                            }
                            return '—';
                        } }
                    ]
                }));
                $(candTable.value).on('click', '.cand-ev', function () {
                    var id = $(this).data('id');
                    var ev = (window._candEvidence && window._candEvidence[id]) || {};
                    var row = null;
                    try { row = candDt.value.row($(this).closest('tr')).data(); } catch (e) {}
                    var title = 'Evidence';
                    if (row) title += ' — ' + (row.label_a || '') + ' ↔ ' + (row.label_b || '') + ' (id ' + id + ')';
                    else title += ' — candidate ' + id;
                    document.querySelector('#cand-evidence-modal .modal-title').textContent = title;
                    document.getElementById('cand-evidence-body').textContent = JSON.stringify(ev, null, 2);
                    var modal = new bootstrap.Modal(document.getElementById('cand-evidence-modal'));
                    modal.show();
                });

                $(candTable.value).on('click', '.cand-act', function () {
                    var id = $(this).data('id');
                    var action = $(this).data('action');
                    fetch('/api/v1/contrib/kohasuomi/bibframe/match_candidates/' + id + '/review', {
                        method: 'POST', credentials: 'same-origin',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: action })
                    }).then(function (r) { return r.json(); }).then(function () {
                        if (candDt.value) candDt.value.ajax.reload();
                    }).catch(function (err) { console.error(err); });
                });

                $(candTable.value).on('change', '.cand-row-select', function () {
                    var id = parseInt($(this).data('id'), 10);
                    if (this.checked) selected.value[id] = true;
                    else delete selected.value[id];
                    // trigger reactivity
                    selected.value = Object.assign({}, selected.value);
                });

                $('#cand-select-all').on('change', function () {
                    var checked = this.checked;
                    $(candTable.value).find('.cand-row-select').each(function () {
                        this.checked = checked;
                        var id = parseInt($(this).data('id'), 10);
                        if (checked) selected.value[id] = true;
                        else delete selected.value[id];
                    });
                    selected.value = Object.assign({}, selected.value);
                });
            });
        };

        const doCandBatch = (action) => {
            var ids = Object.keys(selected.value).map(function (x) { return parseInt(x, 10); });
            if (!ids.length) return;
            fetch('/api/v1/contrib/kohasuomi/bibframe/match_candidates/review_batch', {
                method: 'POST', credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids: ids.join(','), action: action })
            }).then(function (r) { return r.json(); }).then(function () {
                selected.value = {};
                if (candDt.value) candDt.value.ajax.reload();
            }).catch(function (err) { console.error(err); });
        };

        watch(activeTab, function (val, oldVal) {
            if (oldVal === 'candidates' && candDt.value) {
                try { candDt.value.destroy(); } catch (e) {}
                candDt.value = null;
            }
            if (val === 'candidates') initCandDt();
        });
        watch(candStatus, function () { if (candDt.value) candDt.value.ajax.reload(); });
        watch(candFilter, function () {
            clearTimeout(window._candft2);
            window._candft2 = setTimeout(function () { if (candDt.value) candDt.value.ajax.reload(); }, 300);
        });

        // Re-convert the loaded record when the standard changes, so the
        // builder shows the matching entity ladder (e.g. Instance for
        // BIBFRAME 2.0) instead of dropping entities.
        watch(() => store.standard, async (newVal, oldVal) => {
            if (newVal !== oldVal && /^\d+$/.test(String(store.recordId || ''))) {
                await store.convertRecord(store.recordId);
            }
        });

        onMounted(() => {
            store.generateRecordId();
            // Deep-link: ?biblio_id=N auto-loads that record into the builder.
            // ?detail=N opens the standalone detail page.
            var params = new URLSearchParams(window.location.search);
            var deepBiblio = params.get('biblio_id');
            var deepDetail = params.get('detail');
            if (deepDetail && /^\d+$/.test(deepDetail)) {
                detailBiblio.value = deepDetail;
                activeTab.value = 'detail';
            } else if (deepBiblio && /^\d+$/.test(deepBiblio)) {
                activeTab.value = 'builder';
                handleEdit(deepBiblio);
            }
         });

        return {
            store,
            getEntityIcon,
            activeTab,
            canEditCatalogue,
            candTable,
            candStatus,
            candFilter,
            selected,
            selectedCount,
            doCandBatch,
            handleEdit,
            viewDetail,
            detailBiblio,
            onTabEnter
        };
    },
    template: `
        <div class="bf-app">
            <header class="bf-pagehead">
                <div class="bf-pagehead-icon" aria-hidden="true">
                    <i class="fas fa-project-diagram"></i>
                </div>
                <div class="bf-pagehead-text">
                    <h1>Bibframe Manager</h1>
                    <p>Build, convert, search and inspect BIBFRAME / BFFI linked data.</p>
                </div>
            </header>

            <ul class="nav nav-tabs bf-tabs mb-4" role="tablist" @keydown.enter.prevent="onTabEnter">
                <li class="nav-item" role="presentation">
                    <button class="nav-link" :class="{ active: activeTab === 'search' }"
                            role="tab" :aria-selected="activeTab === 'search'"
                            @click="activeTab = 'search'">
                        <i class="fas fa-search"></i> Search index
                    </button>
                </li>
                <li class="nav-item" role="presentation" v-if="detailBiblio">
                    <button class="nav-link" :class="{ active: activeTab === 'detail' }"
                            role="tab" :aria-selected="activeTab === 'detail'"
                            @click="activeTab = 'detail'">
                        <i class="fas fa-file-alt"></i> Record detail
                    </button>
                </li>
                <li class="nav-item" role="presentation" v-if="canEditCatalogue">
                    <button class="nav-link" :class="{ active: activeTab === 'builder' }"
                            role="tab" :aria-selected="activeTab === 'builder'"
                            @click="activeTab = 'builder'">
                        <i class="fas fa-edit"></i> Record builder
                    </button>
                </li>
                <li class="nav-item" role="presentation" v-if="canEditCatalogue">
                    <button class="nav-link" :class="{ active: activeTab === 'candidates' }"
                            role="tab" :aria-selected="activeTab === 'candidates'"
                            @click="activeTab = 'candidates'">
                        <i class="fas fa-object-group"></i> Work match candidates
                    </button>
                </li>
            </ul>

            <!-- Alerts -->
            <div class="row" v-if="store.error">
                <div class="col-12">
                    <div class="alert alert-danger alert-dismissible fade show" role="alert">
                        <strong><i class="fas fa-exclamation-triangle"></i> Error!</strong> {{ store.error }}
                        <button type="button" class="btn-close" @click="store.clearError()" aria-label="Close"></button>
                    </div>
                </div>
            </div>

            <div class="row" v-if="store.success">
                <div class="col-12">
                    <div class="alert alert-success alert-dismissible fade show" role="alert">
                        <strong><i class="fas fa-check-circle"></i> Success!</strong> {{ store.success }}
                        <button type="button" class="btn-close" @click="store.clearSuccess()" aria-label="Close"></button>
                    </div>
                </div>
            </div>

            <!-- Main Content -->
            <div v-if="canEditCatalogue && activeTab === 'builder'">
                <div class="bf-section-head">
                    <h2><i class="fas fa-project-diagram"></i> Bibframe Record Builder</h2>
                    <p>Create Bibframe records from scratch using BFFI (four-level RDA) or BIBFRAME 2.0 (Work &gt; Instance &gt; Item). Load a record from the Search index tab using "Edit in builder".</p>
                </div>

                <!-- Configuration Section -->
                <div class="card mb-4">
                    <div class="card-body">
                        <h5 class="card-title"><i class="fas fa-cog"></i> Configuration</h5>
                        <div class="row g-3">
                            <div class="col-md-3">
                                <label class="form-label">Standard</label>
                                <select v-model="store.standard" class="form-select">
                                    <option value="bffi">BFFI — Work &gt; Expression &gt; Manifestation &gt; Item</option>
                                    <option value="bibframe2">BIBFRAME 2.0 — Work &gt; Instance &gt; Item</option>
                                </select>
                            </div>
                            <div class="col-md-3">
                                <label class="form-label">Record ID</label>
                                <input v-model="store.recordId" type="text" class="form-control" placeholder="Enter Record ID">
                            </div>
                            <div class="col-md-3">
                                <label class="form-label">Base URI</label>
                                <input v-model="store.baseUri" type="text" class="form-control">
                            </div>
                            <div class="col-md-3">
                                <label class="form-label">Output Format</label>
                                <select v-model="store.outputFormat" class="form-select">
                                    <option value="turtle">Turtle (.ttl)</option>
                                    <option value="json-ld">JSON-LD (.jsonld)</option>
                                    <option value="ntriples">N-Triples (.nt)</option>
                                    <option value="rdf-xml">RDF/XML (.rdf)</option>
                                </select>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Add Work (root) -->
                <div class="entity-type-selector" v-if="!store.hasWork">
                    <div class="entity-type-btn" @click="store.addEntity('work')">
                        <i class="fas fa-book fa-2x text-success"></i>
                        <h5>Work</h5>
                        <small class="text-muted">{{ store.standard === 'bibframe2' ? 'Abstract creation — Instances are added from the Work' : 'Abstract creation — Expressions are added from the Work' }}</small>
                    </div>
                </div>

                <!-- Entities -->
                <div v-if="store.entities.length === 0" class="text-center text-muted p-5">
                    <i class="fas fa-plus-circle fa-4x mb-3"></i>
                    <p>Click above to add your first entity</p>
                </div>

                <EntityNode
                    v-for="(node, index) in store.getEntityHierarchy"
                    :key="node.index !== undefined ? node.index : index"
                    :node="node"
                    :level="0"
                />

                <!-- Action Buttons -->
                <div class="d-flex gap-3 mb-4 bf-actions" v-if="store.entities.length > 0">
                    <button @click="store.generateBibframe()" class="btn btn-primary">
                        <i class="fas fa-magic"></i> Generate Bibframe
                    </button>
                    <button @click="store.resetForm()" class="btn btn-outline-danger">
                        <i class="fas fa-redo"></i> Reset Form
                    </button>
                </div>

                <!-- Output Viewer -->
                <OutputViewer />
            </div>

            <div v-if="canEditCatalogue && activeTab === 'candidates'">
                <div class="bf-section-head">
                    <h2><i class="fas fa-object-group"></i> Work match candidates</h2>
                    <p>Review clustered Work pairs: auto-accepted and pending human review.</p>
                </div>
                <details class="mb-3">
                    <summary class="fw-bold">How to read this table</summary>
                    <div class="mt-2 small">
                        <p class="mb-1"><strong>Tier</strong> = the rule that created the pair. Tiers 1–6 are auto-accepted; 7, 8, 11, 12, 13 need human review; 9 and 10 are hard blocks (never queued).</p>
                        <ul class="mb-1">
                            <li><strong>1</strong> shared identifier + same creator</li>
                            <li><strong>2</strong> same uniform title + same creator</li>
                            <li><strong>3/4</strong> identical / near-identical title, same language</li>
                            <li><strong>6</strong> translation link (isTranslation + original language)</li>
                            <li><strong>7</strong> cross-language, creator or title match (review)</li>
                            <li><strong>8</strong> missing creator or title containment (review)</li>
                            <li><strong>11</strong> title/creator match but date conflict (review)</li>
                            <li><strong>12</strong> creator identity not corroborated (review)</li>
                            <li><strong>13</strong> free translation (linked, not merged)</li>
                        </ul>
                        <p class="mb-0"><strong>Status</strong>: pending = needs review; accepted = merged or linked; rejected/skipped = left separate; reverted = merge undone.</p>
                    </div>
                </details>
                <div class="d-flex flex-wrap gap-2 align-items-center mb-3">
                    <select v-model="candStatus" class="form-select" style="max-width: 200px;">
                        <option value="pending">pending</option>
                        <option value="accepted">accepted</option>
                        <option value="rejected">rejected</option>
                        <option value="skipped">skipped</option>
                        <option value="reverted">reverted</option>
                    </select>
                    <div class="input-group" style="max-width: 320px;">
                        <span class="input-group-text"><i class="fas fa-search"></i></span>
                        <input v-model="candFilter" type="text" class="form-control" placeholder="Search by name or ID..." />
                    </div>
                    <div class="ms-auto d-flex gap-2" v-if="selectedCount">
                        <span class="align-self-center fw-bold">Selected {{ selectedCount }}</span>
                        <button class="btn btn-sm btn-success" @click="doCandBatch('accept')"><i class="fas fa-check"></i> Accept</button>
                        <button class="btn btn-sm btn-danger" @click="doCandBatch('reject')"><i class="fas fa-times"></i> Reject</button>
                        <button class="btn btn-sm btn-secondary" @click="doCandBatch('skip')"><i class="fas fa-forward"></i> Skip</button>
                    </div>
                </div>
                <div class="table-responsive">
                    <table ref="candTable" class="table table-striped table-bordered">
                        <thead>
                            <tr>
                                <th><input type="checkbox" id="cand-select-all" /></th>
                                <th>ID</th>
                                <th>Tier</th>
                                <th>Relationship</th>
                                <th>Status</th>
                                <th>Reviewer</th>
                                <th>Work A</th>
                                <th>Work B</th>
                                <th>Evidence</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody></tbody>
                    </table>
                </div>
            </div>

            <div v-if="activeTab === 'detail' && detailBiblio">
                <div class="bf-section-head">
                    <h2><i class="fas fa-file-alt"></i> Record detail</h2>
                    <p>Stored BIBFRAME summary for biblio {{ detailBiblio }}.</p>
                </div>
                <RecordDetail :biblio-id="detailBiblio" :can-edit="canEditCatalogue" @edit="handleEdit" @back="activeTab='search'" />
            </div>

            <div v-show="activeTab === 'search'">
                <div class="bf-section-head">
                    <h2><i class="fas fa-search"></i> Search index</h2>
                    <p>Search the Elasticsearch index built from the semantic store.</p>
                </div>
                <SearchIndex :can-edit="canEditCatalogue" @edit="handleEdit" @detail="viewDetail" />
            </div>
        </div>
    `
};
