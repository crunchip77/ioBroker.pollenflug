/* jshint -W097 */
/* jshint -W030 */
/* jshint strict:true */
/* jslint node: true */
/* jslint esversion: 6 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const utils = require('@iobroker/adapter-core');
const adapterName = require('./package.json').name.split('.').pop();
const { BIOWETTER_URL, collectBiowetterEntries, parseBiowetterDate } = require('./lib/biowetter');
const { regionDeviceName } = require('./lib/regionName');
const { filterRegionManifest, regionIdsFromContent } = require('./lib/regionManifest');

let systemLanguage;
let adapter;
let pollTimer;
let retryTimer;

function startAdapter(options) {
    options = options || {};
    options.name = adapterName;
    adapter = new utils.Adapter(options);

    // *****************************************************************************************************
    // is called when adapter shuts down - callback has to be called under any circumstances!
    // *****************************************************************************************************
    adapter.on('unload', async callback => {
        try {
            adapter.log.info('Closing Adapter');
            adapter.clearTimeout(pollTimer);
            adapter.clearTimeout(retryTimer);
            callback();
        } catch {
            // adapter.log.error('Error');
            callback();
        }
    });

    // *****************************************************************************************************
    // is called when databases are connected and adapter received configuration.
    // start here!
    // *****************************************************************************************************
    adapter.on('ready', async () => {
        adapter.log.info(`Starting Adapter ${adapter.namespace} in version ${adapter.version}`);
        const obj = await adapter.getForeignObjectAsync('system.config');
        if (obj && obj.common && obj.common.language) {
            systemLanguage = obj.common.language.toUpperCase();
        }
        await main();
    });
    return adapter;
}

function datePlusdDays(date, number) {
    const mydate = new Date(date.getTime());
    mydate.setDate(mydate.getDate() + number);
    return mydate;
}

function getImage(weekday, plant) {
    const url = 'https://www.dwd.de/DWD/warnungen/medizin/pollen/';
    if (weekday && plant) {
        const plants = {
            hasel: 0,
            erle: 1,
            birke: 2,
            graeser: 3,
            roggen: 4,
            beifuss: 5,
            ambrosia: 6,
            esche: 7,
        };
        const weekdays = {
            today: 1,
            tomorrow: 2,
            dayaftertomorrow: 3,
        };

        const urlweekday = weekdays[weekday.toLowerCase()];
        const urlplant = plants[plant.toLowerCase()];
        return `${url}pollen_${urlweekday}_${urlplant}.png`;
    }
    return '';
}

function getRiskIndexText(index, plant) {
    let text;
    const indextext_de = {
        0: 'keine Belastung',
        '0-1': 'keine bis geringe Belastung',
        1: 'geringe Belastung',
        '1-2': 'geringe bis mittlere Belastung',
        2: 'mittlere Belastung',
        '2-3': 'mittlere bis hohe Belastung',
        3: 'hohe Belastung',
    };
    const indextext_en = {
        0: 'not any pollen concentration',
        '0-1': 'not any to low pollen concentration',
        1: 'low pollen concentration',
        '1-2': 'low to medium pollen concentration',
        2: 'medium pollen concentration',
        '2-3': 'medium to high pollen concentration',
        3: 'high pollen concentration',
    };
    if (systemLanguage === 'DE') {
        text = indextext_de[index] || 'keine Daten vorhanden';
        if (plant) {
            text = `${text} für ${plant}`;
        }
    } else {
        text = indextext_en[index] || 'no data available';
        if (plant) {
            text = `${text} for ${plant}`;
        }
    }
    return text;
}

function getRiskNumber(index) {
    let number;
    switch (index) {
        case '0':
            number = 0;
            break;
        case '0-1':
            number = 1;
            break;
        case '1':
            number = 2;
            break;
        case '1-2':
            number = 3;
            break;
        case '2':
            number = 4;
            break;
        case '2-3':
            number = 5;
            break;
        case '3':
            number = 6;
            break;
        default:
            number = -1;
            break;
    }
    return number;
}

async function deleteOldState(deviceid) {
    try {
        if (deviceid) {
            const states = await adapter.getStatesOfAsync(deviceid, deviceid);
            for (const j in states) {
                const stateid = states[j]._id.split('.').pop();
                if (
                    stateid.endsWith('_dayaftertomorrow') ||
                    stateid.endsWith('_dayafter_to') ||
                    stateid.startsWith('json_text_')
                ) {
                    const id = states[j]._id.replace(`${adapter.config.namespace}.`, '');
                    await adapter.delObjectAsync(id);
                }
            }
        }
    } catch (error) {
        adapter.log.error(`Error deleting old States: ${deviceid} / ${error}`);
    }
}

async function deleteDeviceRecursiveAsync(deviceid) {
    try {
        if (deviceid) {
            const channels = await adapter.getChannelsOfAsync(deviceid);
            for (const i in channels) {
                const channelid = channels[i]._id.split('.').pop();
                const states = await adapter.getStatesOfAsync(deviceid, channelid);
                for (const j in states) {
                    const stateid = states[j]._id.split('.').pop();
                    const id = `${deviceid}.${channelid}.${stateid}`;
                    await adapter.delObjectAsync(id);
                }
                await adapter.delObjectAsync(`${deviceid}.${channelid}`);
            }
            const states = await adapter.getStatesOfAsync(deviceid, deviceid);
            for (const j in states) {
                const stateid = states[j]._id.split('.').pop();
                const id = `${deviceid}.${stateid}`;
                await adapter.delObjectAsync(id);
            }
            await adapter.delObjectAsync(deviceid);
        }
    } catch (error) {
        adapter.log.error(`Error deleting Device: ${deviceid} / ${error}`);
    }
}

// *****************************************************************************************************
// 21.02.2019 11:00 Uhr -> Date Object
// *****************************************************************************************************
function getDate(datum) {
    let mydate;
    if (datum) {
        const seps = [' ', '\\.', '\\+', '-', '\\(', '\\)', '\\*', '/', ':', '\\?'];
        const fields = datum.split(new RegExp(seps.join('|'), 'g'));
        mydate = new Date(fields[0], fields[1] - 1, fields[2], fields[3], fields[4]);
    }
    return mydate;
}

//function getWeekday(datum) {
//    const weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednsday', 'Thursday', 'Friday', 'Saturday'];
//    const n = weekday[datum.getDay()];
//    return n;
//}

async function deleteObjects(result) {
    try {
        if (result) {
            const content = getPollenflugForRegion(result, adapter.config.region) || [];
            const devices = await adapter.getDevicesAsync();
            const promise = [];
            for (const j in devices) {
                // let id = devices[j]._id.replace(adapter.namespace + '.', '');
                const id = devices[j]._id.split('.').pop();
                await deleteOldState(id);
                let found = false;
                for (const i in content) {
                    const entry = content[i];
                    const partregion_id = entry.partregion_id != -1 ? entry.partregion_id : entry.region_id;
                    const deviceid = `region#${partregion_id}`;
                    if (
                        deviceid === id ||
                        id === 'info' ||
                        id === 'images' ||
                        id === 'biowetter' ||
                        id.startsWith('biowetter#')
                    ) {
                        found = true;
                        break;
                    }
                }
                if (found === false && id) {
                    // await adapter.deleteDeviceAsync(id);
                    promise.push(await deleteDeviceRecursiveAsync(id));
                }
            }
            await Promise.all(promise);
        }
    } catch (error) {
        adapter.log.error(`Error deleting Objects ${error}`);
    }
}

async function createInfoObjects() {
    try {
        const promise = [];
        await adapter.setObjectNotExistsAsync('info', {
            type: 'device',
            common: {
                name: 'Information',
            },
        });
        promise.push(
            await adapter.setObjectNotExistsAsync('info.today', {
                type: 'state',
                common: {
                    name: 'Today',
                    type: 'string',
                    role: 'date',
                    read: true,
                    write: false,
                },
                native: {},
            }),
        );
        promise.push(
            await adapter.setObjectNotExistsAsync('info.tomorrow', {
                type: 'state',
                common: {
                    name: 'Tomorow',
                    type: 'string',
                    role: 'date',
                    read: true,
                    write: false,
                },
                native: {},
            }),
        );
        /*
    promise.push(await adapter.setObjectNotExistsAsync('info.dayaftertomorrow', {
      type: 'state',
      common: {
        name: 'Day after tomorrow',
        type: 'string',
        role: 'date',
        read: true,
        write: false
      },
      native: {}
    }));
    */
        await Promise.all(promise);
    } catch (error) {
        adapter.log.error(`Error creating Info Objects ${error}`);
    }
}

