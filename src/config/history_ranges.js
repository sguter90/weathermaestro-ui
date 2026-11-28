const DAY = 86400;

/** Seconds per backend aggregation interval. */
export const INTERVAL_SECONDS = {
    '1m': 60,
    '5m': 300,
    '15m': 900,
    '1h': 3600,
    '6h': 6 * 3600,
    '1d': DAY,
    '1w': 7 * DAY,
};

/**
 * Selectable history ranges. Key order = order of the range switcher.
 * `axisFormat` holds Intl.DateTimeFormat options for the time-axis labels,
 * so labels follow the user's locale, timezone and 12/24h setting.
 */
export const HISTORY_RANGES = {
    '24h': {seconds: DAY,       interval: '5m', axisFormat: {hour: '2-digit', minute: '2-digit'}},
    '7d':  {seconds: 7 * DAY,   interval: '1h', axisFormat: {day: '2-digit', month: '2-digit'}},
    '30d': {seconds: 30 * DAY,  interval: '1h', axisFormat: {day: '2-digit', month: '2-digit'}},
    '90d': {seconds: 90 * DAY,  interval: '6h', axisFormat: {day: '2-digit', month: '2-digit'}},
    '1y':  {seconds: 365 * DAY, interval: '1d', axisFormat: {month: '2-digit', year: '2-digit'}},
};

export const DEFAULT_HISTORY_RANGE = '24h';

const CIRCULAR = {func: 'last', circular: true};
const CUMULATIVE = {func: 'max', cumulative: true};

/**
 * Sensor types that are not aggregated with `avg` / drawn with a min/max band.
 * - circular: an arithmetic mean of an angle is meaningless → last value per
 *   bucket, fixed 0–360° axis, dots instead of a line.
 * - cumulative: counters that grow and reset (hourly, daily, …) → counter state
 *   at the end of the bucket (`max`), no band (it would span the whole increase
 *   or reset within a bucket), legend Max / Last only.
 */
export const HISTORY_SENSOR_MODES = {
    'WindDirection': CIRCULAR,
    'WindGustAngle': CIRCULAR,
    'RainfallEvent': CUMULATIVE,
    'RainfallHourly': CUMULATIVE,
    'RainfallDaily': CUMULATIVE,
    'RainfallWeekly': CUMULATIVE,
    'RainfallMonthly': CUMULATIVE,
    'RainfallYearly': CUMULATIVE,
    'RainfallTotal': CUMULATIVE,
};

const DEFAULT_MODE = {func: 'avg'};

/** Aggregation / rendering mode of a sensor type. */
export function historyModeFor(sensorType) {
    return HISTORY_SENSOR_MODES[sensorType] ?? DEFAULT_MODE;
}
