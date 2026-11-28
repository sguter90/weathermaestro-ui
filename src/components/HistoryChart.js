import {css, html, nothing, svg} from 'lit';
import {Chart} from './Chart.js';
import {uiConfigManager} from '../lib/UiConfigManager.js';
import {dateFormatter} from '../lib/DateFormatter.js';
import {i18n} from '../i18n/i18n.js';

// Virtual SVG geometry (viewBox units) — shared by the viewBox and the axis math.
const PLOT_W = 1000;
const PLOT_H = 220;
const PLOT_PAD_Y = 20;
const BAND_OPACITY = 0.18;
const X_TICKS = 6;
const Y_TICKS = 5;
const CIRCULAR_TICKS = [0, 90, 180, 270, 360];

/** 1/2/5·10ⁿ step that covers `span` in roughly `count` intervals. */
function niceStep(span, count) {
    const raw = span / count;
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    const normalized = raw / magnitude;
    const factor = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
    return factor * magnitude;
}

/** Evenly spaced, rounded ticks enclosing [lo, hi]. */
function valueTicks(lo, hi) {
    if (lo === hi) {
        lo -= 1;
        hi += 1;
    }
    const step = niceStep(hi - lo, Y_TICKS - 1);
    const first = Math.floor(lo / step) * step;
    const count = Math.round((Math.ceil(hi / step) * step - first) / step);
    return Array.from({length: count + 1}, (_, i) => Number((first + i * step).toFixed(10)));
}

/** Split ascending points into runs without gaps larger than `maxGapMs`. */
function splitAtGaps(points, maxGapMs) {
    const runs = [];
    let run = [];
    for (const point of points) {
        if (run.length && point.t - run.at(-1).t > maxGapMs) {
            runs.push(run);
            run = [];
        }
        run.push(point);
    }
    if (run.length) {
        runs.push(run);
    }
    return runs;
}

/** Index of the point closest to `t` (points ascending by `t`). */
function nearestIndex(points, t) {
    let lo = 0;
    let hi = points.length - 1;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (points[mid].t < t) {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }
    if (lo > 0 && t - points[lo - 1].t < points[lo].t - t) {
        lo--;
    }
    return lo;
}

/** Min (of band minima), max (of band maxima) and count-weighted mean. */
function summarize(points) {
    let min = Infinity;
    let max = -Infinity;
    let weightedSum = 0;
    let totalCount = 0;
    for (const p of points) {
        min = Math.min(min, p.min);
        max = Math.max(max, p.max);
        weightedSum += p.v * p.count;
        totalCount += p.count;
    }
    return {min, max, avg: weightedSum / totalCount, last: points.at(-1)};
}

export class HistoryChart extends Chart {
    // Merged by Lit with the inherited Chart properties (title, subtitle, colorDot, …).
    static properties = {
        unitType: {type: String},   // unit type, e.g. 'temperature' → conversion + labels
        series: {type: Array},      // [{id, name, color, circular: boolean, cumulative: boolean, points: ReadingData[]}]
        timeWindow: {type: Object}, // {start: Date, end: Date, stepMs: number} — the requested window
        axisFormat: {type: Object}, // Intl.DateTimeFormat options for the time axis
        hoverTime: {state: true},   // hovered timestamp in ms, or null
        loading: {type: Boolean},   // data request in flight (dims the plot / shows a loading placeholder)
    };

