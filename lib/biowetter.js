'use strict';

const BIOWETTER_URL = 'https://opendata.dwd.de/climate_environment/health/alerts/biowetter.json';

const BIOWETTER_PERIODS = {
    today_afternoon: 'Today afternoon',
    tomorrow_morning: 'Tomorrow morning',
    tomorrow_afternoon: 'Tomorrow afternoon',
    dayafter_to_morning: 'Day after tomorrow morning',
    dayafter_to_afternoon: 'Day after tomorrow afternoon',
};

const BIOWETTER_EFFECTS = {
    'Wettereinfluss auf das allgemeine Befinden': { id: 'general', name: 'General wellbeing' },
    'Wettereinfluss auf Herz- und Kreislaufgeschehen (hypotone Form)': {
        id: 'heart_hypotonic',
        name: 'Circulation, low blood pressure',
    },
    'Wettereinfluss auf Herz- und Kreislaufgeschehen (hypertone Form)': {
        id: 'heart_hypertonic',
        name: 'Circulation, high blood pressure',
    },
    'Wettereinfluss auf entzündliche rheumatische Beschwerden': {
        id: 'rheumatism_inflammatory',
        name: 'Inflammatory rheumatism',
    },
    'Wettereinfluss auf degenerative rheumatische Beschwerden': {
        id: 'rheumatism_degenerative',
        name: 'Degenerative rheumatism',
    },
    'Wettereinfluss auf Asthma': { id: 'asthma', name: 'Asthma' },
    'Thermische Belastung': { id: 'thermal', name: 'Thermal stress' },
};

const BIOWETTER_SUBEFFECTS = {
    'psychisch-geistige Leistungsfähigkeit': { id: 'mental_performance', name: 'Mental performance' },
    Schmerzempfindlichkeit: { id: 'pain_sensitivity', name: 'Pain sensitivity' },
    'Kopfschmerz- bzw. Migräneanfälligkeit': { id: 'migraine', name: 'Headache or migraine' },
    Schlafqualität: { id: 'sleep_quality', name: 'Sleep quality' },
    'Konzentrations- und Leistungsfähigkeit': { id: 'concentration', name: 'Concentration and performance' },
    'Reizbarkeit und motorische Unruhe': { id: 'irritability', name: 'Irritability and restlessness' },
    'Bereitschaft zu Depressionen': { id: 'depression', name: 'Disposition to depression' },
    'Anfälligkeit für Kreislaufbeschwerden (Mattigkeit, Schwindel)': {
        id: 'circulation_complaints',
        name: 'Circulation complaints',
    },
    'Kopfschmerz-Anfälligkeit': { id: 'headache', name: 'Headache susceptibility' },
    'Anfälligkeit für Herz-Kreislaufbeschwerden': {
        id: 'cardiovascular_complaints',
        name: 'Cardiovascular complaints',
    },
    'Angina-pectoris-Anfälligkeit': { id: 'angina', name: 'Angina susceptibility' },
};

const BIOWETTER_RECOMMENDATIONS = {
    'Wettereinfluss auf das allgemeine Befinden': { id: 'general', name: 'General wellbeing' },
    'Wettereinfluss auf das Herz- und Kreislaufgeschehen': { id: 'heart', name: 'Circulation' },
    'Wettereinfluss auf rheumatische Beschwerden': { id: 'rheumatism', name: 'Rheumatism' },
    'Wettereinfluss auf Asthma': { id: 'asthma', name: 'Asthma' },
};

/**
 * Map a DWD biowetter text to a numeric level.
 * 0 none or positive, 1 low, 2 moderate, 3 high, -1 unknown.
 *
 * @param {string | null | undefined} text DWD hazard text
 * @returns {number} Numeric level
 */
