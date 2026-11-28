import {router} from "./Router.js";
import {i18n} from "../i18n/i18n.js";
import {apiClient} from "./ApiClient.js";
import {viewManager} from "./ViewManager.js";
import {uiConfigManager} from "./UiConfigManager.js";
import {HistoryChart} from "../components/HistoryChart.js";
import {DEFAULT_HISTORY_RANGE, HISTORY_RANGES, INTERVAL_SECONDS, historyModeFor} from "../config/history_ranges.js";
import {SENSOR_TYPES} from "../config/sensor_types.js";
import {DEFAULT_UNIT_COLOR, UNIT_COLORS} from "../config/units.js";

/**
 * Shared building blocks of the history pages (station history, dashboard history).
 *
 * A "panel entry" is {panel: HistoryChart, stationId, sensor: SensorData, mode: {func, circular?, cumulative?}}.
 * Pages keep them in a Map keyed by anything unique (sensor id, widget id, …).
 */

/** Range from `#/…/history?range=7d`, validated against the config. */
export function readRange() {
    const {range} = router.getQueryParams();
    return Object.hasOwn(HISTORY_RANGES, range ?? '') ? range : DEFAULT_HISTORY_RANGE;
}

/** Update the URL without firing `hashchange` (which would re-run the whole route). */
function writeRange(basePath, range) {
    history.replaceState(null, '', `#${basePath}?range=${range}`);
}

/** Whether the sensor has a type the history panels can render. */
export function isKnownSensorType(sensor) {
    return SENSOR_TYPES.some(type => type.name === sensor.sensorType);
}

/**
 * Create a panel entry for a sensor with a known type.
 * @param {string} stationId
 * @param {SensorData} sensor
 * @param {string} [context] Optional suffix for the subtitle (e.g. the station name)
 */
export function createPanelEntry(stationId, sensor, context = '') {
    const {unitType} = SENSOR_TYPES.find(type => type.name === sensor.sensorType);
    const unitLabel = uiConfigManager.getUnitLabel(unitType);
    const panel = new HistoryChart();
    panel.title = sensor.getDisplayName();
    panel.subtitle = [unitLabel, context].filter(Boolean).join(' · ');
    panel.unitType = unitType;
    panel.colorDot = UNIT_COLORS[unitType] ?? DEFAULT_UNIT_COLOR;
    return {panel, stationId, sensor, mode: historyModeFor(sensor.sensorType)};
}

/** A `.dashboard-section` with a heading and an (empty) chart grid. */
export function createSection(heading) {
    const section = document.createElement('div');
    section.className = 'dashboard-section';
    section.innerHTML = `
        <div class="section-header"><h2></h2></div>
        <div class="widgets-grid widgets-grid--charts"></div>
    `;
    section.querySelector('h2').textContent = heading;
    return {section, grid: section.querySelector('.widgets-grid')};
}

/**
 * Page header with back link, title and the global range switcher.
 * @param {{backHref: string, backLabel: string, title: string, activeRange: string}} options
 */
export function createPageHeader({backHref, backLabel, title, activeRange}) {
    const header = document.createElement('div');
    header.className = 'page-header';
    header.innerHTML = `
        <div>
            <a class="history-back" href="${backHref}"></a>
            <h1></h1>
            <p>${i18n.t('STATION_HISTORY_SUBTITLE')}</p>
        </div>
        <div class="history-range-switcher page-actions">
            ${Object.keys(HISTORY_RANGES).map(range => `
                <button type="button" class="range-btn ${range === activeRange ? 'active' : ''}" data-range="${range}">${range}</button>
            `).join('')}
        </div>
    `;
    header.querySelector('.history-back').textContent = `← ${backLabel}`;
    header.querySelector('h1').textContent = title;
    return header;
}

/** Fetch the history for `range` and hand it to all panels. */
export async function loadRange(panels, range) {
    const {seconds, interval, axisFormat} = HISTORY_RANGES[range];
    const end = new Date();
    const start = new Date(end.getTime() - seconds * 1000);
    const stepMs = INTERVAL_SECONDS[interval] * 1000;

    // One request (set) per station and aggregate function, all in parallel.
    const groups = new Map();
    panels.forEach(({stationId, sensor, mode: {func}}) => {
        const key = `${stationId}|${func}`;
        const group = groups.get(key) ?? {stationId, func, ids: new Set()};
        group.ids.add(sensor.id);
        groups.set(key, group);
    });
    const results = await Promise.all([...groups.values()].map(({stationId, func, ids}) =>
        apiClient.getHistoryReadings(stationId, [...ids], {start, end, interval, func})
    ));

    const readingsBySensor = new Map();
    results.flat().forEach(reading => {
        readingsBySensor.set(reading.sensorId, [...(readingsBySensor.get(reading.sensorId) ?? []), reading]);
    });

    panels.forEach(({panel, sensor, mode}) => {
        panel.timeWindow = {start, end, stepMs};
        panel.axisFormat = axisFormat;
        panel.series = [{
            id: sensor.id,
            name: sensor.getDisplayName(),
            color: panel.colorDot,
            circular: Boolean(mode.circular),
            cumulative: Boolean(mode.cumulative),
            points: readingsBySensor.get(sensor.id) ?? [],
        }];
    });
}

/**
 * Wire the header's range switcher: updates the URL and reloads all panels.
 * @param {HTMLElement} container The `.history-page` container
 * @param {Map} panels Panel entries
 * @param {string} basePath Route path without query, e.g. `/station/<id>/history`
 */
export function bindRangeSwitcher(container, panels, basePath) {
    const switcher = container.querySelector('.history-range-switcher');
    switcher.addEventListener('click', async (event) => {
        const button = event.target.closest('button[data-range]');
        if (!button || button.classList.contains('active') || container.classList.contains('is-loading')) {
            return;
        }
        const range = button.dataset.range;
        writeRange(basePath, range);
        switcher.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === button));
        container.classList.add('is-loading');
        try {
            await loadRange(panels, range);
        } catch (error) {
            console.error('Error loading history', error);
            viewManager.showError(error.message);
        } finally {
            container.classList.remove('is-loading');
        }
    });
}
