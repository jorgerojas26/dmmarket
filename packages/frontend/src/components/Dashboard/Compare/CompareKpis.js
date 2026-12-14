import {
    compareDelta,
    deltaDirection,
    ENTITY_COLORS,
    formatKpiValue,
    formatSignedKpi,
    formatSignedPercent,
    KPI_DEFS,
} from './compare';

const CompareKpis = ({ entities, financial }) => {
    const defs = KPI_DEFS.filter((def) => financial || !def.financial);
    const baseEntity = entities[0];
    if (!baseEntity) return null;

    return (
        <div className="compare-kpi-grid">
            {defs.map(({ key, label, kind }) => {
                const baseValue = baseEntity.kpis?.[key] ?? 0;
                return (
                    <div className="compare-kpi-card" key={key}>
                        <div className="compare-kpi-label">{label}</div>
                        {entities.map((entity, index) => {
                            const value = entity.kpis?.[key] ?? 0;
                            const { delta, pct } = compareDelta(value, baseValue);
                            const direction = deltaDirection(delta);
                            return (
                                <div className="compare-kpi-row" key={entity.id}>
                                    <div className="compare-kpi-line">
                                        <span className="compare-kpi-entity">
                                            <span
                                                className="compare-entity-dot"
                                                style={{ background: ENTITY_COLORS[index % ENTITY_COLORS.length] }}
                                            />
                                            <span className="compare-kpi-entity-name">{entity.name}</span>
                                        </span>
                                        <strong className="compare-kpi-value">{formatKpiValue(kind, value)}</strong>
                                    </div>
                                    {index === 0 ? (
                                        <div className="compare-kpi-base-tag">Base</div>
                                    ) : (
                                        <div className={`compare-kpi-delta ${direction}`}>
                                            <span aria-hidden="true">
                                                {direction === 'up' ? '▲' : direction === 'down' ? '▼' : '■'}
                                            </span>
                                            {kind === 'points' ? (
                                                <span>{formatSignedKpi(kind, delta)}</span>
                                            ) : (
                                                <>
                                                    <span>{formatSignedPercent(pct)}</span>
                                                    <span className="compare-delta-abs">
                                                        {formatSignedKpi(kind, delta)}
                                                    </span>
                                                </>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                );
            })}
        </div>
    );
};

export default CompareKpis;
