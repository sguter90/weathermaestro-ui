import {SENSOR_TYPES} from "../config/sensor_types.js";

/**
 * Group enabled sensors by location
 * @param {SensorData[]} sensors
 * @returns {Object<string, SensorData[]>} Sensors keyed by location ('Unknown' if unset)
 */
export function groupSensorsByLocation(sensors) {
    return sensors.reduce((groups, sensor) => {
        if (!sensor.enabled) {
            return groups;
        }
        const location = sensor.location || 'Unknown';
        (groups[location] ??= []).push(sensor);
        return groups;
    }, {});
}

/**
 * Sort sensors by the predefined SENSOR_TYPES order (unknown types last).
 * Returns a new array; the input is not modified.
 * @param {SensorData[]} sensors
 * @returns {SensorData[]}
 */
export function sortSensorsByTypeOrder(sensors) {
    const order = sensor => {
        const index = SENSOR_TYPES.findIndex(type => type.name === sensor.sensorType);
        return index === -1 ? SENSOR_TYPES.length : index;
    };
    return [...sensors].sort((a, b) => order(a) - order(b));
}