async function createImageObjects(result) {
    try {
        if (result) {
            const content = getPollenflugForRegion(result, adapter.config.region) || [];
            const promise = [];
            const deviceid = `${adapter.namespace}.images`;
            await adapter.setObjectNotExistsAsync(deviceid, {
                type: 'device',
                common: {
                    name: 'Images',
                },
            });
            for (const i in content) {
                const entry = content[i];
                for (const j in entry.Pollen) {
                    //const pollen = entry.Pollen[j];
                    const channelid = `${deviceid}.${j}`;
                    await adapter.setObjectNotExistsAsync(channelid, {
                        type: 'channel',
                        common: {
                            name: `Images for ${j}`,
                        },
                    });
                    promise.push(
                        await adapter.setObjectNotExistsAsync(`${channelid}.image_today`, {
                            type: 'state',
                            common: {
                                name: 'Today',
                                type: 'string',
                                role: 'weather.chart.url',
                                read: true,
                                write: false,
                            },
                            native: {},
                        }),
                    );
                    promise.push(
                        await adapter.setObjectNotExistsAsync(`${channelid}.image_tomorrow`, {
                            type: 'state',
                            common: {
                                name: 'Tomorow',
                                type: 'string',
                                role: 'weather.chart.url',
                                read: true,
                                write: false,
                            },
                            native: {},
                        }),
                    );
                    /*
          promise.push(await adapter.setObjectNotExistsAsync(channelid + '.image_dayaftertomorrow', {
            type: 'state',
            common: {
              name: 'Day after tomorrow',
              type: 'string',
              role: 'weather.chart.url',
              read: true,
              write: false
            },
            native: {}
          }));
          */
                }
                break; // only one call
            }
            await Promise.all(promise);
        }
    } catch (error) {
        adapter.log.error(`Error creating Objects ${error}`);
    }
}

