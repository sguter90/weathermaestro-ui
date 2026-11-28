import {viewManager} from "../lib/ViewManager.js";
import {i18n} from "../i18n/i18n.js";
import {apiClient} from "../lib/ApiClient.js";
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
 * Load meta data and sensors of every station referenced by the dashboard.
 * A station that fails to load is skipped (its widgets are left out).
 * @returns {Promise<Map<string, {station: StationData, sensors: SensorData[]}>>}
 */
async function loadStations(stationIds) {
    const entries = await Promise.all(stationIds.map(async stationId => {
        try {
            const [station, sensors] = await Promise.all([
                apiClient.getStationMeta(stationId),
                apiClient.getStationSensors(stationId),
            ]);
            return [stationId, {station, sensors}];
        } catch (error) {
            console.error(`Error loading station ${stationId} for dashboard history`, error);
            return null;
        }
    }));
    return new Map(entries.filter(Boolean));
}

/**
 * Create one panel per sensor widget, grouped by dashboard section (in dashboard order).
 * Widgets whose station/sensor cannot be resolved are skipped; empty sections are left out.
 * @returns {{sections: HTMLElement[], panels: Map<string, object>}} Panels keyed by widget id
 */
function createPanels(dashboardSections, stations) {
    const panels = new Map();
    const showStationName = stations.size > 1;

    const sections = dashboardSections.map(dashboardSection => {
        const {section, grid} = createSection(dashboardSection.name);
        (dashboardSection.widgets || []).forEach(widget => {
            const stationEntry = stations.get(widget.stationId);
            const sensor = stationEntry?.sensors.find(s => s.id === widget.sensorId);
            if (!sensor || !isKnownSensorType(sensor)) {
                return;
            }
            const context = showStationName ? stationEntry.station.getDisplayName() : '';
            const entry = createPanelEntry(widget.stationId, sensor, context);
            grid.appendChild(entry.panel);
            panels.set(widget.id, entry);
        });
        return grid.childElementCount ? section : null;
    }).filter(Boolean);

    return {sections, panels};
}

/**
 * Main render function for DashboardHistoryView
 */
export async function renderDashboardHistoryView(params) {
    viewManager.showLoading(i18n.t('HISTORY_LOADING'));

    const {id} = params;

    try {
        const dashboard = await apiClient.getDashboard(id);
        const dashboardSections = dashboard.getSections();
        const stationIds = [...new Set(dashboardSections
            .flatMap(section => section.widgets || [])
            .map(widget => widget.stationId)
            .filter(Boolean))];

        const stations = await loadStations(stationIds);
        const {sections, panels} = createPanels(dashboardSections, stations);
        if (panels.size === 0) {
            viewManager.showError(i18n.t('HISTORY_NO_WIDGETS'));
            return;
        }

        const activeRange = readRange();
        const container = document.createElement('div');
        container.className = 'page-container history-page';
        container.append(createPageHeader({
            backHref: `/#/dashboard/${dashboard.id}`,
            backLabel: i18n.t('BACK_TO_DASHBOARD'),
            title: dashboard.name,
            activeRange,
        }), ...sections);

        await loadRange(panels, activeRange);
        viewManager.render(container);
        bindRangeSwitcher(container, panels, `/dashboard/${dashboard.id}/history`);
    } catch (error) {
        console.error('Error rendering dashboard history view', error);
        viewManager.showError(error.message);
    }
}
