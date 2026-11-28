import {i18n} from "../i18n/i18n.js";
import {createPanelEntry, isKnownSensorType, loadRange} from "../lib/HistoryPage.js";
import {DEFAULT_HISTORY_RANGE, HISTORY_RANGES} from "../config/history_ranges.js";

const HISTORY_ICON = `
    <svg class="icon-medium" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3v18h18"/>
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 14l3-3 3 3 5-6"/>
    </svg>
`;

/**
 * Open a modal with the history chart of a single sensor.
 * The chart's own range buttons switch the range; the modal closes on ✕,
 * backdrop click, Escape and on any route change (e.g. "Open full history").
 * @param {string} stationId
 * @param {SensorData} sensor
 */
export function openHistoryModal(stationId, sensor) {
    let range = DEFAULT_HISTORY_RANGE;

    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay history-modal-overlay';
    overlay.innerHTML = `
        <div class="history-modal" role="dialog" aria-modal="true">
            <div class="history-modal-toolbar">
                <a class="history-modal-link"></a>
                <button type="button" class="close-btn">
                    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
                    </svg>
                </button>
            </div>
        </div>
    `;
    const modal = overlay.querySelector('.history-modal');
    const link = overlay.querySelector('.history-modal-link');
    const closeBtn = overlay.querySelector('.close-btn');
    link.textContent = `${i18n.t('OPEN_FULL_HISTORY')} →`;
    closeBtn.setAttribute('aria-label', i18n.t('CLOSE'));

    const entry = createPanelEntry(stationId, sensor);
    const {panel} = entry;
    panel.timeRanges = Object.keys(HISTORY_RANGES);
    panel.activeTimeRange = range;
    modal.setAttribute('aria-label', panel.title);
    modal.appendChild(panel);
    const panels = new Map([[sensor.id, entry]]);

    const updateLink = () => {
        link.href = `/#/station/${stationId}/history?range=${range}`;
    };

    const load = async () => {
        const requested = range;
        panel.loading = true;
        try {
            await loadRange(panels, requested);
        } catch (error) {
            console.error('Error loading sensor history', error);
            panel.series = [];
        } finally {
            if (requested === range) {
                panel.loading = false;
            }
        }
    };

    const close = () => {
        overlay.remove();
        document.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('hashchange', close);
    };
    const onKeyDown = (event) => {
        if (event.key === 'Escape') {
            close();
        }
    };

    overlay.addEventListener('click', (event) => {
        if (event.target === overlay) {
            close();
        }
    });
    closeBtn.addEventListener('click', close);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('hashchange', close);

    panel.addEventListener('time-range-changed', (event) => {
        range = event.detail.range;
        updateLink();
        load();
    });

    updateLink();
    document.body.appendChild(overlay);
    closeBtn.focus();
    load();
}

/**
 * Wrap a metric widget so it opens the sensor's history modal: a small chart
 * icon (accessible trigger) plus a click on the whole card.
 * Returns the widget unchanged if the sensor type has no history chart.
 * @param {HTMLElement} widget The metric component
 * @param {string} stationId
 * @param {SensorData} sensor The widget's main sensor
 * @param {HTMLElement} [container] Existing wrapper to use (e.g. dashboard `.widget-container`)
 * @returns {HTMLElement} The element to insert into the grid
 */
export function withHistoryTrigger(widget, stationId, sensor, container = null) {
    if (!isKnownSensorType(sensor)) {
        return container ?? widget;
    }

    const wrapper = container ?? document.createElement('div');
    wrapper.classList.add('widget-container', 'has-history');
    if (!wrapper.contains(widget)) {
        wrapper.appendChild(widget);
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'widget-history-btn';
    button.setAttribute('aria-label', i18n.t('SHOW_HISTORY'));
    button.title = i18n.t('SHOW_HISTORY');
    button.innerHTML = HISTORY_ICON;
    wrapper.appendChild(button);

    wrapper.addEventListener('click', (event) => {
        // Other controls on the card (e.g. the dashboard delete button) keep their own behaviour.
        if (event.target.closest('button') && event.target.closest('button') !== button) {
            return;
        }
        openHistoryModal(stationId, sensor);
    });

    return wrapper;
}
