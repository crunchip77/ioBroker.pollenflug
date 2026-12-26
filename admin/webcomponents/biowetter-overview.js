const PERIODS = {
    today_afternoon: { de: 'Heute Nachmittag', en: 'Today afternoon' },
    tomorrow_morning: { de: 'Morgen Vormittag', en: 'Tomorrow morning' },
    tomorrow_afternoon: { de: 'Morgen Nachmittag', en: 'Tomorrow afternoon' },
    dayafter_to_morning: { de: 'Übermorgen Vormittag', en: 'Day after tomorrow morning' },
    dayafter_to_afternoon: { de: 'Übermorgen Nachmittag', en: 'Day after tomorrow afternoon' },
};

const EFFECTS = [
    { id: 'general', de: 'Allgemeinbefinden', en: 'General wellbeing' },
    { id: 'heart_hypotonic', de: 'Herz-Kreislauf hypoton', en: 'Circulation, low blood pressure' },
    { id: 'heart_hypertonic', de: 'Herz-Kreislauf hyperton', en: 'Circulation, high blood pressure' },
    { id: 'rheumatism_inflammatory', de: 'Rheuma entzündlich', en: 'Inflammatory rheumatism' },
    { id: 'rheumatism_degenerative', de: 'Rheuma degenerativ', en: 'Degenerative rheumatism' },
    { id: 'asthma', de: 'Asthma', en: 'Asthma' },
    { id: 'thermal', de: 'Thermische Belastung', en: 'Thermal stress' },
];

const RECOMMENDATIONS = [
    { id: 'recommendation_general', de: 'Allgemein', en: 'General' },
    { id: 'recommendation_heart', de: 'Kreislauf', en: 'Circulation' },
    { id: 'recommendation_rheumatism', de: 'Rheuma', en: 'Rheumatism' },
    { id: 'recommendation_asthma', de: 'Asthma', en: 'Asthma' },
];

class BiowetterOverview extends HTMLElement {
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
        if (!value) {
            return '';
        }
        const normalized = String(value).includes('T') ? String(value) : String(value).replace(' ', 'T');
        const date = new Date(normalized);
        if (Number.isNaN(date.getTime())) {
            return String(value);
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

    period() {
        return this._settings.period || 'today_afternoon';
    }

    ids() {
        const instance = this._settings.instance || 'pollenflug.0';
        const zone = this._settings.zone;
        const ids = [`${instance}.biowetter.last_update`];
        if (!zone) {
            return ids;
        }
        for (const effect of EFFECTS) {
            ids.push(`${instance}.biowetter#${zone}.${this.period()}.${effect.id}`);
            ids.push(`${instance}.biowetter#${zone}.${this.period()}.${effect.id}_index`);
        }
        for (const recommendation of RECOMMENDATIONS) {
            ids.push(`${instance}.biowetter#${zone}.${this.period()}.${recommendation.id}`);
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

    color(value, index) {
        if (index === 0) {
            return '#2e7d32';
        }
        if (index === 1) {
            return '#f9a825';
        }
        if (index === 2) {
            return '#ef6c00';
        }
        if (index === 3) {
            return '#c62828';
        }
        const text = String(value || '').toLowerCase();
        if (text.includes('positiv') || text.includes('kein')) {
            return '#2e7d32';
        }
        if (text.includes('gering') || text.includes('leicht') || text.includes('schwach')) {
            return '#f9a825';
        }
        if (text.includes('mäßig') || text.includes('maessig') || text.includes('mittel')) {
            return '#ef6c00';
        }
        if (text.includes('hoch') || text.includes('hohe') || text.includes('stark')) {
            return '#c62828';
        }
        return '#757575';
    }

    draw() {
        const lang = this.lang();
        const instance = this._settings.instance || 'pollenflug.0';
        const zone = this._settings.zone;
        const updated = this.formatDate(this._values[`${instance}.biowetter.last_update`], lang);
        const hint = lang === 'de' ? 'Zone wählen' : 'Select a zone';
        const missing = lang === 'de' ? 'Keine Daten für diese Zone' : 'No data for this zone';
        const periodLabel = PERIODS[this.period()] ? PERIODS[this.period()][lang] : this.period();
        const recommendations = zone
            ? RECOMMENDATIONS.map(recommendation => {
                  const value =
                      this._values[`${instance}.biowetter#${zone}.${this.period()}.${recommendation.id}`] || '';
                  return value && value !== 'keine' ? `${recommendation[lang]}: ${value}` : '';
              }).filter(Boolean)
            : [];
        const hasData =
            zone && EFFECTS.some(effect => this._values[`${instance}.biowetter#${zone}.${this.period()}.${effect.id}`]);
        const rows = !zone
            ? `<div class="hint">${hint}</div>`
            : !hasData
              ? `<div class="hint">${missing}</div>`
              : EFFECTS.map(effect => {
                    const value = this._values[`${instance}.biowetter#${zone}.${this.period()}.${effect.id}`] || '';
                    const index = this._values[`${instance}.biowetter#${zone}.${this.period()}.${effect.id}_index`];
                    const color = this.color(value, index);
                    const label = typeof index === 'number' && index >= 0 ? String(index) : '–';
                    return `<div class="row"><span class="badge" style="background:${color}">${label}</span><span class="name">${effect[lang]}</span><span class="chip" style="color:${color};border-color:${color}">${escapeHtml(value)}</span></div>`;
                }).join('');
        const notes = recommendations.map(text => `<div class="note">${escapeHtml(text)}</div>`).join('');
        const colors = this.colors();
        const autoHeight = this.isAutoHeight();
        const heading = autoHeight
            ? `<div class="top"><div class="date">${escapeHtml(updated)}</div></div>`
            : `<div class="top"><div class="head">Biowetter</div><div class="date">${escapeHtml(updated)}</div></div>`;
        this.shadowRoot.innerHTML = `<style>
            :host { display:block; width:100%; height:auto; box-sizing:border-box; color:${colors.text}; background:transparent; font:inherit; }
            :host(.auto-height), :host([auto-height]), :host([autoheight]) { height:auto; overflow:visible; }
            .wrap { padding:${autoHeight ? '8px 14px 4px' : '12px 14px 8px'}; background:${colors.background}; border-radius:8px; }
            .top { display:flex; justify-content:space-between; align-items:baseline; gap:8px; }
            .head { font-weight:650; font-size:1.05em; }
            .date { color:${colors.muted}; font-size:0.78em; }
            .period { color:${colors.muted}; font-size:0.8em; margin:${autoHeight ? '2px 0 4px' : '2px 0 8px'}; }
            .note { color:${colors.muted}; font-size:0.75em; margin:${autoHeight ? '0 0 2px' : '0 0 4px'}; }
            .row { display:grid; grid-template-columns:26px 1fr auto; gap:8px; align-items:center; padding:5px 0; border-top:1px solid ${colors.line}; }
            .badge { width:22px; height:22px; border-radius:11px; color:#fff; font-size:0.75em; font-weight:700; display:flex; align-items:center; justify-content:center; }
            .name { font-weight:550; }
            .chip { font-size:0.75em; border:1px solid; border-radius:999px; padding:1px 8px; white-space:${autoHeight ? 'normal' : 'nowrap'}; }
            .hint { color:${colors.muted}; }
        </style><div class="wrap">${heading}<div class="period">${escapeHtml(periodLabel)}</div>${notes}${rows}</div>`;
    }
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

if (!customElements.get('iob-biowetter-overview')) {
    customElements.define('iob-biowetter-overview', BiowetterOverview);
}
