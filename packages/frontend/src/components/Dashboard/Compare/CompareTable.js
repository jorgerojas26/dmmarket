import { useEffect, useMemo, useState } from 'react';
import PanelHelpTitle from '../PanelHelpTitle';
import { ENTITY_COLORS, EXPLAIN_LABELS, formatMetricValue, formatSignedMetric, formatSignedPercent } from './compare';

const PAGE_SIZE = 25;
const SKELETON_KEYS = ['s1', 's2', 's3', 's4', 's5', 's6'];

const CompareTable = ({ entities, breakdown, loading, metric, metricLabel, explainBy }) => {
    const baseEntity = entities[0];
    const nonBase = entities.slice(1);
    const defaultSort = useMemo(
        () => ({ key: nonBase.length ? `delta:${nonBase[0].id}` : 'name', desc: true }),
        [nonBase],
    );
    const [search, setSearch] = useState('');
    const [sort, setSort] = useState(defaultSort);
    const [visible, setVisible] = useState(PAGE_SIZE);

    useEffect(() => {
        setVisible(PAGE_SIZE);
    }, [explainBy, metric, search]);

    const rows = useMemo(
        () =>
            (breakdown || []).map((row) => ({
                id: row.id,
                name: row.name,
                values: Object.fromEntries(
                    entities.map((entity) => [entity.id, Number(row.values?.[entity.id]?.[metric] ?? 0)]),
                ),
            })),
        [breakdown, entities, metric],
    );

    const entityValue = (row, entityId) => row.values[entityId] || 0;
    const deltaAgainstBase = (row, entityId) => {
        const base = baseEntity ? entityValue(row, baseEntity.id) : 0;
        const delta = entityValue(row, entityId) - base;
        return { delta, pct: base > 0 ? (delta / base) * 100 : null };
    };

    const sortableKeys = useMemo(
        () =>
            new Set([
                'name',
                ...entities.map((entity) => `entity:${entity.id}`),
                ...nonBase.map((entity) => `delta:${entity.id}`),
            ]),
        [entities, nonBase],
    );
    const activeSort = sortableKeys.has(sort.key) ? sort : defaultSort;

    const sorted = useMemo(() => {
        const term = search.trim().toLocaleLowerCase('es');
        const filtered = rows.filter((row) => row.name.toLocaleLowerCase('es').includes(term));
        const compare = (first, second) => {
            if (activeSort.key === 'name') return first.name.localeCompare(second.name, 'es');
            if (activeSort.key.startsWith('delta:')) {
                const entityId = activeSort.key.slice('delta:'.length);
                return (
                    Math.abs(deltaAgainstBase(first, entityId).delta) -
                    Math.abs(deltaAgainstBase(second, entityId).delta)
                );
            }
            const entityId = activeSort.key.slice('entity:'.length);
            return entityValue(first, entityId) - entityValue(second, entityId);
        };
        return [...filtered].sort((first, second) =>
            activeSort.desc ? -compare(first, second) : compare(first, second),
        );
    }, [rows, search, activeSort, baseEntity]);

    const shown = sorted.slice(0, visible);

    const toggleSort = (key) => {
        setSort((current) => {
            const active = sortableKeys.has(current.key) ? current : defaultSort;
            return active.key === key ? { key, desc: !active.desc } : { key, desc: true };
        });
    };

    const sortIndicator = (key) => (activeSort.key === key ? (activeSort.desc ? ' ▼' : ' ▲') : '');
    const ariaSort = (key) => (activeSort.key === key ? (activeSort.desc ? 'descending' : 'ascending') : 'none');

    const explainLabel = EXPLAIN_LABELS[explainBy].toLowerCase();
    const headerRow = (
        <tr>
            <th aria-sort={ariaSort('name')}>
                <button type="button" className="compare-table-sort" onClick={() => toggleSort('name')}>
                    {EXPLAIN_LABELS[explainBy]}
                    <span aria-hidden="true">{sortIndicator('name')}</span>
                </button>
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
            {nonBase.map((entity) => (
                <th key={entity.id} aria-sort={ariaSort(`delta:${entity.id}`)}>
                    <button
                        type="button"
                        className="compare-table-sort is-stacked"
                        onClick={() => toggleSort(`delta:${entity.id}`)}
                    >
                        <span className="compare-table-sort-main">
                            Δ {entity.name}
                            <span aria-hidden="true">{sortIndicator(`delta:${entity.id}`)}</span>
                        </span>
                        <span className="compare-table-sort-sub">vs {baseEntity?.name}</span>
                    </button>
                </th>
            ))}
        </tr>
    );

    return (
        <section className="compare-section">
            <div className="compare-section-head">
                <PanelHelpTitle
                    title={`Detalle por ${explainLabel}`}
                    help={{
                        que: `Valor de ${metricLabel.toLowerCase()} de cada ${explainLabel} en cada entidad y su diferencia contra la base (${baseEntity?.name}).`,
                        leer: 'Cada columna Δ compara esa entidad contra la base y muestra el monto y el porcentaje. Un guion significa que la base no tiene valor para calcular el porcentaje. Ordena por cualquier columna.',
                        servir: 'Encontrar las filas exactas que explican la brecha y llevarlas a la conversación.',
                    }}
                />
                <div className="compare-controls">
                    <input
                        type="search"
                        className="compare-table-search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder={`Buscar ${explainLabel}…`}
                        aria-label={`Buscar ${explainLabel}`}
                    />
                </div>
            </div>
            {loading ? (
                <div className="compare-table-wrap" aria-busy="true">
                    <span className="compare-sr-only" role="status">
                        Cargando detalle…
                    </span>
                    <table className="compare-table compare-skeleton-table">
                        <thead>{headerRow}</thead>
                        <tbody>
                            {SKELETON_KEYS.map((key, row) => (
                                <tr key={key}>
                                    <td className="compare-table-name">
                                        <span
                                            className="compare-skeleton"
                                            style={{ width: 120 + ((row * 23) % 80), height: 10 }}
                                        />
                                    </td>
                                    {entities.map((entity) => (
                                        <td key={entity.id} className="compare-table-number">
                                            <span className="compare-skeleton" style={{ width: 58, height: 10 }} />
                                        </td>
                                    ))}
                                    {nonBase.map((entity) => (
                                        <td key={entity.id} className="compare-table-number">
                                            <span className="compare-skeleton" style={{ width: 96, height: 10 }} />
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : sorted.length === 0 ? (
                <div className="compare-empty">Sin datos para mostrar.</div>
            ) : (
                <>
                    <div className="compare-table-wrap">
                        <table className="compare-table">
                            <thead>{headerRow}</thead>
                            <tbody>
                                {shown.map((row) => (
                                    <tr key={row.id}>
                                        <td className="compare-table-name">{row.name}</td>
                                        {entities.map((entity) => (
                                            <td key={entity.id} className="compare-table-number">
                                                {formatMetricValue(metric, entityValue(row, entity.id))}
                                            </td>
                                        ))}
                                        {nonBase.map((entity) => {
                                            const { delta, pct } = deltaAgainstBase(row, entity.id);
                                            if (Math.abs(delta) < 0.005)
                                                return (
                                                    <td key={entity.id} className="compare-table-number">
                                                        <span className="compare-delta flat">—</span>
                                                    </td>
                                                );
                                            const direction = delta > 0 ? 'up' : 'down';
                                            return (
                                                <td key={entity.id} className="compare-table-number">
                                                    <span className={`compare-delta ${direction}`}>
                                                        <span className="compare-delta-main">
                                                            <span aria-hidden="true">
                                                                {direction === 'up' ? '▲' : '▼'}
                                                            </span>{' '}
                                                            {formatSignedMetric(metric, delta)}
                                                        </span>
                                                        <span className="compare-delta-sub">
                                                            {formatSignedPercent(pct)}
                                                        </span>
                                                    </span>
                                                </td>
                                            );
                                        })}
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
