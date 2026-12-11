import { HTTPClient } from './http-client.js';

export function useKohaApi() {
    const httpClient = HTTPClient();
    
    return {
        // Fetch single record
        async getRecordByBiblionumber(biblionumber) {
            return await httpClient.get(`/biblios/${biblionumber}`);
        },
    };
}

export function usePluginApi() {
    const httpClient = HTTPClient();

    const url = '/contrib/kohasuomi';

    return {
        async convertRecordToBibframe(biblionumber, format = 'turtle', standard = 'bffi', saveToDb = false, baseUri = null) {
            const payload = {
                method: 'biblio',
                biblionumber: biblionumber,
                format: format,
                standard: standard,
                save_to_db: saveToDb
            };
            if (baseUri) payload.base_uri = baseUri;
            return await httpClient.post(url + '/bibframe/convert', payload);
        },

        async getMatchCandidates(status = 'pending', limit = 50, offset = 0, q = null) {
            const params = { status, limit, offset };
            if (q) params.q = q;
            return await httpClient.get(url + '/bibframe/match_candidates', params);
        },

        async reviewMatchCandidate(id, action, reviewedBy = null, note = null) {
            const payload = {
                action: action
            };
            if (reviewedBy) payload.reviewed_by = reviewedBy;
            if (note) payload.review_note = note;
            return await httpClient.post(url + '/bibframe/match_candidates/' + id + '/review', payload);
        },

        async reviewMatchCandidatesBatch(ids, action, reviewedBy = null, note = null) {
            const payload = {
                ids: ids.join(','),
                action: action
            };
            if (reviewedBy) payload.reviewed_by = reviewedBy;
            if (note) payload.review_note = note;
            return await httpClient.post(url + '/bibframe/match_candidates/review_batch', payload);
        },

        async storeEditedRecord(biblioId, triples) {
            return await httpClient.post(url + '/bibframe/store_edited', {
                biblio_id: biblioId,
                triples: triples
            });
        }
    }
}
