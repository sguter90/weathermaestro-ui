import {viewManager} from "../lib/ViewManager.js";
import {i18n} from "../i18n/i18n.js";
import {apiClient} from "../lib/ApiClient.js";
import {groupSensorsByLocation, sortSensorsByTypeOrder} from "../lib/SensorUtils.js";
import {
    bindRangeSwitcher,
    createPageHeader,
    createPanelEntry,
    createSection,
    isKnownSensorType,
    loadRange,
    readRange,
} from "../lib/HistoryPage.js";

/**
 * Create one panel per enabled sensor with a known type, grouped by location.
 * @returns {{sections: HTMLElement[], panels: Map<string, object>}} Panels keyed by sensor id
 */
function createPanels(stationId, sensors) {
    const panels = new Map();

    const sections = Object.entries(groupSensorsByLocation(sensors.filter(isKnownSensorType))).map(([location, locationSensors]) => {
        const {section, grid} = createSection(location);
        sortSensorsByTypeOrder(locationSensors).forEach(sensor => {
            const entry = createPanelEntry(stationId, sensor);
            grid.appendChild(entry.panel);
            panels.set(sensor.id, entry);
        });
        return section;
    });

    return {sections, panels};
}

/**
 * Main render function for StationHistoryView
 */
export async function renderStationHistoryView(params) {
    viewManager.showLoading(i18n.t('HISTORY_LOADING'));

    const {id} = params;

    try {
        const [station, sensors] = await Promise.all([
            apiClient.getStationMeta(id),
            apiClient.getStationSensors(id),
        ]);

        const {sections, panels} = createPanels(station.id, sensors);
        if (panels.size === 0) {
            viewManager.showError(i18n.t('HISTORY_NO_SENSORS'));
            return;
        }

        const activeRange = readRange();
        const container = document.createElement('div');
        container.className = 'page-container history-page';
        container.append(createPageHeader({
            backHref: `/#/station/${station.id}`,
            backLabel: i18n.t('BACK_TO_STATION'),
            title: station.getDisplayName(),
            activeRange,
        }), ...sections);

        await loadRange(panels, activeRange);
        viewManager.render(container);
        bindRangeSwitcher(container, panels, `/station/${station.id}/history`);
    } catch (error) {
        console.error('Error rendering station history view', error);
        viewManager.showError(error.message);
    }
}
