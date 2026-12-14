import { useMemo } from 'react';
import PanelHelpTitle from '../PanelHelpTitle';
import { compareDelta, EXPLAIN_LABELS, formatSignedMetric, formatSignedPercent } from './compare';

const TOP_ROWS = 10;

const CompareDrivers = ({
    entities,
    breakdown,
    loading,
    metric,
    metricLabel,
    explainBy,
    explainByOptions,
    onExplainByChange,
    compareId,
    onCompareIdChange,
}) => {
    const baseEntity = entities[0];
    const compareEntity = entities.find((entity) => entity.id === compareId) || entities[1];

    const rows = useMemo(
        () =>
            (breakdown || []).map((row) => {
                const base = Number(row.values?.[baseEntity?.id]?.[metric] ?? 0);
                const current = Number(row.values?.[compareEntity?.id]?.[metric] ?? 0);
                const delta = current - base;
                return {
                    id: row.id,
                    name: row.name,
                    delta,
                    pct: base > 0 ? (delta / base) * 100 : null,
                };
            }),
        [breakdown, baseEntity?.id, compareEntity?.id, metric],
    );

    const sorted = useMemo(
        () =>
            [...rows].sort(
                (first, second) =>
                    Math.abs(second.delta) - Math.abs(first.delta) || first.name.localeCompare(second.name, 'es'),
            ),
        [rows],
    );

    const top = sorted.slice(0, TOP_ROWS);
    const others = sorted.slice(TOP_ROWS);
    const totalDelta = Number(compareEntity?.kpis?.[metric] ?? 0) - Number(baseEntity?.kpis?.[metric] ?? 0);
    const totalDeltaInfo = compareDelta(compareEntity?.kpis?.[metric], baseEntity?.kpis?.[metric]);
    const topDelta = top.reduce((sum, row) => sum + row.delta, 0);
    const displayRows = [...top];
    if (others.length) {
        displayRows.push({
            id: '__others',
            name: `Otros (${others.length})`,
            delta: totalDelta - topDelta,
            pct: null,
        });
    }
    const maxAbs = Math.max(0, ...displayRows.map((row) => Math.abs(row.delta))) || 1;

    return (
        <section className="compare-section">
            <div className="compare-section-head">
                <PanelHelpTitle
                    title="¿De dónde viene la diferencia?"
                    help={{
                        que: `Aporte de cada ${EXPLAIN_LABELS[explainBy].toLowerCase()} a la diferencia de ${metricLabel.toLowerCase()} entre ${compareEntity?.name} y ${baseEntity?.name}.`,
                        leer: 'Barras a la derecha suman a favor de la entidad comparada; a la izquierda restan. La fila Total coincide con la diferencia de los KPIs.',
                        servir: `Ver qué ${EXPLAIN_LABELS[explainBy].toLowerCase()}s explican la brecha para enfocar la conversación.`,
                    }}
                />
                <div className="compare-controls">
                    <fieldset className="compare-seg" aria-label="Explicar la diferencia por">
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
                    {entities.length > 2 && (
                        <fieldset className="compare-seg" aria-label="Entidad comparada contra la base">
                            {entities.slice(1).map((entity) => (
                                <button
                                    type="button"
                                    key={entity.id}
                                    aria-pressed={compareEntity?.id === entity.id}
                                    onClick={() => onCompareIdChange(entity.id)}
                                >
                                    vs {entity.name}
                                </button>
                            ))}
                        </fieldset>
                    )}
                </div>
            </div>
            {loading ? (
                <div className="compare-empty">Cargando desglose…</div>
            ) : displayRows.length === 0 ? (
                <div className="compare-empty">Sin movimientos en el período para esta métrica.</div>
            ) : (
                <div className="compare-drivers">
                    {displayRows.map((row) => (
                        <div className="compare-driver-row" key={row.id}>
                            <span className="compare-driver-name" title={row.name}>
                                {row.name}
                            </span>
                            <div className="compare-driver-track">
                                <span className="compare-driver-axis" aria-hidden="true" />
                                {row.delta !== 0 && (
                                    <span
                                        className={`compare-driver-bar ${row.delta > 0 ? 'positive' : 'negative'}`}
                                        style={{
                                            width: `${(Math.abs(row.delta) / maxAbs) * 50}%`,
                                            [row.delta > 0 ? 'left' : 'right']: '50%',
                                        }}
                                    />
                                )}
                            </div>
                            <span
                                className={`compare-driver-value ${row.delta > 0 ? 'up' : row.delta < 0 ? 'down' : ''}`}
                                title={`${formatSignedMetric(metric, row.delta)} · ${formatSignedPercent(row.pct)}`}
                            >
                                {formatSignedMetric(metric, row.delta)}
                            </span>
                        </div>
                    ))}
                    <div className="compare-driver-total">
                        <span className="compare-driver-name">
                            Total {compareEntity?.name} − {baseEntity?.name}
                        </span>
                        <span className="compare-driver-total-value">
                            {formatSignedMetric(metric, totalDelta)}
                            <span className="compare-driver-total-pct">{formatSignedPercent(totalDeltaInfo.pct)}</span>
                        </span>
                    </div>
                </div>
            )}
        </section>
    );
};

export default CompareDrivers;
