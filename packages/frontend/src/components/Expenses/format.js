import { DateTime } from 'luxon';

export const today = () => DateTime.now().setZone('America/Caracas').toISODate();

export const currentMonth = () => today().slice(0, 7);

export const dateLabel = (value) =>
    value ? DateTime.fromISO(String(value).slice(0, 10)).toFormat('dd MMM yyyy', { locale: 'es' }) : '—';

export const monthLabel = (mes) => {
    const parsed = DateTime.fromFormat(mes, 'yyyy-MM', { locale: 'es' });
    if (!parsed.isValid) return mes;
    const text = parsed.toFormat('MMMM yyyy', { locale: 'es' });
    return text.charAt(0).toUpperCase() + text.slice(1);
};

export const shortMonth = (mes) =>
    DateTime.fromFormat(mes, 'yyyy-MM', { locale: 'es' }).toFormat('MMM', { locale: 'es' });

export const shiftMonth = (mes, delta) =>
    DateTime.fromFormat(mes, 'yyyy-MM').plus({ months: delta }).toFormat('yyyy-MM');

export const monthDay = (diaDelMes, mes) => {
    const days = DateTime.fromFormat(mes, 'yyyy-MM').daysInMonth;
    return Math.min(diaDelMes, days);
};

export const isScheduled = (diaDelMes, mes) => {
    if (mes > currentMonth()) return true;
    if (mes < currentMonth()) return false;
    return monthDay(diaDelMes, mes) > Number(today().slice(8, 10));
};

export const suggestedDate = (diaDelMes, mes) => {
    const iso = `${mes}-${String(monthDay(diaDelMes, mes)).padStart(2, '0')}`;
    return mes === currentMonth() && iso > today() ? today() : iso;
};

export const amountLabel = (value, moneda = 'USD') =>
    `${moneda === 'BsS' ? 'Bs ' : '$'}${Number(value ?? 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const behaviorLabel = (key) => ({ fijo: 'Fijo', variable: 'Variable', mixto: 'Mixto' })[key] || key;

export const behaviorTone = (key) => ({ fijo: 'fixed', variable: 'variable', mixto: 'mixed' })[key] || 'mixed';

export const groupNames = (grupos = []) => Object.fromEntries(grupos.map((group) => [group.key, group.nombre]));

export const behaviorNames = (comportamientos = []) =>
    Object.fromEntries(comportamientos.map((behavior) => [behavior.key, behavior.nombre]));