    static styles = [
        ...Chart.styles,
        css`
            .plot-grid {
                display: grid;
                grid-template-columns: 3rem 1fr;
                grid-template-rows: var(--history-plot-height, 12rem) auto;
                column-gap: 0.5rem;
            }

            .y-axis,
            .x-axis {
                position: relative;
                font-size: 0.7rem;
                color: rgb(148, 163, 184);
            }

            .y-axis span {
                position: absolute;
                right: 0;
                transform: translateY(-50%);
                white-space: nowrap;
            }

            .x-axis {
                grid-column: 2;
                height: 1rem;
                margin-top: 0.375rem;
            }

            .x-axis span {
                position: absolute;
                transform: translateX(-50%);
                white-space: nowrap;
            }

            .x-axis span:first-child {
                transform: none;
            }

            .x-axis span:last-child {
                transform: translateX(-100%);
            }

            .plot {
                position: relative;
                touch-action: pan-y;
                cursor: crosshair;
            }

            /* Beats MetricCard's mobile '.metric-card svg:not(.arrow-icon)' shrink rule. */
            .metric-card .plot .plot-svg {
                display: block;
                width: 100%;
                height: 100%;
                max-width: none;
                max-height: none;
                overflow: visible;
            }

            .plot-svg path,
            .plot-svg line {
                fill: none;
                vector-effect: non-scaling-stroke;
            }

            .plot-svg .band {
                stroke: none;
            }

            .grid {
                stroke: rgba(71, 85, 105, 0.35);
                stroke-width: 1;
            }

            .line {
                stroke-width: 2;
                stroke-linejoin: round;
                stroke-linecap: round;
            }

            .dots,
            .last,
            .hover-dot {
                stroke-linecap: round;
            }

            .dots { stroke-width: 4; }
            .last { stroke-width: 7; }
            .hover-dot { stroke-width: 9; }

            .crosshair {
                stroke: rgba(226, 232, 240, 0.6);
                stroke-width: 1;
            }

            .tooltip {
                position: absolute;
                top: 0;
                transform: translateX(0.5rem);
                pointer-events: none;
                z-index: 1;
                padding: 0.375rem 0.5rem;
                border-radius: 0.5rem;
                border: 1px solid rgba(71, 85, 105, 0.6);
                background: rgba(15, 23, 42, 0.95);
                color: white;
                font-size: 0.75rem;
                white-space: nowrap;
            }

            .tooltip.flip {
                transform: translateX(calc(-100% - 0.5rem));
            }

            .tooltip-time {
                color: rgb(148, 163, 184);
                margin-bottom: 0.25rem;
            }

            .legend {
                display: flex;
                flex-direction: column;
                gap: 0.25rem;
                border-top: 1px solid rgb(51, 65, 85);
                padding-top: 0.75rem;
                font-size: 0.75rem;
                color: rgb(148, 163, 184);
            }

            .legend-row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 0.25rem 0.75rem;
            }

            .legend strong,
            .tooltip strong {
                color: white;
                font-weight: 500;
            }

            .swatch {
                display: inline-block;
                width: 0.625rem;
                height: 0.625rem;
                border-radius: 2px;
                margin-right: 0.25rem;
            }

            .plot-grid.is-loading {
                opacity: 0.5;
                transition: opacity 0.2s ease;
            }

            .empty {
                height: var(--history-plot-height, 12rem);
                display: flex;
                align-items: center;
                justify-content: center;
                color: rgb(148, 163, 184);
                font-size: 0.875rem;
            }

            @media (max-width: 640px) {
                .plot-grid { grid-template-rows: var(--history-plot-height-mobile, 10rem) auto; }
                .empty { height: var(--history-plot-height-mobile, 10rem); }
            }
        `
    ];

    constructor() {
        super();
        // Drop the base demo content; range switching is global (view-controlled).
        this.title = '';
        this.subtitle = '';
        this.data = [];
        this.labels = [];
        this.stats = null;
        this.timeRanges = [];
        this.unitType = null;
        this.series = [];
        this.timeWindow = null;
        this.axisFormat = {};
        this.hoverTime = null;
        this.loading = false;
        this.prepared = [];    // series with converted points (derived)
        this.geometry = null;  // ticks, mapping functions and SVG paths (derived)
    }

    willUpdate(changed) {
        if (changed.has('series') || changed.has('unitType') || changed.has('timeWindow')) {
            this.prepared = this.series.map(series => this.prepareSeries(series));
            this.geometry = this.hasData() ? this.computeGeometry() : null;
            this.hoverTime = null;
        }
    }

    hasData() {
        return Boolean(this.timeWindow) && this.prepared.some(series => series.points.length);
    }

