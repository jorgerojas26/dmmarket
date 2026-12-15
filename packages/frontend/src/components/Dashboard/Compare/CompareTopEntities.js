import { useMemo, useState } from 'react';
import { formatPercent } from 'utils/format';
import PanelHelpTitle from '../PanelHelpTitle';
import { DIMENSION_LABELS, ENTITY_COLORS, EXPLAIN_LABELS, EXPLAIN_PLURALS, formatMetricValue } from './compare';

const TOP_N = 5;
const SKELETON_KEYS = ['s1', 's2', 's3', 's4', 's5'];
const SUMMARY_KEYS = ['sum1', 'sum2', 'sum3', 'sum4'];
const OTHER_LABELS = {
    ruta: { single: 'la otra ruta', plural: 'las otras rutas' },
    cliente: { single: 'el otro cliente', plural: 'los otros clientes' },
    producto: { single: 'el otro producto', plural: 'los otros productos' },
    categoria: { single: 'la otra categoría', plural: 'las otras categorías' },
};

const CompareTopEntities = ({
    entities,
    dimension,
    breakdown,
    loading,
    metric,
    metricLabel,
    explainBy,
    explainByOptions,
    onExplainByChange,
}) => {
    const [highlightId, setHighlightId] = useState(null);
    const rankings = useMemo(
        () =>
            entities.map((entity, index) => {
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
                    color: ENTITY_COLORS[index % ENTITY_COLORS.length],
                    list,
                    rankById: new Map(list.map((row, position) => [row.id, position + 1])),
                    valueById: new Map(
                        (breakdown || []).map((row) => [row.id, Number(row.values?.[entity.id]?.[metric] ?? 0)]),
                    ),
                    total: Number(entity.kpis?.[metric] ?? 0),
                };
            }),
        [entities, breakdown, metric],
    );

    const plural = EXPLAIN_PLURALS[explainBy];
    const singular = DIMENSION_LABELS[dimension]?.singular || 'entidad';
    const metricWord = metricLabel.toLowerCase();
    const metricNoun = metric === 'profit' ? 'la utilidad' : 'las ventas';
    const rowNoun = explainBy === 'categoria' ? 'esta categoría' : 'este producto';
    const showClientStats =
        explainBy !== 'cliente' && rankings.some((ranking) => (Number(ranking.entity.kpis?.clients) || 0) > 1);
    const title = `Mejores ${plural} de cada ${singular}`;
    const labels = OTHER_LABELS[dimension] || { single: 'la otra columna', plural: 'las otras columnas' };
    const otherLabel = rankings.length > 2 ? labels.plural : labels.single;
    const topLists = rankings.map((ranking) => ranking.list.slice(0, TOP_N));
    const shares = topLists.flatMap((list, index) =>
        list.map((row) => (rankings[index].total > 0 ? (row.value / rankings[index].total) * 100 : 0)),
    );
    const maxShare = Math.max(0, ...shares) || 1;

    const topCounts = new Map();
    for (const list of topLists) for (const row of list) topCounts.set(row.id, (topCounts.get(row.id) || 0) + 1);
    const overlapCount = [...topCounts.values()].filter((count) => count >= 2).length;

    const exclusives = useMemo(() => {
        const sides = new Map(entities.map((entity) => [entity.id, { count: 0, total: 0, items: [] }]));
        if (!breakdown) return sides;
        for (const row of breakdown) {
            const selling = entities.filter((entity) => Number(row.values?.[entity.id]?.sales ?? 0) > 0);
            if (selling.length !== 1) continue;
            const entity = selling[0];
            const side = sides.get(entity.id);
            const amount = Number(row.values?.[entity.id]?.[metric] ?? 0);
            side.count += 1;
            side.total += amount;
            side.items.push({ id: row.id, name: row.name, amount });
        }
        for (const side of sides.values())
            side.items.sort(
                (first, second) => second.amount - first.amount || first.name.localeCompare(second.name, 'es'),
            );
        return sides;
    }, [breakdown, entities, metric]);

    const exclusiveTitle = (side, entity) => {
        if (!side?.count) return `Sin ${plural} con ventas solo en ${entity.name}.`;
        const sample = side.items
            .slice(0, 3)
            .map((item) => `${item.name} (${formatMetricValue(metric, item.amount)})`)
            .join(', ');
        const others = entities
            .filter((other) => other.id !== entity.id)
            .map((other) => other.name)
            .join(', ');
        return `Solo con ventas en ${entity.name} y sin ventas en ${others}: ${sample}${side.count > 3 ? '…' : ''}`;
    };

    return (
        <section className="compare-section">
            <div className="compare-section-head">
                <PanelHelpTitle
                    title={title}
                    help={{
                        que: `Top ${TOP_N} de ${plural} por ${metricWord} en cada ${singular}, comparados por participación (%) dentro de su propia ${singular}.`,
                        leer: `La barra y «% ${metricWord}» muestran el peso de la fila en ${metricNoun} de su ${singular}. «% clientes» es la parte de clientes activos de esa ${singular} que compraron la fila, con compradores/clientes activos entre paréntesis. «Top ${TOP_N}» es cuánto concentran los ${TOP_N} primeros en ${metricNoun} de la ${singular}. El punto de color con # indica el puesto de la fila en ${otherLabel}; «Solo aquí» significa que no tiene ventas en ${otherLabel}. Pasa el cursor por una fila para ubicar sus pares en las otras columnas.`,
                        servir: `Ver qué ${plural} empujan cada entidad y cuáles son oportunidad de surtido o venta cruzada.`,
                        accion: `Llevar las filas «Solo aquí» a la entidad que no las vende y reforzar las que aparecen en varias pero en puesto bajo.`,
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
                <div aria-busy="true">
                    <span className="compare-sr-only" role="status">
                        Cargando ranking…
                    </span>
                    <div className={`compare-duel${entities.length > 2 ? ' cols-3' : ''}`}>
                        {entities.map((entity, index) => (
                            <div className="compare-duel-col" key={entity.id}>
                                <div className="compare-duel-head">
                                    <span
                                        className="compare-entity-dot"
                                        style={{ background: ENTITY_COLORS[index % ENTITY_COLORS.length] }}
                                    />
                                    <span className="compare-duel-name" title={entity.name}>
                                        {entity.name}
                                    </span>
                                    <span className="compare-skeleton" style={{ width: 116, height: 10 }} />
                                </div>
                                <ul className="compare-duel-list">
                                    {SKELETON_KEYS.map((key, row) => (
                                        <li className="compare-duel-row" key={key}>
                                            <span className="compare-skeleton compare-skeleton-rank" />
                                            <div className="compare-duel-body">
                                                <div className="compare-duel-line">
                                                    <span className="compare-duel-item">
                                                        <span
                                                            className="compare-skeleton compare-skeleton-line"
                                                            style={{ width: `${52 + ((row * 17) % 34)}%` }}
                                                        />
                                                    </span>
                                                    <span className="compare-skeleton compare-skeleton-tag" />
                                                    <strong className="compare-duel-value">
                                                        <span
                                                            className="compare-skeleton compare-skeleton-line"
                                                            style={{ width: 56 }}
                                                        />
                                                    </strong>
                                                </div>
                                                <div className="compare-duel-bar-line">
                                                    <span
                                                        className="compare-skeleton compare-skeleton-bar"
                                                        style={{ width: 44 + ((row * 11) % 34) }}
                                                    />
                                                    <span
                                                        className="compare-skeleton compare-skeleton-line"
                                                        style={{ width: 52 }}
                                                    />
                                                    <span
                                                        className="compare-skeleton compare-skeleton-line"
                                                        style={{ width: 106 }}
                                                    />
                                                </div>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                    </div>
                    <div className="compare-duel-legend">
                        <span className="compare-skeleton compare-skeleton-line" style={{ width: 118 }} />
                        <span className="compare-skeleton compare-skeleton-line" style={{ width: 152 }} />
                    </div>
                    <div className="compare-duel-summary">
                        {SUMMARY_KEYS.slice(0, entities.length + 1).map((key, index) => (
                            <span
                                className="compare-skeleton compare-skeleton-line"
                                key={key}
                                style={{ width: index === 0 ? 92 : 170 }}
                            />
                        ))}
                    </div>
                </div>
            ) : (
                <>
                    <div className={`compare-duel${rankings.length > 2 ? ' cols-3' : ''}`}>
                        {rankings.map((ranking) => {
                            const top = ranking.list.slice(0, TOP_N);
                            const topTotal = top.reduce((sum, row) => sum + row.value, 0);
                            const concentration = ranking.total > 0 ? (topTotal / ranking.total) * 100 : 0;
                            const otherRankings = rankings.filter((other) => other.entity.id !== ranking.entity.id);
                            return (
                                <div className="compare-duel-col" key={ranking.entity.id}>
                                    <div className="compare-duel-head">
                                        <span className="compare-entity-dot" style={{ background: ranking.color }} />
                                        <span className="compare-duel-name" title={ranking.entity.name}>
                                            {ranking.entity.name}
                                        </span>
                                        <span
                                            className="compare-duel-conc"
                                            title={`Los ${TOP_N} ${plural} con más ${metricWord} acumulan ${formatPercent(
                                                concentration,
                                            )} del total de ${metricWord} de ${ranking.entity.name}.`}
                                        >
                                            Top {TOP_N}: {formatPercent(concentration)} de {metricWord}
                                        </span>
                                    </div>
                                    {top.length === 0 ? (
                                        <div className="compare-empty">
                                            Sin {metricLabel.toLowerCase()} en el período.
                                        </div>
                                    ) : (
                                        <ul className="compare-duel-list">
                                            {top.map((row, position) => {
                                                const share = ranking.total > 0 ? (row.value / ranking.total) * 100 : 0;
                                                const entityClients = Number(ranking.entity.kpis?.clients) || 0;
                                                const showClients =
                                                    explainBy !== 'cliente' && entityClients > 1 && row.clients != null;
                                                const penetration =
                                                    entityClients > 0
                                                        ? Math.round((row.clients / entityClients) * 100)
                                                        : 0;
                                                const presentInOthers = otherRankings.filter((other) =>
                                                    other.rankById.has(row.id),
                                                );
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
                                                                <span className="compare-duel-tags">
                                                                    {presentInOthers.length === 0 ? (
                                                                        <span
                                                                            className="compare-tag exclusive"
                                                                            title={`Sin ventas en ${otherRankings
                                                                                .map((other) => other.entity.name)
                                                                                .join(', ')} en el período`}
                                                                        >
                                                                            Solo aquí
                                                                        </span>
                                                                    ) : (
                                                                        otherRankings.map((other) => {
                                                                            const rank = other.rankById.get(row.id);
                                                                            if (!rank)
                                                                                return (
                                                                                    <span
                                                                                        key={other.entity.id}
                                                                                        className="compare-tag other-rank absent"
                                                                                        title={`Sin ventas en ${other.entity.name} en el período`}
                                                                                    >
                                                                                        <span
                                                                                            className="compare-tag-dot"
                                                                                            style={{
                                                                                                background: other.color,
                                                                                            }}
                                                                                        />
                                                                                        —
                                                                                    </span>
                                                                                );
                                                                            const otherValue =
                                                                                other.valueById.get(row.id) || 0;
                                                                            const otherShare =
                                                                                other.total > 0
                                                                                    ? (otherValue / other.total) * 100
                                                                                    : 0;
                                                                            return (
                                                                                <span
                                                                                    key={other.entity.id}
                                                                                    className="compare-tag other-rank"
                                                                                    title={`En ${
                                                                                        other.entity.name
                                                                                    }: puesto #${rank} · ${formatMetricValue(
                                                                                        metric,
                                                                                        otherValue,
                                                                                    )} (${formatPercent(
                                                                                        otherShare,
                                                                                    )} de su ${metricLabel.toLowerCase()})`}
                                                                                >
                                                                                    <span
                                                                                        className="compare-tag-dot"
                                                                                        style={{
                                                                                            background: other.color,
                                                                                        }}
                                                                                    />
                                                                                    #{rank}
                                                                                </span>
                                                                            );
                                                                        })
                                                                    )}
                                                                </span>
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
                                                                            background: ranking.color,
                                                                        }}
                                                                    />
                                                                </div>
                                                                <span
                                                                    className="compare-duel-share"
                                                                    title={`Participación en ${metricWord} de ${ranking.entity.name}.`}
                                                                >
                                                                    {formatPercent(share)} {metricWord}
                                                                </span>
                                                                {showClients && (
                                                                    <span
                                                                        className="compare-duel-clients"
                                                                        title={`${row.clients} de ${entityClients} clientes activos de ${ranking.entity.name} compraron ${rowNoun} (${penetration}%).`}
                                                                    >
                                                                        {`${penetration}% clientes (${row.clients}/${entityClients})`}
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
                            <span className="compare-legend-key">% {metricWord}</span>
                            peso en {metricNoun} de su {singular}
                        </span>
                        {showClientStats && (
                            <span className="compare-legend-item">
                                <span className="compare-legend-key">% clientes</span>
                                clientes activos que compraron (compradores/total)
                            </span>
                        )}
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
                            title={`${plural} que aparecen en ${
                                rankings.length > 2 ? '2 o más' : 'los dos'
                            } top ${TOP_N}.`}
                        >
                            <strong>{overlapCount}</strong> en {rankings.length > 2 ? '2 o más' : 'los dos'} top {TOP_N}
                        </span>
                        {rankings.map((ranking) => {
                            const side = exclusives.get(ranking.entity.id);
                            return (
                                <span
                                    className="compare-duel-stat"
                                    key={ranking.entity.id}
                                    title={exclusiveTitle(side, ranking.entity)}
                                >
                                    Solo en {ranking.entity.name}: <strong>{side?.count || 0}</strong>
                                    {side?.count > 0 && (
                                        <span className="compare-duel-stat-amount">
                                            {' '}
                                            · {formatMetricValue(metric, side.total)}
                                        </span>
                                    )}
                                </span>
                            );
                        })}
                    </div>
                </>
            )}
        </section>
    );
};

export default CompareTopEntities;
