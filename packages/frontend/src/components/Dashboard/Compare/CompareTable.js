import { useEffect, useMemo, useState } from 'react';
import PanelHelpTitle from '../PanelHelpTitle';
import { ENTITY_COLORS, EXPLAIN_LABELS, formatMetricValue, formatSignedMetric, formatSignedPercent } from './compare';

const PAGE_SIZE = 25;

const CompareTable = ({ entities, breakdown, loading, metric, metricLabel, explainBy, baseId, compareId }) => {
    const [search, setSearch] = useState('');
    const [sort, setSort] = useState({ key: 'delta', desc: true });
    const [visible, setVisible] = useState(PAGE_SIZE);

    useEffect(() => {
        setVisible(PAGE_SIZE);
    }, [explainBy, metric, search, compareId]);

    const baseEntity = entities.find((entity) => entity.id === baseId) || entities[0];
    const compareEntity = entities.find((entity) => entity.id === compareId) || entities[1];

    const rows = useMemo(
        () =>
            (breakdown || []).map((row) => {
                const values = Object.fromEntries(
                    entities.map((entity) => [entity.id, Number(row.values?.[entity.id]?.[metric] ?? 0)]),
                );
                const base = values[baseEntity?.id] ?? 0;
                const current = values[compareEntity?.id] ?? 0;
                const delta = current - base;
                return {
                    id: row.id,
                    name: row.name,
                    values,
                    base,
                    delta,
                    pct: base > 0 ? (delta / base) * 100 : null,
                };
            }),
        [breakdown, entities, baseEntity?.id, compareEntity?.id, metric],
    );

    const sorted = useMemo(() => {
        const term = search.trim().toLocaleLowerCase('es');
        const filtered = rows.filter((row) => row.name.toLocaleLowerCase('es').includes(term));
        const compare = (first, second) => {
            if (sort.key === 'name') return first.name.localeCompare(second.name, 'es');
            if (sort.key === 'delta') return Math.abs(first.delta) - Math.abs(second.delta);
            if (sort.key === 'pct') return (first.pct ?? -Infinity) - (second.pct ?? -Infinity);
            const entityId = sort.key.slice('entity:'.length);
            return (first.values[entityId] || 0) - (second.values[entityId] || 0);
        };
        return [...filtered].sort((first, second) => (sort.desc ? -compare(first, second) : compare(first, second)));
    }, [rows, search, sort]);

    const shown = sorted.slice(0, visible);

    const toggleSort = (key) => {
        setSort((current) => (current.key === key ? { key, desc: !current.desc } : { key, desc: true }));
    };

    const sortIndicator = (key) => (sort.key === key ? (sort.desc ? ' ▼' : ' ▲') : '');
    const ariaSort = (key) => (sort.key === key ? (sort.desc ? 'descending' : 'ascending') : 'none');

    const headerButton = (key, label) => (
        <button type="button" className="compare-table-sort" onClick={() => toggleSort(key)}>
            {label}
            <span aria-hidden="true">{sortIndicator(key)}</span>
        </button>
    );

    return (
        <section className="compare-section">
            <div className="compare-section-head">
                <PanelHelpTitle
                    title={`Detalle por ${EXPLAIN_LABELS[explainBy].toLowerCase()}`}
                    help={{
                        que: `Valor de ${metricLabel.toLowerCase()} de cada ${EXPLAIN_LABELS[explainBy].toLowerCase()} en cada entidad y su diferencia contra la base (${baseEntity?.name}).`,
                        leer: 'Ordena por cualquier columna; la diferencia y el porcentaje se calculan contra la base. Un guion significa que la base no tiene valor para calcular el porcentaje.',
                        servir: 'Encontrar las filas exactas que explican la brecha y llevarlas a la conversación.',
                    }}
                />
                <div className="compare-controls">
                    <input
                        type="search"
                        className="compare-table-search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder={`Buscar ${EXPLAIN_LABELS[explainBy].toLowerCase()}…`}
                        aria-label={`Buscar ${EXPLAIN_LABELS[explainBy].toLowerCase()}`}
                    />
                </div>
            </div>
            {loading ? (
                <div className="compare-empty">Cargando detalle…</div>
            ) : sorted.length === 0 ? (
                <div className="compare-empty">Sin datos para mostrar.</div>
            ) : (
                <>
                    <div className="compare-table-wrap">
                        <table className="compare-table">
                            <thead>
                                <tr>
                                    <th aria-sort={ariaSort('name')}>
                                        {headerButton('name', EXPLAIN_LABELS[explainBy])}
                                    </th>
                                    {entities.map((entity, index) => (
                                        <th key={entity.id} aria-sort={ariaSort(`entity:${entity.id}`)}>
                                            <button
                                                type="button"
                                                className="compare-table-sort"
                                                onClick={() => toggleSort(`entity:${entity.id}`)}
                                            >
                                                <span
                                                    className="compare-entity-dot"
                                                    style={{ background: ENTITY_COLORS[index % ENTITY_COLORS.length] }}
                                                />
                                                {entity.name}
                                                <span aria-hidden="true">{sortIndicator(`entity:${entity.id}`)}</span>
                                            </button>
                                        </th>
                                    ))}
                                    <th aria-sort={ariaSort('delta')}>
                                        {headerButton('delta', `Δ vs ${baseEntity?.name || 'base'}`)}
                                    </th>
                                    <th aria-sort={ariaSort('pct')}>{headerButton('pct', '% vs base')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {shown.map((row) => (
                                    <tr key={row.id}>
                                        <td className="compare-table-name">{row.name}</td>
                                        {entities.map((entity) => (
                                            <td key={entity.id} className="compare-table-number">
                                                {formatMetricValue(metric, row.values[entity.id] ?? 0)}
                                            </td>
                                        ))}
                                        <td
                                            className={`compare-table-number ${row.delta > 0 ? 'up' : row.delta < 0 ? 'down' : ''}`}
                                        >
                                            {formatSignedMetric(metric, row.delta)}
                                        </td>
                                        <td className="compare-table-number">{formatSignedPercent(row.pct)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="compare-table-footer">
                        <span>
                            Mostrando {shown.length} de {sorted.length}
                        </span>
                        {sorted.length > visible && (
                            <button
                                type="button"
                                className="compare-btn"
                                onClick={() => setVisible((current) => current + PAGE_SIZE)}
                            >
                                Mostrar más
                            </button>
                        )}
                    </div>
                </>
            )}
        </section>
    );
};

export default CompareTable;
