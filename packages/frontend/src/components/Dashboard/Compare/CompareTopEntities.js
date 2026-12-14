import { useMemo } from 'react';
import { formatPercent } from 'utils/format';
import PanelHelpTitle from '../PanelHelpTitle';
import { DIMENSION_LABELS, ENTITY_COLORS, EXPLAIN_LABELS, EXPLAIN_PLURALS, formatMetricValue } from './compare';

const TOP_N = 5;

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

    const valueMaps = rankings.map((ranking) => new Map(ranking.list.map((row) => [row.id, row.value])));
    const summary = useMemo(() => {
        const ids = new Set(topLists.flat().map((row) => row.id));
        let shared = 0;
        let onlyBase = 0;
        let onlyTarget = 0;
        for (const id of ids) {
            const inBase = (valueMaps[0]?.get(id) || 0) > 0;
            const inTarget = (valueMaps[1]?.get(id) || 0) > 0;
            if (inBase && inTarget) shared += 1;
            else if (inBase) onlyBase += 1;
            else if (inTarget) onlyTarget += 1;
        }
        return { shared, onlyBase, onlyTarget };
    }, [topLists, valueMaps]);

    return (
        <section className="compare-section">
            <div className="compare-section-head">
                <PanelHelpTitle
                    title={title}
                    help={{
                        que: `Top ${TOP_N} de ${plural} por ${metricLabel.toLowerCase()} en cada entidad, comparados por participación (%) dentro de su propia entidad.`,
                        leer: 'Las barras muestran la participación de cada fila en el total de su entidad, así se comparan entidades de distinto tamaño. La etiqueta indica si la fila está en ambas o solo en una; «En ambas · #k» es su posición en la otra entidad.',
                        servir: `Ver qué ${plural} empujan cada entidad y cuáles son oportunidad de surtido o venta cruzada.`,
                        accion: `Llevar los productos «Solo en…» a la entidad que no los vende y reforzar los que están en ambas pero en posición baja.`,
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
                                        top.map((row, position) => {
                                            const otherRank = otherRanking?.rankById.get(row.id);
                                            const share = ranking.total > 0 ? (row.value / ranking.total) * 100 : 0;
                                            const entityClients = Number(ranking.entity.kpis?.clients) || 0;
                                            const showClients =
                                                explainBy !== 'cliente' && entityClients > 1 && row.clients != null;
                                            return (
                                                <div className="compare-duel-row" key={row.id}>
                                                    <span className="compare-duel-rank">{position + 1}</span>
                                                    <div className="compare-duel-body">
                                                        <div className="compare-duel-line">
                                                            <span className="compare-duel-item" title={row.name}>
                                                                {row.name}
                                                            </span>
                                                            <span
                                                                className={`compare-tag ${
                                                                    otherRank ? 'shared' : 'exclusive'
                                                                }`}
                                                            >
                                                                {otherRank
                                                                    ? `En ambas · #${otherRank}`
                                                                    : `Solo en ${ranking.entity.name}`}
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
                                                                        background:
                                                                            ENTITY_COLORS[index % ENTITY_COLORS.length],
                                                                    }}
                                                                />
                                                            </div>
                                                            <span className="compare-duel-share">
                                                                {formatPercent(share)}
                                                            </span>
                                                            {showClients && (
                                                                <span className="compare-duel-clients">
                                                                    {row.clients} de {entityClients} clientes (
                                                                    {Math.round((row.clients / entityClients) * 100)}
                                                                    %)
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            );
                        })}
                    </div>
                    <div className="compare-duel-summary">
                        En ambas: {summary.shared} · Solo en {baseEntity?.name}: {summary.onlyBase} · Solo en{' '}
                        {compareEntity?.name}: {summary.onlyTarget}
                    </div>
                </>
            )}
        </section>
    );
};

export default CompareTopEntities;
