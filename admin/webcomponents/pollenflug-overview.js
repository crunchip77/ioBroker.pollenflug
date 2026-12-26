const PLANTS = [
    { id: 'Hasel', de: 'Hasel', en: 'Hazel' },
    { id: 'Erle', de: 'Erle', en: 'Alder' },
    { id: 'Esche', de: 'Esche', en: 'Ash' },
    { id: 'Birke', de: 'Birke', en: 'Birch' },
    { id: 'Graeser', de: 'Gräser', en: 'Grass' },
    { id: 'Roggen', de: 'Roggen', en: 'Rye' },
    { id: 'Beifuss', de: 'Beifuß', en: 'Mugwort' },
    { id: 'Ambrosia', de: 'Ambrosia', en: 'Ragweed' },
];

const COLORS = ['#2e7d32', '#9e9d24', '#f9a825', '#ef6c00', '#d84315', '#c62828', '#6a1b9a'];

class PollenflugOverview extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: 'open' });
        this._socket = null;
        this._settings = {};
        this._theme = null;
        this._values = {};
        this._handler = null;
        this._ids = [];
        this._autoHeight = false;
    }

    static get observedAttributes() {
        return ['auto-height', 'autoheight'];
    }

    attributeChangedCallback() {
        this.draw();
    }

    set autoHeight(value) {
        this._autoHeight = value === true || value === '' || value === 'true';
        this.classList.toggle('auto-height', this._autoHeight);
        this.draw();
    }

    get autoHeight() {
        return this.isAutoHeight();
    }

    isAutoHeight() {
        return (
            this._autoHeight === true ||
            this.classList.contains('auto-height') ||
            this.hasAttribute('auto-height') ||
            this.hasAttribute('autoheight')
        );
    }

    set socket(value) {
        this._socket = value;
        this.refresh();
    }

    get socket() {
        return this._socket;
    }

    set settings(value) {
        this._settings = value || {};
        this.refresh();
    }

    get settings() {
        return this._settings;
    }

    set theme(value) {
        this._theme = value;
        this.draw();
    }

    connectedCallback() {
        this.refresh();
    }

    disconnectedCallback() {
        this.unsubscribe();
    }

    lang() {
        return this._socket && this._socket.systemLang === 'de' ? 'de' : 'en';
    }

    formatDate(value, lang) {
        const date = new Date(value);
        if (!value || Number.isNaN(date.getTime())) {
            return value || '';
        }
        return date.toLocaleString(lang === 'de' ? 'de-DE' : 'en-GB', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    }

    colors() {
        const theme = this._theme || {};
        const dark = theme.type === 'dark';
        const paper = theme.paper || theme.background;
        const paperLight = paper ? isLight(paper) : null;
        return {
            background: dark ? (paperLight === false ? paper : '#121212') : paperLight === true ? paper : '#ffffff',
            text: readable(theme.text, dark, dark ? '#ffffff' : 'rgba(0, 0, 0, 0.87)'),
            muted: readable(theme.textSecondary, dark, dark ? 'rgba(255, 255, 255, 0.7)' : 'rgba(0, 0, 0, 0.6)'),
            line: dark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.08)',
        };
    }

    ids() {
        const instance = this._settings.instance || 'pollenflug.0';
        const region = this._settings.region;
        const day = this._settings.day === 'tomorrow' ? 'tomorrow' : 'today';
        if (!region) {
            return [`${instance}.info.${day}`];
        }
        const ids = [`${instance}.info.${day}`];
        for (const plant of PLANTS) {
            ids.push(`${instance}.region#${region}.${plant.id}.index_${day}`);
            ids.push(`${instance}.region#${region}.${plant.id}.text_${day}`);
        }
        return ids;
    }

    unsubscribe() {
        if (this._socket && this._handler) {
            for (const id of this._ids) {
                this._socket.unsubscribeState(id, this._handler);
            }
        }
        this._handler = null;
        this._ids = [];
    }

    async refresh() {
        this.unsubscribe();
        if (!this.isConnected || !this._socket) {
            this.draw();
            return;
        }
        this._handler = (id, state) => {
            this._values[id] = state ? state.val : null;
            this.draw();
        };
        this._ids = this.ids();
        for (const id of this._ids) {
            try {
                const state = await this._socket.getState(id);
                this._values[id] = state ? state.val : null;
            } catch {
                this._values[id] = null;
            }
            this._socket.subscribeState(id, this._handler);
        }
        this.draw();
    }

    draw() {
        const lang = this.lang();
        const instance = this._settings.instance || 'pollenflug.0';
        const region = this._settings.region;
        const day = this._settings.day === 'tomorrow' ? 'tomorrow' : 'today';
        const date = this.formatDate(this._values[`${instance}.info.${day}`], lang);
        const title =
            lang === 'de'
                ? day === 'tomorrow'
                    ? 'Pollen morgen'
                    : 'Pollen heute'
                : day === 'tomorrow'
                  ? 'Pollen tomorrow'
                  : 'Pollen today';
        const hint = lang === 'de' ? 'Region wählen' : 'Select a region';
        const missing = lang === 'de' ? 'Keine Daten für diese Region' : 'No data for this region';
        const hasData =
            region &&
            PLANTS.some(
                plant =>
                    this._values[`${instance}.region#${region}.${plant.id}.index_${day}`] !== null &&
                    this._values[`${instance}.region#${region}.${plant.id}.index_${day}`] !== undefined,
            );
        const rows = !region
            ? `<div class="hint">${hint}</div>`
            : !hasData
              ? `<div class="hint">${missing}</div>`
              : PLANTS.map(plant => {
                    const index = this._values[`${instance}.region#${region}.${plant.id}.index_${day}`];
                    const text = shortLoad(
                        this._values[`${instance}.region#${region}.${plant.id}.text_${day}`],
                        plant.id,
                    );
                    const number = typeof index === 'number' ? index : -1;
                    const color = number >= 0 && number < COLORS.length ? COLORS[number] : '#757575';
                    const label = number >= 0 ? String(number) : '–';
                    return `<div class="row"><span class="badge" style="background:${color}">${label}</span><span class="name">${plant[lang]}</span><span class="chip" style="color:${color};border-color:${color}">${escapeHtml(text)}</span></div>`;
                }).join('');
        const colors = this.colors();
        const autoHeight = this.isAutoHeight();
        const heading = autoHeight
            ? `<div class="top"><div class="date">${escapeHtml(date)}</div></div>`
            : `<div class="top"><div class="head">${title}</div><div class="date">${escapeHtml(date)}</div></div>`;
        this.shadowRoot.innerHTML = `<style>
            :host { display:block; width:100%; height:100%; box-sizing:border-box; color:${colors.text}; background:${colors.background}; font:inherit; }
            :host(.auto-height), :host([auto-height]), :host([autoheight]) { height:auto; overflow:visible; }
            .wrap { padding:${autoHeight ? '8px 14px 4px' : '12px 14px 8px'}; }
            .top { display:flex; justify-content:space-between; align-items:baseline; gap:8px; margin-bottom:${autoHeight ? '4px' : '8px'}; }
            .head { font-weight:650; font-size:1.05em; }
            .date { color:${colors.muted}; font-size:0.78em; }
            .row { display:grid; grid-template-columns:26px 1fr auto; gap:8px; align-items:center; padding:5px 0; border-top:1px solid ${colors.line}; }
            .badge { width:22px; height:22px; border-radius:11px; color:#fff; font-size:0.75em; font-weight:700; display:flex; align-items:center; justify-content:center; }
            .name { font-weight:550; }
            .chip { font-size:0.75em; border:1px solid; border-radius:999px; padding:1px 8px; white-space:${autoHeight ? 'normal' : 'nowrap'}; }
            .hint { color:${colors.muted}; }
        </style><div class="wrap">${heading}${rows}</div>`;
    }
}

function shortLoad(text, plant) {
    let value = String(text || '');
    value = value.replace(new RegExp(`\\s*für\\s+${plant}\\s*$`, 'i'), '');
    value = value.replace(/\s*Belastung\s*/gi, ' ').trim();
    return value || String(text || '');
}

function escapeHtml(value) {
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function readable(color, dark, fallback) {
    if (!color) {
        return fallback;
    }
    const light = isLight(color);
    if (light === null || light !== dark) {
        return fallback;
    }
    return color;
}

function isLight(color) {
    const value = String(color).trim();
    const rgb = value.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
    if (rgb) {
        return (0.299 * Number(rgb[1]) + 0.587 * Number(rgb[2]) + 0.114 * Number(rgb[3])) / 255 > 0.6;
    }
    const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!hex) {
        return null;
    }
    const raw = hex[1].length === 3 ? hex[1].replace(/./g, ch => ch + ch) : hex[1];
    const r = parseInt(raw.slice(0, 2), 16);
    const g = parseInt(raw.slice(2, 4), 16);
    const b = parseInt(raw.slice(4, 6), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;
}

if (!customElements.get('iob-pollenflug-overview')) {
    customElements.define('iob-pollenflug-overview', PollenflugOverview);
}
