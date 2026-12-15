import OverlayTrigger from 'react-bootstrap/OverlayTrigger';
import Popover from 'react-bootstrap/Popover';
import { formatCurrency } from 'utils/format';
import PanelHelpTitle from '../PanelHelpTitle';
import { compareDelta, ENTITY_COLORS, formatKpiValue, formatSignedMetric, formatSignedPercent } from './compare';

const factorPopover = (key, title, definition, reading) => (
    <Popover id={`factor-help-${key}`} className="kpi-help-popover">
        <Popover.Body>
            <div className="kpi-help-line">
                <span className="kpi-help-k">{title}: </span>
                {definition}
            </div>
            <div className="kpi-help-line">{reading}</div>
        </Popover.Body>
    </Popover>
);

const CompareFactors = ({ baseEntity, compareEntity, compareColor = ENTITY_COLORS[1] }) => {
    const baseSales = Number(baseEntity?.kpis?.sales) || 0;
    const targetSales = Number(compareEntity?.kpis?.sales) || 0;
    const total = targetSales - baseSales;
    const { pct } = compareDelta(targetSales, baseSales);

    if (!baseEntity || !compareEntity || (baseSales === 0 && targetSales === 0)) {
        return (
            <section className="compare-section">
                <div className="compare-empty">Sin ventas en el período para descomponer.</div>
            </section>
        );
    }

    const baseClients = Number(baseEntity.kpis.clients) || 0;
    const targetClients = Number(compareEntity.kpis.clients) || 0;
    const baseInvoices = Number(baseEntity.kpis.invoices) || 0;
    const targetInvoices = Number(compareEntity.kpis.invoices) || 0;
    const baseFrequency = baseClients > 0 ? baseInvoices / baseClients : 0;
    const targetFrequency = targetClients > 0 ? targetInvoices / targetClients : 0;
    const baseTicket = baseInvoices > 0 ? baseSales / baseInvoices : 0;
    const targetTicket = targetInvoices > 0 ? targetSales / targetInvoices : 0;

    const clientsEffect = (targetClients - baseClients) * baseFrequency * baseTicket;
    const frequencyEffect = targetClients * (targetFrequency - baseFrequency) * baseTicket;
    const ticketRaw = targetClients * targetFrequency * (targetTicket - baseTicket);
    const ticketEffect = ticketRaw + (total - (clientsEffect + frequencyEffect + ticketRaw));

    const clientDiff = targetClients - baseClients;
    const frequencyDiff = targetFrequency - baseFrequency;
    const ticketDiff = targetTicket - baseTicket;
    const clientsFrom = formatKpiValue('count', baseClients);
    const clientsTo = formatKpiValue('count', targetClients);
    const frequencyFrom = formatKpiValue('decimal', baseFrequency);
    const frequencyTo = formatKpiValue('decimal', targetFrequency);
    const ticketFrom = formatCurrency(baseTicket);
    const ticketTo = formatCurrency(targetTicket);
    const effectText = (effect) =>
        Math.abs(effect) < 0.005
            ? 'no explica la diferencia'
            : `aporta ${formatSignedMetric('sales', effect)} a la diferencia`;

    const causes = [
        {
            key: 'clients',
            primary:
                clientDiff === 0
                    ? 'Mismos clientes activos'
                    : `${formatKpiValue('count', Math.abs(clientDiff))} ${
                          Math.abs(clientDiff) === 1 ? 'cliente' : 'clientes'
                      } ${clientDiff > 0 ? 'más' : 'menos'}`,
            values: `${clientsTo} vs ${clientsFrom}`,
            effect: clientsEffect,
            definition: 'Clientes distintos que compraron al menos una vez en el período.',
            reading:
                clientDiff === 0
                    ? `${clientsFrom} en las dos entidades; no explica la diferencia.`
                    : `Pasó de ${clientsFrom} a ${clientsTo} clientes; ${effectText(clientsEffect)}.`,
        },
        {
            key: 'frequency',
            primary:
                Math.abs(frequencyDiff) < 0.05
                    ? 'Misma frecuencia de compra'
                    : `${formatKpiValue('decimal', Math.abs(frequencyDiff))} facturas ${
                          frequencyDiff > 0 ? 'más' : 'menos'
                      } por cliente`,
            values: `${frequencyTo} vs ${frequencyFrom}`,
            effect: frequencyEffect,
            definition: 'Promedio de facturas por cliente activo (facturas ÷ clientes activos).',
            reading:
                Math.abs(frequencyDiff) < 0.0005
                    ? `${frequencyFrom} en las dos entidades; no explica la diferencia.`
                    : `Pasó de ${frequencyFrom} a ${frequencyTo} facturas por cliente; ${effectText(frequencyEffect)}.`,
        },
        {
            key: 'ticket',
            primary:
                Math.abs(ticketDiff) < 0.005
                    ? 'Mismo ticket promedio'
                    : `${formatCurrency(Math.abs(ticketDiff))} ${ticketDiff > 0 ? 'más' : 'menos'} por factura`,
            values: `${ticketTo} vs ${ticketFrom}`,
            effect: ticketEffect,
            definition: 'Venta promedio por factura (ventas ÷ facturas).',
            reading:
                Math.abs(ticketDiff) < 0.005
                    ? `${ticketFrom} en las dos entidades; no explica la diferencia.`
                    : `Pasó de ${ticketFrom} a ${ticketTo} por factura; ${effectText(ticketEffect)}.`,
        },
    ];

    const negative = causes.reduce(
        (selected, cause) =>
            cause.effect < -0.005 && (!selected || cause.effect < selected.effect) ? cause : selected,
        null,
    );
    const positive = causes.reduce(
        (selected, cause) => (cause.effect > 0.005 && (!selected || cause.effect > selected.effect) ? cause : selected),
        null,
    );
    for (const cause of causes) {
        if (cause === negative) cause.badge = { label: 'Principal freno', tone: 'freno' };
        else if (cause === positive)
            cause.badge = { label: total < 0 ? 'Compensa' : 'Mayor impulso', tone: 'compensa' };
    }
    causes.sort(
        (first, second) =>
            Math.abs(second.effect) - Math.abs(first.effect) || first.primary.localeCompare(second.primary, 'es'),
    );
    const maxAbs = Math.max(...causes.map((cause) => Math.abs(cause.effect)), 0) || 1;
    const hasEffect = causes.some((cause) => Math.abs(cause.effect) >= 0.005);
    const entityName = (entity, color) => (
        <span className="compare-title-entity">
            <span className="compare-entity-dot" style={{ background: color }} />
            {entity.name}
        </span>
    );
    const displayTitle =
        total === 0
            ? `${baseEntity.name} y ${compareEntity.name} venden lo mismo`
            : `Por qué ${compareEntity.name} vende ${formatCurrency(Math.abs(total), 'es-VE', {
                  minimumFractionDigits: 0,
                  maximumFractionDigits: 0,
              })} ${total < 0 ? 'menos' : 'más'} que ${baseEntity.name}`;
    const title =
        total === 0 ? (
            <span className="compare-causes-title">
                {entityName(baseEntity, ENTITY_COLORS[0])} y {entityName(compareEntity, compareColor)} venden lo mismo
            </span>
        ) : (
            <span className="compare-causes-title">
                Por qué {entityName(compareEntity, compareColor)} vende{' '}
                {formatCurrency(Math.abs(total), 'es-VE', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}{' '}
                {total < 0 ? 'menos' : 'más'} que {entityName(baseEntity, ENTITY_COLORS[0])}
            </span>
        );

    return (
        <section className="compare-section">
            <div className="compare-section-head">
                <PanelHelpTitle
                    title={title}
                    helpLabel={displayTitle}
                    subtitle={
                        pct == null ? null : <span className="compare-causes-pct">{formatSignedPercent(pct)}</span>
                    }
                    help={{
                        que: `Descompone la diferencia de ventas entre ${baseEntity.name} y ${compareEntity.name} en tres causas: clientes activos, facturas por cliente y ticket promedio (Ventas = clientes × facturas/cliente × ticket).`,
                        leer: 'Las causas están ordenadas por tamaño de efecto. El texto principal dice el cambio físico; los valores entre paréntesis son de la entidad comparada frente a la base; el monto de la derecha es lo que aporta a la diferencia. Las insignias señalan el principal freno y la principal compensación.',
                        servir: 'Decidir qué palanca atacar: conseguir más clientes, aumentar la frecuencia de compra o subir el ticket promedio.',
                        accion: 'Empieza por la causa marcada como principal freno; las que compensan son fortalezas que conviene mantener.',
                    }}
                />
            </div>
            <div className="compare-causes-totals">
                <span className="compare-causes-entity">
                    <span className="compare-entity-dot" style={{ background: ENTITY_COLORS[0] }} />
                    {baseEntity.name}
                    <strong>{formatCurrency(baseSales)}</strong>
                </span>
                <span className="compare-causes-arrow" aria-hidden="true">
                    →
                </span>
                <span className="compare-causes-entity">
                    <span className="compare-entity-dot" style={{ background: compareColor }} />
                    {compareEntity.name}
                    <strong>{formatCurrency(targetSales)}</strong>
                </span>
                <span
                    className={`compare-causes-gap ${total > 0 ? 'up' : total < 0 ? 'down' : ''}`}
                    title="Diferencia entre las ventas de la entidad comparada y la base."
                >
                    Δ {formatSignedMetric('sales', total)}
                    {pct != null && <span className="compare-causes-gap-pct">{formatSignedPercent(pct)}</span>}
                </span>
            </div>
            {!hasEffect ? (
                <div className="compare-empty">Las tres palancas son iguales en el período.</div>
            ) : (
                <div className="compare-causes">
                    {causes.map((cause) => (
                        <div className="compare-cause-row" key={cause.key}>
                            <OverlayTrigger
                                trigger={['hover', 'focus']}
                                placement="top"
                                overlay={factorPopover(cause.key, cause.primary, cause.definition, cause.reading)}
                            >
                                <button
                                    type="button"
                                    className="compare-cause-label compare-cause-label-btn"
                                    aria-label={`${cause.primary}: ${cause.definition} ${cause.reading}`}
                                >
                                    <span className="compare-cause-primary">{cause.primary}</span>
                                    <span className="compare-cause-values">({cause.values})</span>
                                </button>
                            </OverlayTrigger>
                            <div className="compare-cause-track">
                                {Math.abs(cause.effect) >= 0.005 && (
                                    <span
                                        className={`compare-cause-bar ${cause.effect > 0 ? 'positive' : 'negative'}`}
                                        style={{ width: `${(Math.abs(cause.effect) / maxAbs) * 50}%` }}
                                    />
                                )}
                            </div>
                            <div className="compare-cause-end">
                                <span
                                    className={`compare-cause-value ${
                                        cause.effect > 0 ? 'up' : cause.effect < 0 ? 'down' : ''
                                    }`}
                                >
                                    {formatSignedMetric('sales', cause.effect)}
                                </span>
                                {cause.badge && (
                                    <span className={`compare-cause-badge ${cause.badge.tone}`}>
                                        {cause.badge.label}
                                    </span>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            )}
            <div className="compare-causes-total">
                <span aria-hidden="true">✓</span> Las tres causas suman {formatSignedMetric('sales', total)}
            </div>
        </section>
    );
};

export default CompareFactors;
