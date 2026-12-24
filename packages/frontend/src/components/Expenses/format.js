import { DateTime } from 'luxon';

export const today = () => DateTime.now().setZone('America/Caracas').toISODate();

export const dateLabel = (value) =>
    value ? DateTime.fromISO(String(value).slice(0, 10)).toFormat('dd MMM yyyy', { locale: 'es' }) : '—';

export const shortMonth = (mes) =>
    DateTime.fromFormat(mes, 'yyyy-MM', { locale: 'es' }).toFormat('MMM', { locale: 'es' });

export const amountLabel = (value, moneda = 'USD') =>
    `${moneda === 'BsS' ? 'Bs ' : '$'}${Number(value ?? 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const behaviorLabel = (key) => ({ fijo: 'Fijo', variable: 'Variable', mixto: 'Mixto' })[key] || key;

export const behaviorTone = (key) => ({ fijo: 'fixed', variable: 'variable', mixto: 'mixed' })[key] || 'mixed';

export const groupNames = (grupos = []) => Object.fromEntries(grupos.map((group) => [group.key, group.nombre]));