    /**
     * Convert ReadingData into plain display-unit points {t, v, min, max, count}.
     * Cumulative series ignore the bucket extremes (min = max = v): the band and
     * the axis would otherwise span every increase/reset inside a bucket.
     */
    prepareSeries(series) {
        const convert = value => Number(uiConfigManager.convert(value, this.unitType));
        const points = series.points
            .filter(reading => reading.dateUTC && typeof reading.value === 'number')
            .map(reading => {
                const v = convert(reading.value);
                return {
                    t: reading.dateUTC.getTime(),
                    v,
                    min: series.cumulative ? v : convert(reading.minValue ?? reading.value),
                    max: series.cumulative ? v : convert(reading.maxValue ?? reading.value),
                    count: reading.count || 1,
                };
            });
        return {...series, points};
    }

    computeGeometry() {
        const series = this.prepared.filter(s => s.points.length);
        const ticks = series.some(s => s.circular)
            ? CIRCULAR_TICKS
            : valueTicks(
                Math.min(...series.flatMap(s => s.points.map(p => p.min))),
                Math.max(...series.flatMap(s => s.points.map(p => p.max))),
            );
        const lo = ticks[0];
        const hi = ticks.at(-1);
        const t0 = this.timeWindow.start.getTime();
        const span = this.timeWindow.end.getTime() - t0;

        const x = t => ((t - t0) / span) * PLOT_W;
        const y = v => PLOT_H - PLOT_PAD_Y - ((v - lo) / (hi - lo)) * (PLOT_H - 2 * PLOT_PAD_Y);
        const xy = (t, v) => `${x(t).toFixed(1)},${y(v).toFixed(1)}`;
        const dots = points => points.map(p => `M${xy(p.t, p.v)}h0`).join('');

        const paths = series.map(s => {
            const runs = splitAtGaps(s.points, 2 * this.timeWindow.stepMs);
            const lines = runs.filter(run => run.length > 1);
            const isolated = runs.filter(run => run.length === 1).flat();
            return {
                color: s.color,
                band: s.circular || s.cumulative ? '' : lines.map(run =>
                    'M' + run.map(p => xy(p.t, p.max)).join('L')
                    + 'L' + [...run].reverse().map(p => xy(p.t, p.min)).join('L') + 'Z'
                ).join(''),
                line: s.circular ? '' : lines.map(run => 'M' + run.map(p => xy(p.t, p.v)).join('L')).join(''),
                dots: dots(s.circular ? s.points : isolated),
                last: dots([s.points.at(-1)]),
            };
        });

        const timeTicks = Array.from({length: X_TICKS}, (_, i) => t0 + (span * i) / (X_TICKS - 1));
        return {ticks, timeTicks, t0, span, x, y, xy, paths};
    }

    /** Full override — never falls through to the base bar/line demo renderer. */
    renderChartBody() {
        if (this.geometry) {
            return this.renderPlot();
        }
        return html`<div class="empty">${i18n.t(this.loading ? 'LOADING' : 'HISTORY_NO_DATA')}</div>`;
    }

    /** Replaces the base stats row. */
    renderStats() {
        return this.geometry ? this.renderLegend() : nothing;
    }

    renderPlot() {
        const {ticks, timeTicks, t0, span, x, y, paths} = this.geometry;
        const hovered = this.hoveredPoints();

        return html`
            <div class="plot-grid ${this.loading ? 'is-loading' : ''}">
                <div class="y-axis">
                    ${ticks.map(v => html`<span style="top: ${(y(v) / PLOT_H) * 100}%">${Number(v.toFixed(2))}</span>`)}
                </div>
                <div class="plot" @pointermove=${this.onPointerMove} @pointerleave=${this.onPointerLeave}>
                    <svg class="plot-svg" viewBox="0 0 ${PLOT_W} ${PLOT_H}" preserveAspectRatio="none">
                        ${ticks.map(v => svg`<line class="grid" x1="0" x2="${PLOT_W}" y1="${y(v)}" y2="${y(v)}"/>`)}
                        ${timeTicks.map(t => svg`<line class="grid" x1="${x(t)}" x2="${x(t)}" y1="0" y2="${PLOT_H}"/>`)}
                        ${paths.map(p => svg`
                            <path class="band" d="${p.band}" fill="${p.color}" fill-opacity="${BAND_OPACITY}"/>
                            <path class="line" d="${p.line}" stroke="${p.color}"/>
                            <path class="dots" d="${p.dots}" stroke="${p.color}"/>
                            <path class="last" d="${p.last}" stroke="${p.color}"/>
                        `)}
                        ${this.renderCrosshair(hovered)}
                    </svg>
                    ${this.renderTooltip(hovered)}
                </div>
                <div class="x-axis">
                    ${timeTicks.map(t => html`
                        <span style="left: ${((t - t0) / span) * 100}%">${dateFormatter.formatAxis(new Date(t), this.axisFormat)}</span>
                    `)}
                </div>
            </div>
        `;
    }