async function createObjects(result) {
    try {
        if (result) {
            const content = getPollenflugForRegion(result, adapter.config.region) || [];
            const devices = [];
            const channels = [];
            const states = [];
            for (const i in content) {
                const entry = content[i];
                const partregion_id = entry.partregion_id != -1 ? entry.partregion_id : entry.region_id;
                const partregion_name = regionDeviceName(
                    entry.region_name,
                    entry.partregion_name,
                    entry.partregion_id != -1,
                );
                const deviceid = `${adapter.namespace}.region#${partregion_id}`;
                devices.push(
                    adapter.setObjectNotExistsAsync(deviceid, {
                        type: 'device',
                        common: {
                            name: partregion_name,
                        },
                    }),
                );
                devices.push(
                    adapter.extendObjectAsync(deviceid, {
                        common: {
                            name: partregion_name,
                        },
                    }),
                );
                channels.push(
                    adapter.setObjectNotExistsAsync(`${deviceid}.summary`, {
                        type: 'channel',
                        common: {
                            name: 'summary',
                        },
                    }),
                );
                // let days = ['today', 'tomorrow', 'dayafter_to'];
                const days = ['today', 'tomorrow'];
                for (const m in days) {
                    const day = days[m];
                    states.push(
                        adapter.setObjectNotExistsAsync(`${deviceid}.summary.json_index_${day}`, {
                            type: 'state',
                            common: {
                                name: `Summary ${day} (index)`,
                                type: 'string',
                                role: 'state',
                                read: true,
                                write: false,
                            },
                            native: {},
                        }),
                    );
                    /*
          promise.push(await adapter.setObjectNotExistsAsync(stateid, {
            type: 'state',
            common: {
              name: 'Summary ' + day + ' (text)',
              type: 'string',
              role: 'state',
              read: true,
              write: false
            },
            native: {}
          }));
          */
                    states.push(
                        adapter.setObjectNotExistsAsync(`${deviceid}.summary.json_riskindex_${day}`, {
                            type: 'state',
                            common: {
                                name: `Summary ${day} (riskindex)`,
                                type: 'string',
                                role: 'state',
                                read: true,
                                write: false,
                            },
                            native: {},
                        }),
                    );
                    const riskChannel = `${deviceid}.riskindex_${days[m]}`;
                    channels.push(
                        adapter.setObjectNotExistsAsync(riskChannel, {
                            type: 'channel',
                            common: {
                                name: 'riskindex',
                            },
                        }),
                    );
                    for (let l = 0; l <= 6; l++) {
                        states.push(
                            adapter.setObjectNotExistsAsync(`${riskChannel}.riskindex_${l}`, {
                                type: 'state',
                                common: {
                                    name: `Riskindex ${l}`,
                                    type: 'string',
                                    role: 'state',
                                    read: true,
                                    write: false,
                                },
                                native: {},
                            }),
                        );
                    }
                }
                for (const j in entry.Pollen) {
                    const pollen = entry.Pollen[j];
                    const channelid = `${deviceid}.${j}`;
                    channels.push(
                        adapter.setObjectNotExistsAsync(channelid, {
                            type: 'channel',
                            common: {
                                name: j,
                            },
                        }),
                    );
                    for (const k in pollen) {
                        if (k === 'dayafter_to') {
                            continue;
                        }
                        states.push(
                            adapter.setObjectNotExistsAsync(`${channelid}.index_${k}`, {
                                type: 'state',
                                common: {
                                    name: k,
                                    type: 'number',
                                    role: 'state',
                                    read: true,
                                    write: false,
                                },
                                native: {},
                            }),
                        );
                        states.push(
                            adapter.setObjectNotExistsAsync(`${channelid}.text_${k}`, {
                                type: 'state',
                                common: {
                                    name: k,
                                    type: 'string',
                                    role: 'state',
                                    read: true,
                                    write: false,
                                },
                                native: {},
                            }),
                        );
                    }
                }
            }
            await Promise.all(devices);
            await Promise.all(channels);
            await Promise.all(states);
        }
    } catch (error) {
        adapter.log.error(`Error creating Objects ${error}`);
    }
}

