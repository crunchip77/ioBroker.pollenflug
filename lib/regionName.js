'use strict';

/**
 * Build a pollen region device name without repeating the region in the part name.
 *
 * @param {string} regionName DWD region name
 * @param {string} partregionName DWD part region name
 * @param {boolean} hasPart True when the entry has a part region
 * @returns {string} Device name
 */
function regionDeviceName(regionName, partregionName, hasPart) {
    const region = String(regionName || '').trim();
    if (!hasPart) {
        return region;
    }
    let part = String(partregionName || '').trim();
    if (region && part.includes(region)) {
        part = part
            .split(region)
            .join('')
            .replace(/^[\s,;:/-]+|[\s,;:/-]+$/g, '')
            .replace(/\s{2,}/g, ' ')
            .trim();
    }
    return part ? `${region} - ${part}` : region;
}

module.exports = { regionDeviceName };
