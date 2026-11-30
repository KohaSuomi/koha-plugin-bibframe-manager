import { ref } from 'Vue';

export default {
    name: 'SearchIndex',
    setup() {
        const query = ref('');
        const results = ref([]);
        const loading = ref(false);
        const error = ref(null);

        const search = async () => {
            if (!query.value.trim()) return;
            loading.value = true;
            error.value = null;
            try {
                const url = '/cgi-bin/koha/plugins/run.pl?class=Koha::Plugin::Fi::KohaSuomi::BibframeManager&method=search&format=json&q=' + encodeURIComponent(query.value);
                const res = await fetch(url);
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

        return { query, results, loading, error, search };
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
                <div class="d-flex justify-content-between">
                    <strong>{{ r.source && r.source.work ? r.source.work.label : r.id }}</strong>
                    <span class="badge bg-secondary">{{ r.id }}</span>
                </div>
                <div v-if="r.source && r.source.work && r.source.work.subjects">
                    <small class="text-muted">
                        {{ (r.source.work.subjects || []).map(s => s.term).join(', ') }}
                    </small>
                </div>
                <small class="text-muted">score: {{ r.score }}</small>
            </div>
        </div>
        <p v-if="!loading && results.length === 0 && query" class="text-muted mt-2">No results.</p>
    </div>
    `
};