async function setStates(result) {
    try {
        if (result) {
            const content = getPollenflugForRegion(result, adapter.config.region) || [];
            const promise = [];
            let image = false;
            for (const i in content) {
                const entry = content[i];
                const partregion_id = entry.partregion_id != -1 ? entry.partregion_id : entry.region_id;
                const deviceid = `${adapter.namespace}.region#${partregion_id}`;
                const json_index = {};
                // let json_text = {};
                //const json_riskindex = {};
                const index = {};
                for (const j in entry.Pollen) {
                    const channelid = `${deviceid}.${j}`;
                    const pollen = entry.Pollen[j];
                    for (const k in pollen) {
                        if (k === 'dayafter_to') {
                            continue;
                        }
                        const riskindex = pollen[k];
                        if (!json_index[k]) {
                            json_index[k] = [];
                        }
                        // if (!json_text[k]) { json_text[k] = []; }
                        if (!index[k]) {
                            index[k] = {};
                        }
                        if (!index[k][getRiskNumber(riskindex)]) {
                            index[k][getRiskNumber(riskindex)] = [j];
                        } else {
                            index[k][getRiskNumber(riskindex)].push(j);
                        }
                        if (getRiskNumber(riskindex) >= 0) {
                            json_index[k].push({
                                Pollen: j,
                                Riskindex: getRiskNumber(riskindex),
                                Riskindextext: getRiskIndexText(riskindex),
                            });
                            /*
              json_text[k].push({
                'Pollen': j,
                'Riskindextext':  getRiskIndexText(riskindex),
                'Riskindex': getRiskNumber(riskindex)
              });
              */
                            // json_index[k][j] = getRiskNumber(riskindex);
                            //json_text[k][j] = getRiskIndexText(riskindex, j);
                        }
                        let stateid = `${channelid}.index_${k}`;
                        promise.push(
                            await adapter.setStateAsync(stateid, { val: getRiskNumber(riskindex), ack: true }),
                        );
                        stateid = `${channelid}.text_${k}`;
                        promise.push(
                            await adapter.setStateAsync(stateid, { val: getRiskIndexText(riskindex, j), ack: true }),
                        );
                    }
                    if (image === false) {
                        const imageid = `${adapter.namespace}.images.${j}`;
                        promise.push(
                            await adapter.setStateAsync(`${imageid}.image_today`, {
                                val: getImage('today', j),
                                ack: true,
                            }),
                        );
                        promise.push(
                            await adapter.setStateAsync(`${imageid}.image_tomorrow`, {
                                val: getImage('tomorrow', j),
                                ack: true,
                            }),
                        );
                        // promise.push(await adapter.setStateAsync(imageid + '.image_dayaftertomorrow', { val: getImage('dayaftertomorrow', j), ack: true }));
                    }
                }
                image = true;

                // let days = ['today', 'tomorrow', 'dayafter_to'];
                const days = ['today', 'tomorrow'];
                for (const m in days) {
                    const day = days[m];
                    let stateid = `${deviceid}.summary.json_index_${day}`;
                    promise.push(
                        await adapter.setStateAsync(stateid, { val: JSON.stringify(json_index[day] || {}), ack: true }),
                    );
                    // stateid = deviceid + '.summary.json_text_' + day;
                    // promise.push(await adapter.setStateAsync(stateid, { val: JSON.stringify(json_text[day] || {}), ack: true }));

                    const riskindex = {};
                    riskindex[day] = [];
                    for (let n = 0; n <= 6; n++) {
                        riskindex[day].push({
                            Riskindex: n,
                            Riskindextext: getRiskIndexText(n),
                            Pollen: index[day][n] ? index[day][n].toString().replace(/,/g, ', ') : '',
                        });
                    }
                    stateid = `${deviceid}.summary.json_riskindex_${day}`;
                    promise.push(
                        await adapter.setStateAsync(stateid, { val: JSON.stringify(riskindex[day] || {}), ack: true }),
                    );
                    for (let l = 0; l <= 6; l++) {
                        const value =
                            index && index[day] && index[day][l] ? index[day][l].toString().replace(/,/g, ', ') : '';
                        const stateid = `${deviceid}.riskindex_${day}.riskindex_${l}`;
                        promise.push(await adapter.setStateAsync(stateid, { val: value, ack: true }));
                    }
                }
            }

            const today = getDate(result.last_update);
            if (today) {
                const tomorrow = datePlusdDays(today, 1);
                // let dayaftertomorrow = datePlusdDays(today, 2);
                promise.push(await adapter.setStateAsync('info.today', { val: today.toString(), ack: true }));
                promise.push(await adapter.setStateAsync('info.tomorrow', { val: tomorrow.toString(), ack: true }));
            }
            // promise.push(await adapter.setStateAsync('info.dayaftertomorrow', { val: dayaftertomorrow.toString(), ack: true }));
            await Promise.all(promise);
        }
    } catch (error) {
        adapter.log.error(`Error setting States ${error}`);
    }
}

