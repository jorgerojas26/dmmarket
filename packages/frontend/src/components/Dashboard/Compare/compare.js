import { DateTime } from 'luxon';
import { formatCurrency, formatNumber, formatPercent, getReportCurrency } from 'utils/format';

export const MAX_COMPARE_ENTITIES = 3;
export const entityId = (value) => (value == null ? '__none__' : String(value) === '' ? '__empty__' : String(value));
export const ENTITY_COLORS = ['#3b82f6', '#f97316', '#a855f7'];

export const DIMENSION_LABELS = {
    ruta: { plural: 'rutas', defaultExplainBy: 'cliente' },
    cliente: { plural: 'clientes', defaultExplainBy: 'producto' },
    producto: { plural: 'productos', defaultExplainBy: 'cliente' },
    categoria: { plural: 'categorías', defaultExplainBy: 'cliente' },
};

export const EXPLAIN_LABELS = {
    cliente: 'Cliente',
    producto: 'Producto',
    categoria: 'Categoría',
};

export const explainOptions = (dimension) => ['cliente', 'producto', 'categoria'].filter((key) => key !== dimension);

export const METRIC_DEFS = {
    sales: { label: 'Ventas', type: 'currency' },
    profit: { label: 'Utilidad', type: 'currency', financial: true },
    quantity: { label: 'Unidades', type: 'number' },
    invoices: { label: 'Facturas', type: 'count' },
};

export const metricOptions = (financial) =>
    Object.entries(METRIC_DEFS)
        .filter(([, def]) => financial || !def.financial)
        .map(([key, def]) => ({ key, label: def.label }));

export const KPI_DEFS = [
    { key: 'sales', label: 'Ventas', kind: 'currency' },
    { key: 'profit', label: 'Utilidad', kind: 'currency', financial: true },
    { key: 'avgMarginPercent', label: 'Margen', kind: 'points', financial: true },
    { key: 'avgTicket', label: 'Ticket promedio', kind: 'currency' },
    { key: 'invoices', label: 'Facturas', kind: 'count' },
    { key: 'quantity', label: 'Unidades', kind: 'number' },
];

export const compareTheme = {
    axis: {
        ticks: { text: { fill: '#adb5bd', fontSize: 11 }, line: { stroke: '#2f3338' } },
        domain: { line: { stroke: '#2f3338' } },
    },
    grid: { line: { stroke: '#2f3338', strokeDasharray: '4 4' } },
    legends: { text: { fill: '#adb5bd', fontSize: 11 } },
};

export const formatKpiValue = (kind, value) => {
    const number = Number(value ?? 0);
    if (kind === 'currency') return formatCurrency(number);
    if (kind === 'points') return formatPercent(number);
    if (kind === 'count') return formatNumber(Math.round(number));
    return formatNumber(number);
};

export const formatSignedKpi = (kind, value) => {
    const number = Number(value ?? 0);
    if (kind === 'points') {
        const sign = number > 0 ? '+' : number < 0 ? '−' : '';
        return `${sign}${Math.abs(number).toFixed(1)} pp`;
    }
    const sign = number > 0 ? '+' : number < 0 ? '−' : '';
    return `${sign}${formatKpiValue(kind, Math.abs(number))}`;
};

export const formatMetricValue = (metric, value) => {
    const number = Number(value ?? 0);
    const type = METRIC_DEFS[metric]?.type;
    if (type === 'currency') return formatCurrency(number);
    if (type === 'count') return formatNumber(Math.round(number));
    return formatNumber(number);
};

export const formatSignedMetric = (metric, value) => {
    const number = Number(value ?? 0);
    const sign = number > 0 ? '+' : number < 0 ? '−' : '';
    return `${sign}${formatMetricValue(metric, Math.abs(number))}`;
};

export const formatAxisValue = (metric, value) => {
    const number = Number(value ?? 0);
    const type = METRIC_DEFS[metric]?.type;
    if (Math.abs(number) >= 1000) {
        const scaled = `${(number / 1000).toFixed(0)}k`;
        return type === 'currency' ? `${getReportCurrency()} ${scaled}` : scaled;
    }
    if (type === 'currency')
        return formatCurrency(number, 'es-VE', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    return formatNumber(Math.round(number));
};

export const compareDelta = (current, base) => {
    const delta = Number(current ?? 0) - Number(base ?? 0);
    const pct = Number(base) > 0 ? (delta / Number(base)) * 100 : null;
    return { delta, pct };
};

export const formatSignedPercent = (pct) => {
    if (pct == null) return '—';
    const sign = pct > 0 ? '+' : pct < 0 ? '−' : '';
    return `${sign}${formatPercent(Math.abs(pct))}`;
};

export const deltaDirection = (delta) => (delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat');

export const buildTrendBuckets = ({ series, entities, metric, from, to }) => {
    const start = DateTime.fromISO(from);
    const end = DateTime.fromISO(to);
    const days = start.isValid && end.isValid ? Math.round(end.diff(start, 'days').days) + 1 : 0;
    const weekly = days > 60;
    const buckets = new Map();
    for (let index = 0; index < Math.max(days, 0); index += 1) {
        const day = start.plus({ days: index });
        const key = (weekly ? day.startOf('week') : day).toISODate();
        if (!buckets.has(key))
            buckets.set(key, {
                key,
                values: Object.fromEntries(entities.map((entity) => [entity.id, 0])),
            });
    }
    for (const row of series || []) {
        const day = DateTime.fromISO(row.date);
        if (!day.isValid) continue;
        const key = (weekly ? day.startOf('week') : day).toISODate();
        const bucket = buckets.get(key);
        if (!bucket) continue;
        for (const entity of entities) {
            const value = row.values?.[entity.id]?.[metric];
            if (value != null) bucket.values[entity.id] = (bucket.values[entity.id] || 0) + Number(value);
        }
    }
    return { rows: [...buckets.values()], weekly };
};

export const trendDateLabel = (iso, weekly) => {
    const date = DateTime.fromISO(iso);
    if (!date.isValid) return iso;
    return weekly ? `Sem. ${date.toFormat('dd MMM', { locale: 'es' })}` : date.toFormat('dd MMM', { locale: 'es' });
};

export const sampleTickValues = (keys, max = 6) => {
    if (keys.length <= max) return keys;
    const step = Math.ceil(keys.length / max);
    const sampled = keys.filter((_, index) => index % step === 0);
    const last = keys[keys.length - 1];
    if (sampled[sampled.length - 1] !== last) sampled.push(last);
    return sampled;
};
