import { useMemo, useState } from 'react';
import { formatPercent } from 'utils/format';
import PanelHelpTitle from '../PanelHelpTitle';
import { DIMENSION_LABELS, ENTITY_COLORS, EXPLAIN_LABELS, EXPLAIN_PLURALS, formatMetricValue } from './compare';

const TOP_N = 5;
const OTHER_LABELS = {
    ruta: 'la otra ruta',
    cliente: 'el otro cliente',
    producto: 'el otro producto',
    categoria: 'la otra categoría',
};

const CompareTopEntities = ({
    dimension,
    baseEntity,
    compareEntity,
    breakdown,
    loading,
    metric,
    metricLabel,
    explainBy,
    explainByOptions,
    onExplainByChange,
}) => {
    const [highlightId, setHighlightId] = useState(null);
    const rankings = useMemo(() => {
        const pair = [baseEntity, compareEntity].filter(Boolean);
        return pair.map((entity) => {
            const list = (breakdown || [])
                .map((row) => ({
                    id: row.id,
                    name: row.name,
                    value: Number(row.values?.[entity.id]?.[metric] ?? 0),
                    clients: row.values?.[entity.id]?.clients ?? null,
                }))
                .filter((row) => row.value > 0)
                .sort((first, second) => second.value - first.value || first.name.localeCompare(second.name, 'es'));
            return {
                entity,
                list,
                rankById: new Map(list.map((row, index) => [row.id, index + 1])),
                valueById: new Map(
                    (breakdown || []).map((row) => [row.id, Number(row.values?.[entity.id]?.[metric] ?? 0)]),
                ),
                total: Number(entity.kpis?.[metric] ?? 0),
            };
        });
    }, [baseEntity, compareEntity, breakdown, metric]);

    const plural = EXPLAIN_PLURALS[explainBy];
    const singular = DIMENSION_LABELS[dimension]?.singular || 'entidad';
    const title = `Mejores ${plural} de cada ${singular}`;
    const topLists = rankings.map((ranking) => ranking.list.slice(0, TOP_N));
    const shares = topLists.flatMap((list, index) =>
        list.map((row) => (rankings[index].total > 0 ? (row.value / rankings[index].total) * 100 : 0)),
    );
    const maxShare = Math.max(0, ...shares) || 1;

    const baseTopIds = new Set((topLists[0] || []).map((row) => row.id));
    const topOverlap = (topLists[1] || []).filter((row) => baseTopIds.has(row.id)).length;
    const otherLabel = OTHER_LABELS[dimension] || 'la otra columna';

    const catalog = useMemo(() => {
        const sides = {
            base: { count: 0, total: 0, items: [] },
            target: { count: 0, total: 0, items: [] },
        };
        if (!breakdown || !baseEntity || !compareEntity) return sides;
        for (const row of breakdown) {
            const baseSales = Number(row.values?.[baseEntity.id]?.sales ?? 0);
            const targetSales = Number(row.values?.[compareEntity.id]?.sales ?? 0);
            if (baseSales > 0 === targetSales > 0) continue;
            const isBase = baseSales > 0;
            const side = isBase ? sides.base : sides.target;
            const entityId = isBase ? baseEntity.id : compareEntity.id;
            const amount = Number(row.values?.[entityId]?.[metric] ?? 0);
            side.count += 1;
            side.total += amount;
            side.items.push({ id: row.id, name: row.name, amount });
        }
        for (const side of [sides.base, sides.target])
            side.items.sort(
                (first, second) => second.amount - first.amount || first.name.localeCompare(second.name, 'es'),
            );
        return sides;
    }, [breakdown, baseEntity, compareEntity, metric]);

    const exclusiveTitle = (side, entity, other) => {
        if (!side.count) return `Sin ${plural} con ventas solo en ${entity?.name}.`;
        const sample = side.items
            .slice(0, 3)
            .map((item) => `${item.name} (${formatMetricValue(metric, item.amount)})`)
            .join(', ');
        return `Solo con ventas en ${entity?.name} y sin ventas en ${other?.name}: ${sample}${
            side.count > 3 ? '…' : ''
        }`;
    };

    return (
        <section className="compare-section">
            <div className="compare-section-head">
                <PanelHelpTitle
                    title={title}
                    help={{
                        que: `Top ${TOP_N} de ${plural} por ${metricLabel.toLowerCase()} en cada entidad, comparados por participación (%) dentro de su propia entidad.`,
                        leer: `Las barras muestran la participación de cada fila en el total de su entidad, así se comparan entidades de distinto tamaño. El punto de color con # indica el puesto de la fila en ${otherLabel}; «Solo aquí» significa que no tiene ventas en ${otherLabel}. Pasa el cursor por una fila para ubicar su par en la otra columna.`,
                        servir: `Ver qué ${plural} empujan cada entidad y cuáles son oportunidad de surtido o venta cruzada.`,
                        accion: `Llevar las filas «Solo aquí» a la entidad que no las vende y reforzar las que aparecen en las dos pero en puesto bajo.`,
                    }}
                />
                {explainByOptions.length > 1 && (
                    <div className="compare-controls">
                        <fieldset className="compare-seg" aria-label={`Ver mejores ${plural} por`}>
                            {explainByOptions.map((option) => (
                                <button
                                    type="button"
                                    key={option}
                                    aria-pressed={explainBy === option}
                                    onClick={() => onExplainByChange(option)}
                                >
                                    {EXPLAIN_LABELS[option]}
                                </button>
                            ))}
                        </fieldset>
                    </div>
                )}
            </div>
            {loading ? (
                <div className="compare-empty">Cargando ranking…</div>
            ) : (
                <>
                    <div className="compare-duel">
                        {rankings.map((ranking, index) => {
                            const otherRanking = rankings[1 - index];
                            const top = ranking.list.slice(0, TOP_N);
                            const topTotal = top.reduce((sum, row) => sum + row.value, 0);
                            const concentration = ranking.total > 0 ? (topTotal / ranking.total) * 100 : 0;
                            return (
                                <div className="compare-duel-col" key={ranking.entity.id}>
                                    <div className="compare-duel-head">
                                        <span
                                            className="compare-entity-dot"
                                            style={{ background: ENTITY_COLORS[index % ENTITY_COLORS.length] }}
                                        />
                                        <span className="compare-duel-name" title={ranking.entity.name}>
                                            {ranking.entity.name}
                                        </span>
                                        <span className="compare-duel-conc">
                                            Top {TOP_N}: {formatPercent(concentration)}
                                        </span>
                                    </div>
                                    {top.length === 0 ? (
                                        <div className="compare-empty">
                                            Sin {metricLabel.toLowerCase()} en el período.
                                        </div>
                                    ) : (
                                        <ul className="compare-duel-list">
                                            {top.map((row, position) => {
                                                const otherRank = otherRanking?.rankById.get(row.id);
                                                const share = ranking.total > 0 ? (row.value / ranking.total) * 100 : 0;
                                                const entityClients = Number(ranking.entity.kpis?.clients) || 0;
                                                const showClients =
                                                    explainBy !== 'cliente' && entityClients > 1 && row.clients != null;
                                                return (
                                                    <li
                                                        className={`compare-duel-row${
                                                            highlightId === row.id ? ' is-highlighted' : ''
                                                        }`}
                                                        key={row.id}
                                                        onMouseEnter={() => setHighlightId(row.id)}
                                                        onMouseLeave={() =>
                                                            setHighlightId((current) =>
                                                                current === row.id ? null : current,
                                                            )
                                                        }
                                                    >
                                                        <span className="compare-duel-rank">{position + 1}</span>
                                                        <div className="compare-duel-body">
                                                            <div className="compare-duel-line">
                                                                <span className="compare-duel-item" title={row.name}>
                                                                    {row.name}
                                                                </span>
                                                                {otherRank ? (
                                                                    <span
                                                                        className="compare-tag other-rank"
                                                                        title={`En ${otherRanking.entity.name}: puesto #${otherRank} · ${formatMetricValue(
                                                                            metric,
                                                                            otherRanking.valueById.get(row.id) || 0,
                                                                        )} (${
                                                                            otherRanking.total > 0
                                                                                ? formatPercent(
                                                                                      ((otherRanking.valueById.get(
                                                                                          row.id,
                                                                                      ) || 0) /
                                                                                          otherRanking.total) *
                                                                                          100,
                                                                                  )
                                                                                : formatPercent(0)
                                                                        } de su ${metricLabel.toLowerCase()})`}
                                                                    >
                                                                        <span
                                                                            className="compare-tag-dot"
                                                                            style={{
                                                                                background:
                                                                                    ENTITY_COLORS[
                                                                                        (index + 1) %
                                                                                            ENTITY_COLORS.length
                                                                                    ],
                                                                            }}
                                                                        />
                                                                        #{otherRank}
                                                                    </span>
                                                                ) : (
                                                                    <span
                                                                        className="compare-tag exclusive"
                                                                        title={`Sin ventas en ${otherRanking?.entity.name} en el período`}
                                                                    >
                                                                        Solo aquí
                                                                    </span>
                                                                )}
                                                                <strong className="compare-duel-value">
                                                                    {formatMetricValue(metric, row.value)}
                                                                </strong>
                                                            </div>
                                                            <div className="compare-duel-bar-line">
                                                                <div className="compare-duel-bar">
                                                                    <div
                                                                        className="compare-duel-bar-fill"
                                                                        style={{
                                                                            width: `${(share / maxShare) * 100}%`,
                                                                            background:
                                                                                ENTITY_COLORS[
                                                                                    index % ENTITY_COLORS.length
                                                                                ],
                                                                        }}
                                                                    />
                                                                </div>
                                                                <span className="compare-duel-share">
                                                                    {formatPercent(share)}
                                                                </span>
                                                                {showClients && (
                                                                    <span className="compare-duel-clients">
                                                                        {row.clients} de {entityClients} clientes (
                                                                        {Math.round(
                                                                            (row.clients / entityClients) * 100,
                                                                        )}
                                                                        %)
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                    <div className="compare-duel-legend">
                        <span className="compare-legend-item">
                            <span className="compare-tag other-rank">
                                <span className="compare-tag-dot compare-tag-dot-both" />
                                #7
                            </span>
                            puesto en {otherLabel}
                        </span>
                        <span className="compare-legend-item">
                            <span className="compare-tag exclusive">Solo aquí</span>
                            sin ventas en {otherLabel}
                        </span>
                    </div>
                    <div className="compare-duel-summary">
                        <span
                            className="compare-duel-stat"
                            title={`${plural} que aparecen en el top ${TOP_N} de las dos entidades.`}
                        >
                            <strong>{topOverlap}</strong> en los dos top {TOP_N}
                        </span>
                        <span
                            className="compare-duel-stat"
                            title={exclusiveTitle(catalog.base, baseEntity, compareEntity)}
                        >
                            Solo en {baseEntity?.name}: <strong>{catalog.base.count}</strong>
                            {catalog.base.count > 0 && (
                                <span className="compare-duel-stat-amount">
                                    {' '}
                                    · {formatMetricValue(metric, catalog.base.total)}
                                </span>
                            )}
                        </span>
                        <span
                            className="compare-duel-stat"
                            title={exclusiveTitle(catalog.target, compareEntity, baseEntity)}
                        >
                            Solo en {compareEntity?.name}: <strong>{catalog.target.count}</strong>
                            {catalog.target.count > 0 && (
                                <span className="compare-duel-stat-amount">
                                    {' '}
                                    · {formatMetricValue(metric, catalog.target.total)}
                                </span>
                            )}
                        </span>
                    </div>
                </>
            )}
        </section>
    );
};

export default CompareTopEntities;
