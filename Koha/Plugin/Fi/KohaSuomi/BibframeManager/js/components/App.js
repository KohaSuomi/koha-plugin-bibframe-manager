// Main App Component
const { onMounted, ref, watch } = Vue;
import { useBibframeStore } from '../store/index.js';
import { useEntityHelpers, useFileOperations } from '../composables/utils.js';
import PropertySuggestions from './PropertySuggestions.js';
import EntityNode from './EntityNode.js';
import OutputViewer from './OutputViewer.js';
import MatchCandidates from './MatchCandidates.js';
import SearchIndex from './SearchIndex.js';

export default {
    name: 'BibframeApp',
    components: {
        PropertySuggestions,
        EntityNode,
        OutputViewer,
        MatchCandidates,
        SearchIndex
    },
    setup() {
        const store = useBibframeStore();
        const { getEntityIcon } = useEntityHelpers();
        const activeTab = ref('search');
        const canEditCatalogue = !!window.BIBFRAME_CAN_EDIT_CATALOGUE;

        const handleEdit = async (biblioId) => {
            activeTab.value = 'builder';
            await store.convertRecord(biblioId);
        };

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
        });

        return {
            store,
            getEntityIcon,
            activeTab,
            canEditCatalogue,
            handleEdit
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

            <ul class="nav nav-tabs bf-tabs mb-4" role="tablist">
                <li class="nav-item" role="presentation">
                    <button class="nav-link" :class="{ active: activeTab === 'search' }"
                            role="tab" :aria-selected="activeTab === 'search'"
                            @click="activeTab = 'search'">
                        <i class="fas fa-search"></i> Search index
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
                <div class="d-flex gap-2 mb-4 bf-actions" v-if="store.entities.length > 0">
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
                <MatchCandidates />
            </div>

            <div v-if="activeTab === 'search'">
                <div class="bf-section-head">
                    <h2><i class="fas fa-search"></i> Search index</h2>
                    <p>Search the Elasticsearch index built from the semantic store.</p>
                </div>
                <SearchIndex :can-edit="canEditCatalogue" @edit="handleEdit" />
            </div>
        </div>
    `
};
