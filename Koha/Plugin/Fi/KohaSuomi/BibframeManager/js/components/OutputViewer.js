// Output Viewer Component
import { useBibframeStore } from '../store/index.js';
import { useFileOperations } from '../composables/utils.js';

export default {
    name: 'OutputViewer',
    setup() {
        const store = useBibframeStore();
        const { downloadOutput, copyToClipboard } = useFileOperations();
        
        const handleDownload = () => {
            downloadOutput(store.generatedOutput, store.recordId, store.outputFormat);
        };
        
        const handleCopy = () => {
            if (copyToClipboard(store.generatedOutput)) {
                store.setSuccess('Copied to clipboard!');
                setTimeout(() => store.clearSuccess(), 2000);
            }
        };

        const handleSave = async () => {
            await store.saveToDatabase();
        };
        
        return {
            store,
            handleDownload,
            handleCopy,
            handleSave
        };
    },
    template: `
        <div v-if="store.generatedOutput" class="card mt-4 bf-output">
            <div class="card-header">
                <h5><i class="fas fa-code"></i> Generated output</h5>
                <span class="badge bg-success">{{ store.outputFormat }}</span>
            </div>
            <div class="card-body">
                <div class="d-flex gap-3 mb-3 flex-wrap">
                    <button @click="handleCopy" class="btn btn-sm btn-outline-secondary">
                        <i class="fas fa-copy"></i> Copy to Clipboard
                    </button>
                    <button @click="handleDownload" class="btn btn-sm btn-outline-success">
                        <i class="fas fa-download"></i> Download
                    </button>
                    <button
                        v-if="String(store.recordId || '').match(/^\\d+$/)"
                        @click="handleSave"
                        :disabled="store.isSaving"
                        class="btn btn-sm btn-success"
                    >
                        <i class="fas" :class="store.isSaving ? 'fa-spinner fa-spin' : 'fa-save'"></i>
                        {{ store.isSaving ? 'Saving...' : 'Save to Database' }}
                    </button>
                </div>
                <div class="result-box">{{ store.generatedOutput }}</div>
            </div>
        </div>
    `
};