function biowetterLevel(text) {
    const value = String(text || '')
        .toLowerCase()
        .trim();
    if (!value) {
        return -1;
    }
    if (value.includes('kein') || value === 'keine' || value.includes('positiv')) {
        return 0;
    }
    if (value.includes('gering') || value.includes('schwach') || value.includes('leicht')) {
        return 1;
    }
    if (value.includes('mäßig') || value.includes('maessig') || value.includes('mittel')) {
        return 2;
    }
    if (value.includes('hoch') || value.includes('hohe') || value.includes('stark')) {
        return 3;
    }
    return -1;
}

/**
 * @param {string | null | undefined} value DWD timestamp
 * @returns {Date | null} Parsed date
 */
function parseBiowetterDate(value) {
    if (!value) {
        return null;
    }
    const normalized = String(value).includes('T') ? String(value) : String(value).replace(' ', 'T');
    const date = new Date(normalized);
    return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * @param {object} result DWD biowetter payload
 * @returns {Array<{ id: string, name: string, kind: string, value?: string | number }>} Entries to create and write
 */
function collectBiowetterEntries(result) {
    /** @type {Array<{ id: string, name: string, kind: string, value?: string | number }>} */
    const entries = [
        { id: 'biowetter', name: 'Biowetter', kind: 'device' },
        { id: 'biowetter.last_update', name: 'Last update', kind: 'text', value: (result && result.last_update) || '' },
        { id: 'biowetter.next_update', name: 'Next update', kind: 'text', value: (result && result.next_update) || '' },
    ];
    if (!result || !Array.isArray(result.zone)) {
        return entries;
    }
    for (const zone of result.zone) {
        if (!zone || !zone.id) {
            continue;
        }
        const deviceId = `biowetter#${zone.id}`;
        entries.push({ id: deviceId, name: zone.name || deviceId, kind: 'device' });
        for (const [period, periodName] of Object.entries(BIOWETTER_PERIODS)) {
            const block = zone[period];
            const channelId = `${deviceId}.${period}`;
            entries.push({ id: channelId, name: periodName, kind: 'channel' });
            entries.push({
                id: `${channelId}.date`,
                name: 'Date',
                kind: 'text',
                value: (block && block.date) || '',
            });
            const effects = block && Array.isArray(block.effect) ? block.effect : [];
            for (const effect of effects) {
                const mapped = effect && BIOWETTER_EFFECTS[effect.name];
                if (!mapped) {
                    continue;
                }
                const text = effect.value || '';
                entries.push({ id: `${channelId}.${mapped.id}`, name: mapped.name, kind: 'text', value: text });
                entries.push({
                    id: `${channelId}.${mapped.id}_index`,
                    name: `${mapped.name} index`,
                    kind: 'number',
                    value: biowetterLevel(text),
                });
                for (const sub of effect.subeffect || []) {
                    const subMapped = sub && BIOWETTER_SUBEFFECTS[sub.name];
                    if (!subMapped) {
                        continue;
                    }
                    const subText = sub.value || '';
                    const subId = `${mapped.id}_${subMapped.id}`;
                    entries.push({
                        id: `${channelId}.${subId}`,
                        name: `${mapped.name}: ${subMapped.name}`,
                        kind: 'text',
                        value: subText,
                    });
                    entries.push({
                        id: `${channelId}.${subId}_index`,
                        name: `${mapped.name}: ${subMapped.name} index`,
                        kind: 'number',
                        value: biowetterLevel(subText),
                    });
                }
            }
            const recommendations = block && Array.isArray(block.recomms) ? block.recomms : [];
            for (const recommendation of recommendations) {
                const mapped = recommendation && BIOWETTER_RECOMMENDATIONS[recommendation.name];
                if (!mapped) {
                    continue;
                }
                entries.push({
                    id: `${channelId}.recommendation_${mapped.id}`,
                    name: `Recommendation: ${mapped.name}`,
                    kind: 'text',
                    value: recommendation.value || '',
                });
            }
        }
    }
    return entries;
}

module.exports = {
    BIOWETTER_URL,
    BIOWETTER_PERIODS,
    BIOWETTER_EFFECTS,
    biowetterLevel,
    parseBiowetterDate,
    collectBiowetterEntries,
};
