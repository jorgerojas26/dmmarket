import { Fragment, useMemo } from 'react';
import PanelHelpTitle from '../PanelHelpTitle';
import { deltaDirection, ENTITY_COLORS, formatKpiValue, formatSignedKpi, formatSignedPercent } from './compare';

const buildRows = (financial, dimension) => [
    { key: 'sales', label: 'Ventas', kind: 'currency' },
    ...(financial ? [{ key: 'profit', label: 'Utilidad', kind: 'currency' }] : []),
    ...(financial ? [{ key: 'avgMarginPercent', label: 'Margen', kind: 'percent' }] : []),
    ...(dimension !== 'cliente' ? [{ key: 'clients', label: 'Clientes activos', kind: 'count' }] : []),
    { key: 'invoices', label: 'Facturas', kind: 'count' },
    ...(dimension !== 'cliente'
        ? [
              {
                  key: 'invoicesPerClient',
                  label: 'Facturas / cliente',
                  kind: 'decimal',
                  derived: (kpis) => (Number(kpis.clients) > 0 ? Number(kpis.invoices) / Number(kpis.clients) : null),
              },
          ]
        : []),
    { key: 'avgTicket', label: 'Ticket promedio', kind: 'currency' },
    { key: 'quantity', label: 'Unidades', kind: 'number' },
    { key: 'weight', label: 'Peso', kind: 'weight' },
];

const CompareSummary = ({ entities, financial, dimension }) => {
    const defs = useMemo(() => buildRows(financial, dimension), [financial, dimension]);
    const baseEntity = entities[0];
    if (!baseEntity) return null;

    const metricValue = (entity, def) => {
        if (def.derived) return def.derived(entity.kpis || {});
        if (def.key === 'weight') return entity.kpis?.weight ?? null;
        return Number(entity.kpis?.[def.key] ?? 0);
    };

    const renderDelta = (def, value, baseValue) => {
        if (value == null || baseValue == null) return <span className="compare-delta flat">—</span>;
        const delta = value - baseValue;
        if (Math.abs(delta) < 0.005) return <span className="compare-delta flat">—</span>;
        const direction = deltaDirection(delta);
        const arrow = direction === 'up' ? '▲' : '▼';
        if (def.kind === 'percent')
            return (
                <span className={`compare-delta ${direction}`}>
                    <span className="compare-delta-main">
                        <span aria-hidden="true">{arrow}</span> {formatSignedKpi('points', delta)}
                    </span>
                </span>
            );
        const pct = Number(baseValue) > 0 ? (delta / Number(baseValue)) * 100 : null;
        return (
            <span className={`compare-delta ${direction}`}>
                <span className="compare-delta-main">
                    <span aria-hidden="true">{arrow}</span>{' '}
                    {pct == null ? formatSignedKpi(def.kind, delta) : formatSignedPercent(pct)}
                </span>
                {pct != null && <span className="compare-delta-sub">{formatSignedKpi(def.kind, delta)}</span>}
            </span>
        );
    };

    return (
        <section className="compare-section">
            <div className="compare-section-head">
                <PanelHelpTitle
                    title="Resumen"
                    help={{
                        que: 'Indicadores clave de cada entidad en el período, con su diferencia contra la base.',
                        leer: 'Las filas son métricas y las columnas entidades. La columna Δ muestra la diferencia contra la base: porcentaje y monto; el margen se muestra en puntos porcentuales.',
                        servir: 'Ver de un vistazo en qué se parecen y en qué difieren las entidades.',
                    }}
                />
            </div>
            <div className="compare-summary-wrap">
                <table className="compare-summary">
                    <thead>
                        <tr>
                            <th scope="col">Métrica</th>
                            {entities.map((entity, index) => (
                                <Fragment key={entity.id}>
                                    <th scope="col" className="compare-summary-entity">
                                        <span
                                            className="compare-entity-dot"
                                            style={{ background: ENTITY_COLORS[index % ENTITY_COLORS.length] }}
                                        />
                                        <span title={entity.name}>{entity.name}</span>
                                    </th>
                                    {index > 0 && (
                                        <th
                                            scope="col"
                                            className="compare-summary-delta-head"
                                            title={`Diferencia contra ${baseEntity.name}`}
                                        >
                                            Δ vs {baseEntity.name}
                                        </th>
                                    )}
                                </Fragment>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {defs.map((def) => {
                            const baseValue = metricValue(baseEntity, def);
                            return (
                                <tr key={def.key}>
                                    <th scope="row">{def.label}</th>
                                    {entities.map((entity, index) => {
                                        const value = metricValue(entity, def);
                                        return (
                                            <Fragment key={entity.id}>
                                                <td className="compare-summary-value">
                                                    {value == null ? '—' : formatKpiValue(def.kind, value)}
                                                </td>
                                                {index > 0 && (
                                                    <td className="compare-summary-delta-cell">
                                                        {renderDelta(def, value, baseValue)}
                                                    </td>
                                                )}
                                            </Fragment>
                                        );
                                    })}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </section>
    );
};

export default CompareSummary;
