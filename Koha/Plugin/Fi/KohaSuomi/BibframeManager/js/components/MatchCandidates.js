import { usePluginApi } from '../composables/api.js';

export default {
    name: 'MatchCandidates',
    setup() {
        const api = usePluginApi();
        const loading = Vue.ref(false);
        const actionLoading = Vue.ref(false);
        const error = Vue.ref(null);
        const info = Vue.ref(null);
        const status = Vue.ref('pending');
        const candidates = Vue.ref([]);
        const total = Vue.ref(0);
        const offset = Vue.ref(0);
        const limit = 50;
        const selected = Vue.ref({});
        const filterText = Vue.ref('');
        const sentinel = Vue.ref(null);
        let observer = null;

        let filterTimer = null;
        Vue.watch(filterText, () => {
            if (filterTimer) clearTimeout(filterTimer);
            filterTimer = setTimeout(() => load(true), 300);
        });

        const pendingCandidates = Vue.computed(() => candidates.value.filter(c => c.status === 'pending'));

        const allSelected = Vue.computed(() => pendingCandidates.value.length > 0 && pendingCandidates.value.every(c => !!selected.value[c.id]));

        const toggleSelectAll = () => {
            if (allSelected.value) {
                pendingCandidates.value.forEach(c => { delete selected.value[c.id]; });
            } else {
                pendingCandidates.value.forEach(c => { selected.value[c.id] = true; });
            }
        };
        const infoColumn = Vue.ref(null);

        const columnHelp = {
            select: 'Select rows for batch Accept/Reject/Skip.',
            id: 'Candidate row id in work_match_candidates.',
            tier: 'Deterministic rule that created the pair: 1-6 auto-accepted, 7/8/11/12/13 need review, 9/10 are hard blocks.',
            relationship: 'How the two Works relate: translation, edition, freetranslation (linked, not merged), unknown.',
            status: 'pending = needs review; accepted = merged/linked; rejected/skipped = left separate; reverted = merge undone.',
            reviewer: 'Name of the Koha user who reviewed the candidate.',
            workA: 'First stored Work (label from record_resources).',
            workB: 'Second stored Work (label from record_resources).',
            actions: 'Review actions: Accept, Reject, Skip, Revert.',
            evidence: 'JSON evidence used by the clustering rule.'
        };

        const showInfo = (key) => {
            infoColumn.value = (infoColumn.value === key) ? null : key;
        };

        const expanded = Vue.ref({});
        const toggleEvidence = (id) => {
            if (expanded.value[id]) delete expanded.value[id];
            else expanded.value[id] = true;
        };

        const tierClass = (tier) => {
            if (tier >= 9) return 'bg-dark';
            if (tier >= 7) return 'bg-warning text-dark';
            return 'bg-success';
        };

        const relClass = (rel) => {
            return {
                translation: 'bg-info text-dark',
                edition: 'bg-primary',
                freetranslation: 'bg-warning text-dark',
                adaptation: 'bg-dark',
                unknown: 'bg-secondary'
            }[rel] || 'bg-secondary';
        };

        const statusClass = (s) => {
            return {
                pending: 'bg-warning text-dark',
                accepted: 'bg-success',
                rejected: 'bg-danger',
                skipped: 'bg-secondary',
                reverted: 'bg-info text-dark'
            }[s] || 'bg-secondary';
        };

        Vue.onMounted(() => {
            load(true);
            Vue.nextTick(() => {
                if (!sentinel.value || !('IntersectionObserver' in window)) return;
                observer = new IntersectionObserver((entries) => {
                    if (entries[0] && entries[0].isIntersecting) {
                        loadMore();
                    }
                }, { rootMargin: '300px' });
                observer.observe(sentinel.value);
            });
        });

        const load = async (reset = true) => {
            if (reset) {
                offset.value = 0;
                candidates.value = [];
                selected.value = {};
            }
            loading.value = true;
            error.value = null;
            try {
                const q = filterText.value.trim() || null;
                const res = await api.getMatchCandidates(status.value, limit, offset.value, q);
                const rows = (res && res.candidates) ? res.candidates : [];
                candidates.value = reset ? rows : candidates.value.concat(rows);
                total.value = (res && typeof res.total === 'number') ? res.total : candidates.value.length;
                offset.value += rows.length;
            } catch (err) {
                error.value = err.message || 'Failed to load candidates';
            } finally {
                loading.value = false;
                if (candidates.value.length < total.value && sentinel.value) {
                    const rect = sentinel.value.getBoundingClientRect();
                    if (rect.top < window.innerHeight + 300) {
                        loadMore();
                    }
                }
            }
        };

        const loadMore = () => {
            if (loading.value || candidates.value.length >= total.value) return;
            load(false);
        };

        const changeStatus = (s) => {
            status.value = s;
            load(true);
        };

        const toggleSelect = (id) => {
            if (selected.value[id]) delete selected.value[id];
            else selected.value[id] = true;
        };

        const selectedIds = Vue.computed(() => Object.keys(selected.value).map(x => parseInt(x, 10)).filter(n => !isNaN(n)));

        const doAction = async (id, action) => {
            actionLoading.value = true;
            error.value = null;
            info.value = null;
            try {
                await api.reviewMatchCandidate(id, action, null, null);
                info.value = 'Candidate ' + id + ': ' + action + 'ed';
                await load(true);
            } catch (err) {
                error.value = err.message || ('Action failed: ' + action);
            } finally {
                actionLoading.value = false;
            }
        };

        const doBatch = async (action) => {
            if (selectedIds.value.length === 0) return;
            actionLoading.value = true;
            error.value = null;
            info.value = null;
            try {
                const res = await api.reviewMatchCandidatesBatch(selectedIds.value, action, null, null);
                info.value = 'Processed ' + (res.succeeded || 0) + ' of ' + (res.processed || selectedIds.value.length);
                selected.value = {};
                await load(true);
            } catch (err) {
                error.value = err.message || ('Batch action failed: ' + action);
            } finally {
                actionLoading.value = false;
            }
        };

        return { loading, actionLoading, error, info, status, candidates, total, load, loadMore, changeStatus, selected, selectedIds, toggleSelect, toggleSelectAll, allSelected, doAction, doBatch, infoColumn, columnHelp, showInfo, filterText, sentinel, expanded, toggleEvidence, tierClass, relClass, statusClass };
    },
    template: `
    <div class="card shadow-sm mt-4">
        <div class="card-header bg-dark text-white d-flex justify-content-between align-items-center">
            <h4 class="mb-0"><i class="fas fa-object-group"></i> Work match candidates</h4>
            <span class="badge bg-light text-dark" v-if="total">{{ total }} {{ status }}</span>
        </div>
        <div class="card-body">
            <details class="mb-3">
                <summary class="fw-bold">How to read this table</summary>
                <div class="mt-2">
                    <p class="mb-1"><strong>Tier</strong> = the rule that created the pair. Tiers 1–6 are auto-accepted; 7, 8, 11, 12, 13 need human review; 9 and 10 are hard blocks (never queued).</p>
                    <ul class="mb-1">
                        <li><strong>1</strong> shared identifier + same creator</li>
                        <li><strong>2</strong> same uniform title + same creator</li>
                        <li><strong>3/4</strong> identical / near-identical title, same language</li>
                        <li><strong>6</strong> translation link (<code>isTranslation</code> + original language)</li>
                        <li><strong>7</strong> cross-language, creator or title match (review)</li>
                        <li><strong>8</strong> missing creator or title containment (review)</li>
                        <li><strong>11</strong> title/creator match but date conflict (review)</li>
                        <li><strong>12</strong> creator identity not corroborated (review)</li>
                        <li><strong>13</strong> free translation (linked, not merged)</li>
                    </ul>
                    <p class="mb-0"><strong>Status</strong>: pending = needs review; accepted = merged or linked; rejected/skipped = left separate; reverted = merge undone.</p>
                </div>
            </details>

            <ul class="nav nav-tabs mb-3">
                <li class="nav-item" v-for="s in ['pending','accepted','rejected','skipped','reverted']" :key="s">
                    <a class="nav-link text-capitalize" :class="{ active: status === s }" href="#" @click.prevent="changeStatus(s)">{{ s }}</a>
                </li>
            </ul>

            <div class="d-flex flex-wrap gap-2 align-items-center mb-3">
                <div class="input-group" style="max-width: 420px;">
                    <span class="input-group-text"><i class="fas fa-search"></i></span>
                    <input v-model="filterText" type="text" class="form-control" placeholder="Search by name or ID..." />
                </div>
                <div class="ms-auto text-muted" v-if="total">
                    Showing {{ candidates.length }} of {{ total }}
                </div>
            </div>

            <div v-if="error" class="alert alert-danger py-2">{{ error }}</div>
            <div v-if="info" class="alert alert-success py-2">{{ info }}</div>

            <div v-if="infoColumn" class="alert alert-info alert-dismissible fade show py-3" role="alert">
                {{ columnHelp[infoColumn] }}
                <button type="button" class="btn-close" @click="infoColumn = null" aria-label="Close"></button>
            </div>

            <div class="alert alert-secondary d-flex flex-wrap align-items-center gap-2 py-2 mb-3" v-if="selectedIds.length">
                <strong class="mb-0">Selected {{ selectedIds.length }}</strong>
                <div class="ms-auto d-flex gap-2">
                    <button class="btn btn-sm btn-success" :disabled="actionLoading" @click="doBatch('accept')"><i class="fas fa-check"></i> Accept</button>
                    <button class="btn btn-sm btn-danger" :disabled="actionLoading" @click="doBatch('reject')"><i class="fas fa-times"></i> Reject</button>
                    <button class="btn btn-sm btn-secondary" :disabled="actionLoading" @click="doBatch('skip')"><i class="fas fa-forward"></i> Skip</button>
                </div>
            </div>

            <div class="text-center py-5" v-if="loading && !candidates.length">
                <i class="fas fa-spinner fa-spin fa-2x text-muted"></i>
            </div>

            <div class="table-responsive" v-if="candidates.length">
                <table class="table table-hover align-middle mb-0">
                    <thead class="table-light">
                        <tr>
                            <th style="width: 2.5rem;">
                                <input type="checkbox" :checked="allSelected" @change="toggleSelectAll" title="Select all pending" />
                            </th>
                            <th>ID <button type="button" class="btn btn-link p-0" @click="showInfo('id')"><i class="fas fa-info-circle"></i></button></th>
                            <th>Tier <button type="button" class="btn btn-link p-0" @click="showInfo('tier')"><i class="fas fa-info-circle"></i></button></th>
                            <th>Relationship <button type="button" class="btn btn-link p-0" @click="showInfo('relationship')"><i class="fas fa-info-circle"></i></button></th>
                            <th>Status <button type="button" class="btn btn-link p-0" @click="showInfo('status')"><i class="fas fa-info-circle"></i></button></th>
                            <th>Reviewer <button type="button" class="btn btn-link p-0" @click="showInfo('reviewer')"><i class="fas fa-info-circle"></i></button></th>
                            <th>Work A <button type="button" class="btn btn-link p-0" @click="showInfo('workA')"><i class="fas fa-info-circle"></i></button></th>
                            <th></th>
                            <th>Work B <button type="button" class="btn btn-link p-0" @click="showInfo('workB')"><i class="fas fa-info-circle"></i></button></th>
                            <th class="text-end">Actions <button type="button" class="btn btn-link p-0" @click="showInfo('actions')"><i class="fas fa-info-circle"></i></button></th>
                            <th>Evidence <button type="button" class="btn btn-link p-0" @click="showInfo('evidence')"><i class="fas fa-info-circle"></i></button></th>
                        </tr>
                    </thead>
                    <tbody>
                        <template v-for="c in candidates" :key="c.id">
                        <tr>
                            <td>
                                <input type="checkbox" v-if="c.status === 'pending'"
                                    :checked="!!selected[c.id]"
                                    @change="toggleSelect(c.id)" />
                            </td>
                            <td>{{ c.id }}</td>
                            <td><span class="badge" :class="tierClass(c.match_tier)">{{ c.match_tier }}</span></td>
                            <td><span class="badge" :class="relClass(c.relationship_type)">{{ c.relationship_type }}</span></td>
                            <td><span class="badge" :class="statusClass(c.status)">{{ c.status }}</span></td>
                            <td>{{ c.reviewer_name || c.reviewed_by || '—' }}</td>
                            <td>{{ c.label_a }}</td>
                            <td class="text-center text-muted"><i class="fas fa-arrow-right"></i></td>
                            <td>{{ c.label_b }}</td>
                            <td class="text-end">
                                <div class="d-flex gap-2" v-if="c.status === 'pending'">
                                    <button class="btn btn-sm btn-success" :disabled="actionLoading" @click="doAction(c.id, 'accept')" title="Accept"><i class="fas fa-check"></i> Accept</button>
                                    <button class="btn btn-sm btn-danger" :disabled="actionLoading" @click="doAction(c.id, 'reject')" title="Reject"><i class="fas fa-times"></i> Reject</button>
                                    <button class="btn btn-sm btn-secondary" :disabled="actionLoading" @click="doAction(c.id, 'skip')" title="Skip"><i class="fas fa-forward"></i> Skip</button>
                                </div>
                                <button v-else-if="c.status === 'accepted'" class="btn btn-sm btn-warning"
                                    :disabled="actionLoading" @click="doAction(c.id, 'revert')"><i class="fas fa-undo"></i> Revert</button>
                                <span v-else class="text-muted">—</span>
                            </td>
                            <td>
                                <button type="button" class="btn btn-sm btn-link p-0" @click="toggleEvidence(c.id)">
                                    <i class="fas" :class="expanded[c.id] ? 'fa-chevron-up' : 'fa-chevron-down'"></i>
                                    {{ expanded[c.id] ? 'Hide' : 'Show' }}
                                </button>
                            </td>
                        </tr>
                        <tr v-if="expanded[c.id]">
                            <td colspan="11" class="bg-light">
                                <pre class="small mb-0">{{ JSON.stringify(c.evidence, null, 2) }}</pre>
                                <div class="small text-muted mt-1" v-if="c.review_note || c.reviewed_at">
                                    <span v-if="c.review_note"><i class="fas fa-comment"></i> {{ c.review_note }}</span>
                                    <span v-if="c.reviewed_at" class="ms-2"><i class="fas fa-clock"></i> {{ c.reviewed_at }}</span>
                                </div>
                            </td>
                        </tr>
                        </template>
                    </tbody>
                </table>
            </div>

            <div v-if="!loading && candidates.length === 0" class="text-center text-muted py-5">
                <i class="fas fa-inbox fa-3x mb-2 d-block"></i>
                No candidates for the selected status.
            </div>

            <div class="text-center mt-3" v-if="candidates.length < total">
                <button class="btn btn-outline-secondary" @click="loadMore" :disabled="loading">
                    <i class="fas fa-chevron-down"></i> Load more
                </button>
            </div>
            <div ref="sentinel" class="text-center py-2">
                <i v-if="loading && candidates.length < total" class="fas fa-spinner fa-spin text-muted"></i>
            </div>
        </div>
    </div>
    `
};
