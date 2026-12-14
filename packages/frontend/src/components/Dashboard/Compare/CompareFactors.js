import { formatCurrency } from 'utils/format';
import PanelHelpTitle from '../PanelHelpTitle';
import { compareDelta, ENTITY_COLORS, formatKpiValue, formatSignedMetric, formatSignedPercent } from './compare';

const CompareFactors = ({ baseEntity, compareEntity }) => {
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

    const factors = [
        {
            key: 'clients',
            label: 'Clientes activos',
            from: formatKpiValue('count', baseClients),
            to: formatKpiValue('count', targetClients),
            effect: clientsEffect,
        },
        {
            key: 'frequency',
            label: 'Facturas por cliente',
            from: formatKpiValue('decimal', baseFrequency),
            to: formatKpiValue('decimal', targetFrequency),
            effect: frequencyEffect,
        },
        {
            key: 'ticket',
            label: 'Ticket promedio',
            from: formatCurrency(baseTicket),
            to: formatCurrency(targetTicket),
            effect: ticketEffect,
        },
    ];

    const steps = [];
    let running = baseSales;
    for (const factor of factors) {
        const start = running;
        running += factor.effect;
        steps.push({ ...factor, start, end: running });
    }
    const scaleMax = Math.max(baseSales, targetSales, ...steps.map((step) => Math.max(step.start, step.end)), 0) || 1;
    const width = (value) => `${Math.max(0, (value / scaleMax) * 100)}%`;

    return (
        <section className="compare-section">
            <div className="compare-section-head">
                <PanelHelpTitle
                    title="¿Qué mueve la diferencia?"
                    help={{
                        que: `Descompone la diferencia de ventas entre ${baseEntity.name} y ${compareEntity.name} en tres palancas: clientes activos, facturas por cliente y ticket promedio (Ventas = clientes × facturas/cliente × ticket).`,
                        leer: 'Cada barra muestra cuánto suma o resta esa palanca a la diferencia total. La etiqueta muestra el valor de cada ruta: base → comparada. Siempre se calcula en ventas.',
                        servir: 'Decidir la acción: conseguir más clientes, aumentar la frecuencia de compra o subir el ticket promedio.',
                        accion: 'Ataca la palanca con mayor efecto negativo: reclutar clientes, visitar más seguido o ampliar el surtido y el ticket.',
                    }}
                />
            </div>
            <div className="compare-factors">
                <div className="compare-factor-row">
                    <div className="compare-factor-label">
                        <span className="compare-factor-name">
                            <span className="compare-entity-dot" style={{ background: ENTITY_COLORS[0] }} />
                            {baseEntity.name}
                        </span>
                    </div>
                    <div className="compare-factor-track">
                        <span
                            className="compare-factor-bar"
                            style={{ width: width(baseSales), background: ENTITY_COLORS[0] }}
                        />
                    </div>
                    <span className="compare-factor-value">{formatCurrency(baseSales)}</span>
                </div>
                {steps.map((step) => (
                    <div className="compare-factor-row" key={step.key}>
                        <div className="compare-factor-label">
                            <span className="compare-factor-name">{step.label}</span>
                            <span className="compare-factor-values">
                                {step.from} → {step.to}
                            </span>
                        </div>
                        <div className="compare-factor-track">
                            {Math.abs(step.effect) > 0.005 && (
                                <span
                                    className={`compare-factor-bar ${step.effect > 0 ? 'positive' : 'negative'}`}
                                    style={{
                                        left: width(Math.min(step.start, step.end)),
                                        width: width(Math.abs(step.effect)),
                                    }}
                                />
                            )}
                        </div>
                        <span
                            className={`compare-factor-value ${step.effect > 0 ? 'up' : step.effect < 0 ? 'down' : ''}`}
                        >
                            {formatSignedMetric('sales', step.effect)}
                        </span>
                    </div>
                ))}
                <div className="compare-factor-row">
                    <div className="compare-factor-label">
                        <span className="compare-factor-name">
                            <span className="compare-entity-dot" style={{ background: ENTITY_COLORS[1] }} />
                            {compareEntity.name}
                        </span>
                    </div>
                    <div className="compare-factor-track">
                        <span
                            className="compare-factor-bar"
                            style={{ width: width(targetSales), background: ENTITY_COLORS[1] }}
                        />
                    </div>
                    <span className="compare-factor-value">{formatCurrency(targetSales)}</span>
                </div>
            </div>
            <div className="compare-factor-total">
                <span>Diferencia total</span>
                <span className={`compare-factor-total-value ${total > 0 ? 'up' : total < 0 ? 'down' : ''}`}>
                    {formatSignedMetric('sales', total)}
                    <span className="compare-factor-total-pct">{formatSignedPercent(pct)}</span>
                </span>
            </div>
        </section>
    );
};

export default CompareFactors;
