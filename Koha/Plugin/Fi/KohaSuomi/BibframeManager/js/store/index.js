// Pinia Store for Bibframe Manager
const { defineStore } = Pinia;
import { usePluginApi } from '../composables/api.js';
import { propertySuggestions, relationships, locPropertySuggestions, locRelationships, namespaces } from '../config/property-suggestions.js';

export const useBibframeStore = defineStore('bibframe', {
    state: () => ({
        baseUri: (window.BIBFRAME_BASE_URI && window.BIBFRAME_BASE_URI.trim()) ? window.BIBFRAME_BASE_URI.trim() : 'http://urn.fi/URN:NBN:fi:bib:',
        recordId: '',
        outputFormat: 'turtle',
        isSaving: false,
        // Standard selection: 'bffi' (Work > Expression > Manifestation > Item)
        // or 'bibframe2' (BIBFRAME 2.0: Work > Instance > Item)
        standard: (window.BIBFRAME_DEFAULT_STANDARD === 'bibframe2') ? 'bibframe2' : 'bffi',
        entities: [],
        error: null,
        success: null,
        generatedOutput: null,
        allTriples: [],
        
        // Property suggestions for each entity type (from bibframe_mapping.yaml)
        propertySuggestions: propertySuggestions,
        locPropertySuggestions: locPropertySuggestions,
        
        // All available relationships
        relationships: relationships,
        locRelationships: locRelationships
    }),
    
    getters: {
        // Entity-level ladder for the currently selected standard.
        // Items are managed in Koha's items table and are not edited here.
        entityLadder: (state) => {
            return state.standard === 'bibframe2'
                ? ['work', 'instance']
                : ['work', 'expression', 'manifestation'];
        },
        
        getPropertySuggestions: (state) => (entityType) => {
            const source = state.standard === 'bibframe2' ? state.locPropertySuggestions : state.propertySuggestions;
            return source[entityType] || [];
        },
        
        // Get only property suggestions (non-relationships)
        getPropertyOnly: (state) => (entityType) => {
            const suggestions = state.standard === 'bibframe2'
                ? (state.locPropertySuggestions[entityType] || [])
                : (state.propertySuggestions[entityType] || []);
            return suggestions.filter(s => s.type === 'property');
        },
        
        // Get only relationship suggestions
        getRelationshipSuggestions: (state) => (entityType) => {
            const suggestions = state.standard === 'bibframe2'
                ? (state.locPropertySuggestions[entityType] || [])
                : (state.propertySuggestions[entityType] || []);
            return suggestions.filter(s => s.type === 'relationship');
        },
        
        hasEntities: (state) => state.entities.length > 0,
        
        hasOutput: (state) => state.generatedOutput !== null,

        hasWork: (state) => state.entities.some(ent => ent.type === 'work'),

        // Build a fixed ladder based on the selected standard:
        // BFFI: Work > Expression > Manifestation > Item
        // BIBFRAME 2.0:  Work > Instance > Item
        // Entities are partitioned by type; each Work is a root carrying its
        // children, which carry their children, etc. down the ladder.
        // Children are spread evenly across the parents of the level directly
        // above (linear interpolation), so nothing is dropped and the nesting
        // stays balanced rather than clustering under the first parent.
        getEntityHierarchy: (state) => {
            const ladder = state.standard === 'bibframe2'
                ? ['work', 'instance']
                : ['work', 'expression', 'manifestation'];
            const byType = {};
            ladder.forEach(t => { byType[t] = []; });
            state.entities.forEach((entity, index) => {
                const type = entity.type;
                if (byType[type]) {
                    byType[type].push({ entity, index });
                }
            });

            // Spread children evenly across all parents using linear interpolation,
            // so they distribute across the full width instead of clustering under
            // the first parent when there are more parents than children.
            const distribute = (children, parentCount) => {
                const buckets = Array.from({ length: parentCount }, () => []);
                if (children.length === 0 || parentCount === 0) return buckets;
                children.forEach((child, i) => {
                    const idx = Math.min(
                        parentCount - 1,
                        Math.floor((i * parentCount) / children.length)
                    );
                    buckets[idx].push(child);
                });
                return buckets;
            };

            const withChildren = (node, children) => ({ ...node, nodeIndex: 0, children });

            // Build nodes for one ladder level. Children of the level below are
            // distributed evenly across all parents of this type (by global rank),
            // matching the original Work > Expression > Manifestation > Item
            // distribution so behaviour stays identical per standard.
            const buildLevel = (levelIdx) => {
                const type = ladder[levelIdx];
                const childType = ladder[levelIdx + 1];
                const nodes = byType[type] || [];
                if (!childType) {
                    return nodes.map((n) => withChildren(n, []));
                }
                const buckets = distribute(byType[childType], nodes.length);
                const childNodes = buildLevel(levelIdx + 1);
                return nodes.map((parent, i) => {
                    const children = buckets[i].map((child) => {
                        const globalIdx = byType[childType].findIndex(x => x.index === child.index);
                        return childNodes[globalIdx];
                    });
                    const node = { ...parent, children };
                    node.nodeIndex = i;
                    return node;
                });
            };

            // If no root entities exist, fall back to the next ladder level
            // (e.g. no Works, but Expressions/Instances exist) as flat nodes.
            if (byType[ladder[0]].length === 0 && ladder[1]) {
                return byType[ladder[1]].map((e) => withChildren(e, []));
            }
            if (byType[ladder[0]].length === 0) {
                return [];
            }

            return buildLevel(0);
        }
    },
    
    actions: {
        addEntity(type) {
            this.entities.push({
                type: type,
                uri: '',
                properties: [],
                relationships: []
            });
        },
        
        removeEntity(index) {
            this.entities.splice(index, 1);
        },
        
        addProperty(entityIndex) {
            this.entities[entityIndex].properties.push({
                predicate: '',
                customPredicate: '',
                object: '',
                objectType: 'literal'
            });
        },
        
        removeProperty(entityIndex, propIndex) {
            this.entities[entityIndex].properties.splice(propIndex, 1);
        },
        
        addRelationship(entityIndex) {
            this.entities[entityIndex].relationships.push({
                predicate: '',
                customPredicate: '',
                targetUri: ''
            });
        },
        
        removeRelationship(entityIndex, relIndex) {
            this.entities[entityIndex].relationships.splice(relIndex, 1);
        },
        
        addPropertySuggestion(entityType, propertyValue) {
            const entityIndex = this.entities.findIndex(e => e.type === entityType);
            if (entityIndex !== -1) {
                this.entities[entityIndex].properties.push({
                    predicate: propertyValue,
                    customPredicate: '',
                    object: '',
                    objectType: 'literal'
                });
            } else {
                this.success = `Please add a ${entityType} entity first`;
                setTimeout(() => { this.success = null; }, 2000);
            }
        },

        async convertRecord(biblionumber) {
            try {
                const { convertRecordToBibframe } = usePluginApi();
                const converted = await convertRecordToBibframe(
                    biblionumber,
                    this.outputFormat,
                    this.standard,
                    false,
                    this.baseUri
                );
                
                // Populate entities from the triplets
                if (converted.triples && converted.triples.length > 0) {
                    this.populateEntitiesFromTriples(converted.triples);
                    this.recordId = biblionumber;
                    this.generatedOutput = converted.formatted;
                    this.allTriples = converted.triples.map((t, i) => ({ ...t, id: i }));
                    this.success = converted.message || 'Record converted successfully';
                }
            } catch (err) {
                this.error = err.message || 'Failed to load record';
            }
        },
        
        async saveToDatabase() {
            this.error = null;
            const biblionumber = String(this.recordId || '');
            if (!/^\d+$/.test(biblionumber)) {
                this.error = 'Load a numeric biblionumber before saving to the database';
                return false;
            }

            this.isSaving = true;
            try {
                const { convertRecordToBibframe } = usePluginApi();
                const converted = await convertRecordToBibframe(
                    Number(biblionumber),
                    this.outputFormat,
                    this.standard,
                    true,
                    this.baseUri
                );
                if (!converted.triples || converted.triples.length === 0) {
                    throw new Error('The database save returned no BIBFRAME triples');
                }
                this.populateEntitiesFromTriples(converted.triples);
                this.generatedOutput = converted.formatted;
                this.allTriples = converted.triples.map((t, i) => ({ ...t, id: i }));
                this.success = converted.message || 'Record saved to the database';
                return true;
            } catch (err) {
                this.error = err.message || 'Failed to save record to the database';
                return false;
            } finally {
                this.isSaving = false;
            }
        },

        async saveEditedToDatabase() {
            this.error = null;
            const recordId = String(this.recordId || '').trim();
            const biblioId = /^\\d+$/.test(recordId) ? Number(recordId) : null;

            this.isSaving = true;
            try {
                this.generateBibframe();
                if (!this.allTriples || this.allTriples.length === 0) {
                    throw new Error('No triples generated from the edited record');
                }

                const { storeEditedRecord } = usePluginApi();
                const result = await storeEditedRecord(biblioId, this.allTriples);
                this.success = result.message || 'Edited record saved to the database';
                return true;
            } catch (err) {
                this.error = err.message || 'Failed to save edited record to the database';
                return false;
            } finally {
                this.isSaving = false;
            }
        },

        populateEntitiesFromTriples(triples) {
            // Clear existing entities
            this.entities = [];
            
            // Normalize reified LOC relationships (bf:relationship + bf:associatedResource)
            // into a single direct relationship (bf:partOf, bf:relatedTo, ...) so that
            // host/associated records show up as relationships in the builder.
            const vocabToPredicate = {
                partof: 'bf:partOf',
                part: 'bf:hasPart',
                supplement: 'bf:supplementedBy',
                supplementto: 'bf:supplementedBy',
                haspart: 'bf:hasPart',
                relatedwork: 'bf:relatedTo',
                otheredition: 'bf:relatedTo',
                otherphysicalformat: 'bf:relatedTo',
                issuedwith: 'bf:relatedTo',
                translationof: 'bf:relatedTo',
                translatedas: 'bf:relatedTo',
                series: 'bf:relatedTo',
                subseries: 'bf:relatedTo',
                accompaniedby: 'bf:accompaniedBy',
                derivativeof: 'bf:derivativeOf',
                precededby: 'bf:precededBy',
                succeededby: 'bf:succeededBy',
            };
            const normalized = [];
            const bySubject = {};
            triples.forEach(t => {
                if (!bySubject[t.subject]) bySubject[t.subject] = [];
                bySubject[t.subject].push(t);
            });
            Object.keys(bySubject).forEach(subj => {
                const ts = bySubject[subj];
                const relIdx = [];
                const assocIdx = [];
                ts.forEach((t, i) => {
                    const p = String(t.predicate || '').split(/[:#\\/]/).pop().toLowerCase();
                    if (t.predicate === 'bf:relationship' || t.predicate === 'http://id.loc.gov/ontologies/bibframe/relationship') relIdx.push(i);
                    if (t.predicate === 'bf:associatedResource' || t.predicate === 'http://id.loc.gov/ontologies/bibframe/associatedResource') assocIdx.push(i);
                });
                const drop = new Set();
                const extra = [];
                const n = Math.min(relIdx.length, assocIdx.length);
                for (let k = 0; k < n; k++) {
                    const rv = ts[relIdx[k]].object;
                    const local = String(rv).split(/[/#]/).pop().toLowerCase();
                    const mapped = vocabToPredicate[local] || 'bf:relatedTo';
                    extra.push({
                        subject: ts[assocIdx[k]].subject,
                        predicate: mapped,
                        object: ts[assocIdx[k]].object,
                        object_type: ts[assocIdx[k]].object_type || 'uri',
                    });
                    drop.add(relIdx[k]);
                    drop.add(assocIdx[k]);
                }
                ts.forEach((t, i) => { if (!drop.has(i)) normalized.push(t); });
                extra.forEach(t => normalized.push(t));
            });
            
            // Group triples by subject
            const groupedBySubject = {};
            normalized.forEach(triple => {
                if (!groupedBySubject[triple.subject]) {
                    groupedBySubject[triple.subject] = [];
                }
                groupedBySubject[triple.subject].push(triple);
            });
            
            // rdf:type predicate as full URI, prefix form, or local tail
            const isTypePredicate = (predicate) =>
                predicate === 'rdf:type' ||
                predicate === 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' ||
                predicate.endsWith('#type');
            
            // Extract entity type from the rdf:type object.
            // Accepts prefixed (bffi:Work, bf:Work) and full URI forms
            // (http://id.loc.gov/ontologies/bibframe/Work).
            const extractEntityType = (typeObject) => {
                const m = typeObject.match(/(?:bffi|bf):(\w+)$|\/(\w+)$/);
                if (!m) return null;
                const name = m[1] || m[2];
                const type = String(name).toLowerCase();
                return ['work', 'expression', 'manifestation', 'instance'].includes(type) ? type : null;
            };
            
            // Create entities from grouped triples
            Object.keys(groupedBySubject).forEach(subjectUri => {
                const subjectTriples = groupedBySubject[subjectUri];
                
                // Find the rdf:type triple to determine entity type
                const typeTriple = subjectTriples.find(t => isTypePredicate(t.predicate));
                if (!typeTriple) return; // Skip if no type found
                
                // Extract entity type from bffi:Work, bf:Work, or full URI
                const entityType = extractEntityType(typeTriple.object);
                if (!entityType) return;

                // Suggestions for this entity type under the active standard
                const suggestionSource = this.standard === 'bibframe2' ? this.locPropertySuggestions : this.propertySuggestions;
                if (!suggestionSource[entityType]) suggestionSource[entityType] = [];
                const suggestions = suggestionSource[entityType];

                // Abbreviate a full predicate URI to its prefixed form so it
                // matches the dropdown option values (e.g. http://.../bffi:title -> bffi:title).
                const abbreviatePredicate = (predicate) => {
                    if (!predicate || !/^https?:\/\//.test(predicate)) return predicate;
                    for (const [prefix, uri] of Object.entries(namespaces)) {
                        if (predicate.startsWith(uri)) {
                            return prefix + ':' + predicate.slice(uri.length);
                        }
                    }
                    return predicate;
                };

                // Create new entity
                const entity = {
                    type: entityType,
                    uri: subjectUri,
                    properties: [],
                    relationships: []
                };

                // Process all triples for this subject
                subjectTriples.forEach(triple => {
                    // Skip rdf:type as it's already used to determine entity type
                    if (isTypePredicate(triple.predicate)) return;

                    const predicate = abbreviatePredicate(triple.predicate);

                    // Items are managed in Koha's items table, not edited here.
                    const predicateName = String(predicate).split(/[:#\/]/).pop();
                    if (predicateName === 'hasItem' || predicateName === 'itemOf') return;

                    let suggestion = suggestions.find(s => s.value === predicate);

                    // Classify by the suggestion's declared type when known, so the
                    // row lands in the section whose dropdown actually contains it.
                    // Fall back to object type for unknown predicates.
                    const isProperty = suggestion
                        ? suggestion.type === 'property'
                        : (triple.object_type !== 'uri');

                    // Make sure any predicate coming from a converted record is
                    // present in the dropdown list, so it is not "missing" when
                    // editing.
                    if (!suggestion) {
                        suggestion = {
                            label: String(predicate).split(/[:#\/]/).pop() || predicate,
                            value: predicate,
                            type: isProperty ? 'property' : 'relationship'
                        };
                        suggestions.push(suggestion);
                    }

                    if (isProperty) {
                        // It's a property
                        entity.properties.push({
                            predicate: predicate,
                            customPredicate: '',
                            object: triple.object,
                            objectType: triple.object_type || 'literal'
                        });
                    } else {
                        // It's a relationship
                        entity.relationships.push({
                            predicate: predicate,
                            customPredicate: '',
                            targetUri: triple.object
                        });
                    }
                });
                
                this.entities.push(entity);
            });
        },
        
        setError(message) {
            this.error = message;
        },
        
        clearError() {
            this.error = null;
        },
        
        setSuccess(message) {
            this.success = message;
        },
        
        clearSuccess() {
            this.success = null;
        },
        
        generateBibframe() {
            this.error = null;
            this.generatedOutput = null;
            this.allTriples = [];
            
            if (this.entities.length === 0) {
                this.error = 'Please add at least one entity';
                return;
            }
            
            if (!this.recordId) {
                this.recordId = 'new-' + Date.now();
            }
            
            // Generate triples from entities
            const triples = [];
            const isLoc = this.standard === 'bibframe2';

            this.entities.forEach(entity => {
                const subjectUri = entity.uri || `${this.baseUri}${this.recordId}/${entity.type}`;
                
                // Add rdf:type triple (prefix form for BFFI, full URI for LOC)
                const typeName = entity.type.charAt(0).toUpperCase() + entity.type.slice(1);
                const typeObject = isLoc
                    ? `http://id.loc.gov/ontologies/bibframe/${typeName}`
                    : `bffi:${typeName}`;
                triples.push({
                    subject: subjectUri,
                    predicate: 'rdf:type',
                    object: typeObject,
                    objectType: 'uri'
                });
                
                // Add properties
                entity.properties.forEach(prop => {
                    if (prop.object && (prop.predicate || prop.customPredicate)) {
                        triples.push({
                            subject: subjectUri,
                            predicate: prop.predicate === 'custom' ? prop.customPredicate : prop.predicate,
                            object: prop.object,
                            objectType: prop.objectType
                        });
                    }
                });
                
                // Add relationships
                entity.relationships.forEach(rel => {
                    if (rel.targetUri && (rel.predicate || rel.customPredicate)) {
                        triples.push({
                            subject: subjectUri,
                            predicate: rel.predicate === 'custom' ? rel.customPredicate : rel.predicate,
                            object: rel.targetUri,
                            objectType: 'uri'
                        });
                    }
                });
            });
            
            this.allTriples = triples.map((t, i) => ({ ...t, id: i }));
            
            // Format output based on selected format
            if (this.outputFormat === 'turtle') {
                this.generatedOutput = this.formatAsTurtle(triples);
            } else if (this.outputFormat === 'json-ld') {
                this.generatedOutput = this.formatAsJsonLd(triples);
            } else if (this.outputFormat === 'ntriples') {
                this.generatedOutput = this.formatAsNTriples(triples);
            } else if (this.outputFormat === 'rdf-xml') {
                this.generatedOutput = this.formatRDFXML(triples);
            } else {
                this.generatedOutput = JSON.stringify(triples, null, 2);
            }
            
            this.success = 'Bibframe record generated successfully!';
        },
        
        formatAsTurtle(triples) {
            let output = '@prefix bffi: <http://urn.fi/URN:NBN:fi:schema:bffi:> .\n';
            output += '@prefix bf: <http://id.loc.gov/ontologies/bibframe/> .\n';
            output += '@prefix bflc: <http://id.loc.gov/ontologies/bflc/> .\n';
            output += '@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .\n';
            output += '@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n';
            output += '@prefix dcterms: <http://purl.org/dc/terms/> .\n\n';
            
            const groupedTriples = {};
            triples.forEach(t => {
                if (!groupedTriples[t.subject]) {
                    groupedTriples[t.subject] = [];
                }
                groupedTriples[t.subject].push(t);
            });
            
            Object.keys(groupedTriples).forEach(subject => {
                output += `<${subject}>\n`;
                groupedTriples[subject].forEach((t, i) => {
                    const obj = t.objectType === 'uri' ? `<${t.object}>` : `"${t.object}"`;
                    const ending = i === groupedTriples[subject].length - 1 ? ' .' : ' ;';
                    output += `    ${t.predicate} ${obj}${ending}\n`;
                });
                output += '\n';
            });
            
            return output;
        },
        
        formatAsJsonLd(triples) {
            const context = {
                "@context": {
                    "bffi": "http://urn.fi/URN:NBN:fi:schema:bffi:",
                    "bf": "http://id.loc.gov/ontologies/bibframe/",
                    "bflc": "http://id.loc.gov/ontologies/bflc/",
                    "rdf": "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
                    "rdfs": "http://www.w3.org/2000/01/rdf-schema#",
                    "dcterms": "http://purl.org/dc/terms/"
                }
            };
            
            const groupedTriples = {};
            
            triples.forEach(t => {
                if (!groupedTriples[t.subject]) {
                    groupedTriples[t.subject] = { "@id": t.subject };
                }
                const pred = t.predicate.replace('bffi:', '').replace('rdf:', '');
                groupedTriples[t.subject][pred] = t.objectType === 'uri' ? { "@id": t.object } : t.object;
            });
            
            context["@graph"] = Object.values(groupedTriples);
            
            return JSON.stringify(context, null, 2);
        },
        
        formatAsNTriples(triples) {
            let output = '';
            triples.forEach(t => {
                const obj = t.objectType === 'uri' ? `<${t.object}>` : `"${t.object}"`;
                output += `<${t.subject}> <${t.predicate}> ${obj} .\n`;
            });
            return output;
        },

        formatRDFXML(triples) {
            // Helper function to escape XML special characters
            const escapeXml = (str) => {
                return String(str)
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;')
                    .replace(/'/g, '&apos;');
            };
            
            // Helper function to extract namespace prefix and local name
            const splitPredicate = (predicate) => {
                if (predicate.includes(':')) {
                    const [prefix, localName] = predicate.split(':');
                    return { prefix, localName };
                }
                return { prefix: 'rdf', localName: predicate };
            };
            
            // Start XML document
            let output = '<?xml version="1.0" encoding="utf-8"?>\n';
            output += '<rdf:RDF\n';
            output += '   xmlns:bffi="http://urn.fi/URN:NBN:fi:schema:bffi:"\n';
            output += '   xmlns:bf="http://id.loc.gov/ontologies/bibframe/"\n';
            output += '   xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"\n';
            output += '   xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#">\n';
            
            // Group triples by subject
            const groupedTriples = {};
            triples.forEach(t => {
                if (!groupedTriples[t.subject]) {
                    groupedTriples[t.subject] = [];
                }
                groupedTriples[t.subject].push(t);
            });
            
            // Generate RDF/XML for each subject
            Object.keys(groupedTriples).forEach(subject => {
                const {object} = groupedTriples[subject].find(t => t.predicate === 'rdf:type') || {};
                const entityType = object ? object : 'rdf:Description';
                output += `  <${entityType} rdf:about="${escapeXml(subject)}">\n`;
                const filteredTriples = groupedTriples[subject].filter(t => t.predicate !== 'rdf:type');
                
                filteredTriples.forEach(triple => {
                    const { prefix, localName } = splitPredicate(triple.predicate);
                    
                    if (triple.objectType === 'uri') {
                        // For URI objects, use rdf:resource attribute
                        output += `    <${prefix}:${localName} rdf:resource="${escapeXml(triple.object)}"/>\n`;
                    } else {
                        // For literal objects, use element content
                        // Check if object has language tag
                        const langMatch = triple.object.match(/^"(.+)"@(\w+)$/);
                        if (langMatch) {
                            output += `    <${prefix}:${localName} xml:lang="${langMatch[2]}">${escapeXml(langMatch[1])}</${prefix}:${localName}>\n`;
                        } else {
                            // Clean quotes if present
                            const cleanObject = triple.object.replace(/^"(.+)"$/, '$1');
                            output += `    <${prefix}:${localName}>${escapeXml(cleanObject)}</${prefix}:${localName}>\n`;
                        }
                    }
                });
                
                output += `  </${entityType}>\n`;
            });
            
            output += '</rdf:RDF>\n';
            
            return output;
        },
        
        resetForm() {
            if (confirm('Are you sure you want to reset? All data will be lost.')) {
                this.entities = [];
                this.recordId = '';
                this.generatedOutput = null;
                this.allTriples = [];
                this.success = 'Form reset';
                this.generateRecordId();
            }
        },
        
        generateRecordId() {
            this.recordId = 'bffi-' + Math.random().toString(36).substr(2, 9);
        }
    }
});
