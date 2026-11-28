import {viewManager} from "../lib/ViewManager.js";
import {i18n} from "../i18n/i18n.js";
import {apiClient} from "../lib/ApiClient.js";
import {dateFormatter} from "../lib/DateFormatter.js";
import {MetricReader} from "../lib/MetricReader.js";
import {SensorGroup} from "../components/SensorGroup.js";
import {SENSOR_TYPES, SENSOR_GROUPS} from "../config/sensor_types.js";
import {StationStatus, STATUS_ACTIVE, STATUS_DELAYED, STATUS_OFFLINE} from "../components/StationStatus.js";
import {uiConfigManager} from "../lib/UiConfigManager.js";
import {groupSensorsByLocation, sortSensorsByTypeOrder} from "../lib/SensorUtils.js";
import {withHistoryTrigger} from "../components/HistoryModal.js";

/**
 * Get sensors grouped by category
 * @param {Array} sensors - Array of SensorData objects
 * @param {Array} latestData - Array of ReadingData objects
 * @returns {Object} Grouped sensors by category
 */
function getSensorsByCategory(sensors, latestData) {
    const grouped = {};

    Object.entries(SENSOR_GROUPS).forEach(([key, config]) => {
        grouped[key] = {
            ...config,
            sensors: []
        };

        config.types.forEach(sensorType => {
            /** @type {SensorData} */
            const sensor = sensors.find(s => s.sensorType === sensorType);
            if (sensor && sensor.enabled) {
                const reading = latestData.find(r => r.sensorId === sensor.id);
                if (reading) {
                    const sensorConfig = SENSOR_TYPES.find(t => t.name === sensorType);
                    grouped[key].sensors.push({
                        label: sensorConfig?.title || sensor.getDisplayName(),
                        value: uiConfigManager.convert(reading.value, sensorConfig.unitType) + ' ' + uiConfigManager.getUnitLabel(sensorConfig.unitType),
                        unit: sensor.unit || '',
                        type: sensorType
                    });
                }
            }
        });
    });

    // Filter out empty groups
    return Object.fromEntries(
        Object.entries(grouped).filter(([_, group]) => group.sensors.length > 0)
    );
}

/**
 * Main render function for StationDetailView
 */
export async function renderStationDetailView(params) {
    viewManager.showLoading('Loading station...');

    const {id} = params;

    try {
        const station = await apiClient.getStation(id);

        if (!station) {
            viewManager.showError(i18n.t('STATION_NOT_FOUND') || 'Station not found');
            return;
        }

        const hasData = station.latestData !== null && station.latestData.length > 0;

        if (!hasData) {
            viewManager.showError(i18n.t('STATION_NO_DATA') || 'Station has no data available');
            return;
        }

        const metricReader = new MetricReader(station.sensors, station.latestData);

        const container = document.createElement('div');
        container.className = 'page-container';

        // Header Section
        container.innerHTML = `
            <div class="page-header">
                <div>
                    <div class="page-title-row">
                        <h1 class="page-header">${station.getDisplayName()}</h1>
                        <div class="station-status-section"></div>
                    </div>
                    <p>${i18n.t('LAST_UPDATE') || 'Last Update'}: ${hasData ? dateFormatter.formatDateTime(new Date(station.latestData[0].dateUTC)) : 'N/A'}</p>
                </div>
                <div class="station-actions page-actions"></div>
            </div>
        `;

        const status = station.isActive() ? STATUS_ACTIVE : hasData ? STATUS_DELAYED : STATUS_OFFLINE;
        const statusElement = new StationStatus();
        statusElement.status = status;
        container.querySelector('.station-status-section').appendChild(statusElement);

        const historyLink = document.createElement('a');
        historyLink.className = 'btn-secondary';
        historyLink.href = `/#/station/${station.id}/history`;
        historyLink.innerHTML = `
            <svg class="icon-medium btn-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3v18h18"/>
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 14l3-3 3 3 5-6"/>
            </svg>
            <span>${i18n.t('VIEW_HISTORY')}</span>
        `;
        container.querySelector('.station-actions').appendChild(historyLink);

        // Group and sort sensors
        const groupedSensors = groupSensorsByLocation(station.sensors);

        // Render sensor sections
        Object.entries(groupedSensors).forEach(([location, sensors]) => {
            const sortedSensors = sortSensorsByTypeOrder(sensors);

            // Create section for location
            const section = document.createElement('div');
            section.className = 'dashboard-section';

            // Section header
            const header = document.createElement('div');
            header.className = 'section-header';

            const title = document.createElement('h2');
            title.textContent = location;
            header.appendChild(title);

            section.appendChild(header);

            // Sensors grid
            const sensorsGrid = document.createElement('div');
            sensorsGrid.className = 'widgets-grid';

            // Render widgets for each sensor
            sortedSensors.forEach(sensor => {
                const widget = metricReader.createComponent(sensor);
                if (widget) {
                    sensorsGrid.appendChild(withHistoryTrigger(widget, station.id, sensor));
                }
            });

            section.appendChild(sensorsGrid);

            // ============================================================================
            // SENSOR GROUPS (Tabular View)
            // ============================================================================
            const sensorsByCategory = getSensorsByCategory(sensors, station.latestData);

            if (Object.keys(sensorsByCategory).length > 0) {
                const groupsGrid = document.createElement('div');
                // SensorGroups keep a single-column (full-width) layout on mobile,
                // while the individual metric widgets above use two columns.
                groupsGrid.className = 'widgets-grid widgets-grid--groups';

                Object.values(sensorsByCategory).forEach(groupConfig => {
                    const groupWidget = new SensorGroup();
                    groupWidget.title = groupConfig.title;
                    groupWidget.icon = groupConfig.icon;
                    groupWidget.iconColor = groupConfig.iconColor;
                    groupWidget.sensors = groupConfig.sensors;

                    groupsGrid.appendChild(groupWidget);
                });

                section.appendChild(groupsGrid);
            }

            container.appendChild(section);
        });

        viewManager.render(container);
    } catch (error) {
        console.error('Error rendering station detail view', error);
        viewManager.showError(error.message);
    }
}

/**
 * Handle reload/refresh of the station detail view.
 * Used as the pull-to-refresh callback for the station detail route.
 * @param {Object} params - Route params containing the station id
 */
export async function handleReloadStation(params) {
    return renderStationDetailView(params);
}
