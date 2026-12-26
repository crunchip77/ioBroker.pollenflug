'use strict';

const { expect } = require('chai');
const { biowetterLevel, parseBiowetterDate, collectBiowetterEntries } = require('../lib/biowetter');
const { regionDeviceName } = require('../lib/regionName');
const { regionIdsFromContent, filterRegionManifest } = require('../lib/regionManifest');

describe('biowetter helpers', () => {
    it('maps DWD texts to numeric levels', () => {
        expect(biowetterLevel('kein Einfluss')).to.equal(0);
        expect(biowetterLevel('keine')).to.equal(0);
        expect(biowetterLevel('positiver Einfluss')).to.equal(0);
        expect(biowetterLevel('geringe Gefährdung')).to.equal(1);
        expect(biowetterLevel('schwache Kältereize')).to.equal(1);
        expect(biowetterLevel('mäßige Gefährdung')).to.equal(2);
        expect(biowetterLevel('hohe Gefährdung')).to.equal(3);
        expect(biowetterLevel('')).to.equal(-1);
        expect(biowetterLevel('unbekannt')).to.equal(-1);
    });

    it('parses DWD timestamps', () => {
        const date = parseBiowetterDate('2026-12-27 11:00');
        expect(date).to.be.instanceOf(Date);
        expect(parseBiowetterDate('')).to.equal(null);
        expect(parseBiowetterDate('not-a-date')).to.equal(null);
    });

    it('collects readable objects, indexes, sub-effects and recommendations', () => {
        const entries = collectBiowetterEntries({
            last_update: '2026-12-26 11:00',
            next_update: '2026-12-27 11:00',
            zone: [
                {
                    id: 'K',
                    name: 'Schwaben, Oberbayern',
                    today_afternoon: {
                        date: '2026-12-26',
                        effect: [
                            {
                                name: 'Wettereinfluss auf das allgemeine Befinden',
                                value: 'geringe Gefährdung',
                                subeffect: [{ name: 'Schlafqualität', value: 'kein Einfluss' }],
                            },
                            { name: 'Wettereinfluss auf Asthma', value: 'kein Einfluss' },
                        ],
                        recomms: [
                            {
                                name: 'Wettereinfluss auf das allgemeine Befinden',
                                value: 'Bewegung im Freien zur Stärkung der Abwehrkräfte',
                            },
                        ],
                    },
                },
            ],
        });
        const byId = Object.fromEntries(entries.map(entry => [entry.id, entry]));
        expect(byId['biowetter#K'].name).to.equal('Schwaben, Oberbayern');
        expect(byId['biowetter#K.today_afternoon'].name).to.equal('Today afternoon');
        expect(byId['biowetter#K.today_afternoon.general'].value).to.equal('geringe Gefährdung');
        expect(byId['biowetter#K.today_afternoon.general_index'].value).to.equal(1);
        expect(byId['biowetter#K.today_afternoon.general_sleep_quality'].value).to.equal('kein Einfluss');
        expect(byId['biowetter#K.today_afternoon.general_sleep_quality_index'].value).to.equal(0);
        expect(byId['biowetter#K.today_afternoon.asthma_index'].value).to.equal(0);
        expect(byId['biowetter#K.today_afternoon.recommendation_general'].value).to.equal(
            'Bewegung im Freien zur Stärkung der Abwehrkräfte',
        );
    });
});

describe('pollen region names', () => {
    it('does not repeat the region name inside the part region', () => {
        expect(regionDeviceName('Schleswig-Holstein und Hamburg', 'Geest,Schleswig-Holstein und Hamburg', true)).to.equal(
            'Schleswig-Holstein und Hamburg - Geest',
        );
        expect(regionDeviceName('Bayern', 'Allgäu/Oberbayern/Bay. Wald', true)).to.equal(
            'Bayern - Allgäu/Oberbayern/Bay. Wald',
        );
        expect(regionDeviceName('Mecklenburg-Vorpommern', '', false)).to.equal('Mecklenburg-Vorpommern');
    });
});

describe('pollen region manifest', () => {
    it('keeps only the loaded regions and moves the default onto that list', () => {
        const ids = regionIdsFromContent([
            { region_id: 120, partregion_id: 121 },
            { region_id: 120, partregion_id: 124 },
        ]);
        expect(ids).to.deep.equal(['121', '124']);
        const filtered = filterRegionManifest(
            {
                settings: {
                    items: {
                        region: {
                            default: '11',
                            options: [{ value: '11' }, { value: '121' }, { value: '124' }],
                        },
                    },
                },
            },
            ids,
        );
        expect(filtered.settings.items.region.options.map(option => option.value)).to.deep.equal(['121', '124']);
        expect(filtered.settings.items.region.default).to.equal('121');
    });
});
