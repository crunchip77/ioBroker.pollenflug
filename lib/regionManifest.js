'use strict';

/**
 * Collect the pollen region ids that the adapter actually loaded.
 *
 * @param {Array<{ region_id?: string | number, partregion_id?: string | number }> | null | undefined} content DWD region entries
 * @returns {string[]} Unique region ids
 */
function regionIdsFromContent(content) {
    const ids = [];
    for (const entry of content || []) {
        if (!entry) {
            continue;
        }
        const id = entry.partregion_id != -1 ? entry.partregion_id : entry.region_id;
        if (id !== undefined && id !== null && id !== '') {
            ids.push(String(id));
        }
    }
    return [...new Set(ids)];
}

/**
 * Keep only the loaded regions in the pollen overview manifest.
 *
 * @param {object} manifest Packaged pollen overview manifest
 * @param {string[]} regionIds Loaded region ids
 * @returns {object} Manifest copy with a filtered region list
 */
function filterRegionManifest(manifest, regionIds) {
    const copy = JSON.parse(JSON.stringify(manifest));
    const region = copy && copy.settings && copy.settings.items && copy.settings.items.region;
    if (!region || !Array.isArray(region.options)) {
        return copy;
    }
    const allowed = new Set((regionIds || []).map(String));
    region.options = region.options.filter(option => option && allowed.has(String(option.value)));
    if (region.options.length && !region.options.some(option => String(option.value) === String(region.default))) {
        region.default = region.options[0].value;
    }
    return copy;
}

module.exports = { regionIdsFromContent, filterRegionManifest };