    /** Nearest point per series to the hovered time; points across a gap are ignored. */
    hoveredPoints() {
        if (this.hoverTime === null) {
            return [];
        }
        return this.prepared
            .filter(series => series.points.length)
            .map(series => ({series, point: series.points[nearestIndex(series.points, this.hoverTime)]}))
            .filter(({point}) => Math.abs(point.t - this.hoverTime) <= this.timeWindow.stepMs);
    }

    renderCrosshair(hovered) {
        if (!hovered.length) {
            return nothing;
        }
        const {x, xy} = this.geometry;
        const t = hovered[0].point.t;
        return svg`
            <line class="crosshair" x1="${x(t)}" x2="${x(t)}" y1="0" y2="${PLOT_H}"/>
            ${hovered.map(({series, point}) => svg`
                <path class="hover-dot" d="M${xy(point.t, point.v)}h0" stroke="${series.color}"/>
            `)}
        `;
    }

    renderTooltip(hovered) {
        if (!hovered.length) {
            return nothing;
        }
        const {t0, span} = this.geometry;
        const t = hovered[0].point.t;
        const left = ((t - t0) / span) * 100;
        return html`
            <div class="tooltip ${left > 50 ? 'flip' : ''}" style="left: ${left}%">
                <div class="tooltip-time">${dateFormatter.formatDateTime(new Date(t))}</div>
                ${hovered.map(({series, point}) => html`
                    <div>
                        <span class="swatch" style="background-color: ${series.color}"></span>
                        ${series.name}: <strong>${this.formatValue(point.v)}</strong>
                    </div>
                `)}
            </div>
        `;
    }

    renderLegend() {
        return html`
            <div class="legend">
                ${this.prepared.filter(series => series.points.length).map(series => {
                    const {min, max, avg, last} = summarize(series.points);
                    return html`
                        <div class="legend-row">
                            <span><span class="swatch" style="background-color: ${series.color}"></span>${series.name}</span>
                            ${series.circular || series.cumulative ? nothing : html`
                                <span>${i18n.t('HISTORY_MIN')} <strong>${this.formatValue(min)}</strong></span>
                                <span>${i18n.t('HISTORY_AVG')} <strong>${this.formatValue(avg)}</strong></span>
                            `}
                            ${series.circular ? nothing : html`
                                <span>${i18n.t('HISTORY_MAX')} <strong>${this.formatValue(max)}</strong></span>
                            `}
                            <span title="${dateFormatter.formatDateTime(new Date(last.t))}">
                                ${i18n.t('HISTORY_LAST')} <strong>${this.formatValue(last.v)}</strong>
                            </span>
                        </div>
                    `;
                })}
            </div>
        `;
    }

    /** Value is already converted; one decimal max, plus unit label. */
    formatValue(value) {
        const label = uiConfigManager.getUnitLabel(this.unitType);
        return `${Number(value.toFixed(1))}${label ? ` ${label}` : ''}`;
    }

    onPointerMove(event) {
        const {left, width} = event.currentTarget.getBoundingClientRect();
        const fraction = Math.min(1, Math.max(0, (event.clientX - left) / width));
        this.hoverTime = this.geometry.t0 + fraction * this.geometry.span;
    }

    onPointerLeave() {
        this.hoverTime = null;
    }
}

customElements.define('history-chart', HistoryChart);