function getPollenflugForRegion(data, region) {
    const dataregion = [];
    if (data && data.content) {
        const content = data.content;
        for (const i in content) {
            if (!region || region == '*' || content[i].region_id == region) {
                dataregion.push(content[i]);
            }
        }
    }
    return dataregion;
}

/**
 * @returns {boolean} True unless biowetter was switched off
 */
function isBiowetterEnabled() {
    return adapter.config.enableBiowetter !== false;
}

/**
 * Publish the pollen region list that this instance actually loaded.
 *
 * @param {object} result DWD pollen payload
 */
async function publishRegionManifest(result) {
    try {
        const content = getPollenflugForRegion(result, adapter.config.region) || [];
        const regionIds = regionIdsFromContent(content);
        if (!regionIds.length) {
            return;
        }
        const source = path.join(__dirname, 'admin', 'webcomponents', 'pollenflug-overview.json');
        const manifest = JSON.parse(fs.readFileSync(source, 'utf8'));
        const filtered = filterRegionManifest(manifest, regionIds);
        const meta = `${adapter.namespace.split('.')[0]}.admin`;
        await adapter.writeFileAsync(meta, 'webcomponents/pollenflug-overview.json', JSON.stringify(filtered, null, 4));
    } catch (error) {
        adapter.log.warn(`Could not update the region list (${error})`);
    }
}

/**
 * @returns {Promise<{ next_update?: string, last_update?: string, zone?: object[] } | null>} DWD payload
 */
async function biowetterRequest() {
    try {
        adapter.log.info('Requesting DWD biowetter information now.');
        const response = await fetch(BIOWETTER_URL, { signal: AbortSignal.timeout(5000) });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        return /** @type {{ next_update?: string, last_update?: string, zone?: object[] }} */ (await response.json());
    } catch (error) {
        adapter.log.error(`Error requesting URL ${BIOWETTER_URL} (${error})`);
        return null;
    }
}

/**
 * @param {object} result DWD biowetter payload
 */
async function writeBiowetter(result) {
    const entries = collectBiowetterEntries(result);
    const devices = entries.filter(entry => entry.kind === 'device');
    const channels = entries.filter(entry => entry.kind === 'channel');
    const states = entries.filter(entry => entry.kind !== 'device' && entry.kind !== 'channel');
    await Promise.all(
        devices.map(entry =>
            adapter.extendObjectAsync(entry.id, {
                type: 'device',
                common: { name: entry.name },
            }),
        ),
    );
    await Promise.all(
        channels.map(entry =>
            adapter.extendObjectAsync(entry.id, {
                type: 'channel',
                common: { name: entry.name },
            }),
        ),
    );
    await Promise.all(
        states.map(async entry => {
            await adapter.extendObjectAsync(entry.id, {
                type: 'state',
                common: {
                    name: entry.name,
                    type: entry.kind === 'number' ? 'number' : 'string',
                    role: entry.kind === 'number' ? 'value' : entry.id.endsWith('.date') ? 'date' : 'text',
                    read: true,
                    write: false,
                },
            });
            if (entry.value !== undefined) {
                await adapter.setStateAsync(entry.id, { val: entry.value, ack: true });
            }
        }),
    );
}

/**
 * Remove biowetter devices when the feature is switched off.
 */
async function deleteBiowetterObjects() {
    const devices = await adapter.getDevicesAsync();
    for (const device of devices) {
        const id = device._id.split('.').pop() || '';
        if (id === 'biowetter' || id.startsWith('biowetter#')) {
            await deleteDeviceRecursiveAsync(id);
        }
    }
}

/**
 * @returns {Promise<Date | null>} Next DWD biowetter update
 */
async function updateBiowetter() {
    if (!isBiowetterEnabled()) {
        await deleteBiowetterObjects();
        return null;
    }
    const result = await biowetterRequest();
    if (!result) {
        return null;
    }
    try {
        await writeBiowetter(result);
        return parseBiowetterDate(result.next_update);
    } catch (error) {
        adapter.log.error(`Error updating biowetter (${error})`);
        return parseBiowetterDate(result.next_update);
    }
}

async function pollenflugRequest() {
    let result;
    const url = adapter.config.url || 'https://opendata.dwd.de/climate_environment/health/alerts/s31fg.json';
    try {
        adapter.log.info('Requesting DWD pollen information now.');
        const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        result = await response.json();
    } catch (error) {
        adapter.log.error(`Error requesting URL ${url} (${error})`);
    }
    return result;
}

/**
 * @param {Date | null} first First candidate
 * @param {Date | null} second Second candidate
 * @returns {Date | null} Earlier valid date
 */
function earlierDate(first, second) {
    if (first && second) {
        return first.getTime() <= second.getTime() ? first : second;
    }
    return first || second;
}

async function polling(result) {
    if (!result) {
        result = await pollenflugRequest();
    }
    let polltime = 10 * 60 * 1000; //10 minutes
    if (result) {
        await setStates(result);
    } else {
        adapter.log.error('Error reading pollen risk index.');
    }
    const biowetterNext = await updateBiowetter();
    const now = new Date();
    const pollenNext = result && result.next_update ? getDate(result.next_update) || null : null;
    const next_update = earlierDate(pollenNext, biowetterNext || null);
    if (next_update) {
        polltime = next_update.getTime() - now.getTime() + 1 * 60 * 1000; // + Offset of 1 Minute
        if (polltime < 0 || polltime >= 2147483647) {
            polltime = 5 * 60 * 1000; // 10 minutes
            adapter.log.info(`Next DWD request starts in ${polltime / (60 * 1000)} minutes.`);
        } else {
            adapter.log.info(`Next DWD request starts on ${next_update.toString()}`);
        }
    }
    adapter.clearTimeout(pollTimer);
    pollTimer = adapter.setTimeout(async () => {
        await polling();
    }, polltime);
}

// *****************************************************************************************************
// Main
// *****************************************************************************************************
async function main() {
    const result = await pollenflugRequest();
    if (result) {
        await deleteObjects(result); // delete old objects
        await createInfoObjects();
        await createObjects(result); // create object. once at start of adapter
        await publishRegionManifest(result);
        await createImageObjects(result);
        await polling(result); // periodical polling of states (once the day)
    } else {
        await updateBiowetter();
        adapter.log.error('Error reading pollen risk index.');
        adapter.clearTimeout(retryTimer);
        retryTimer = adapter.setTimeout(
            async () => {
                await main();
            },
            1 * 60 * 1000,
        ); // try to get data in 1 Minute
    }
}

// If started as compact mode => return function to create instance
if (require.main !== module) {
    module.exports = startAdapter;
} else {
    // or start the instance directly
    startAdapter();
}
