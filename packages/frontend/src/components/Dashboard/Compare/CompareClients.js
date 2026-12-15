import { useEffect, useMemo, useState } from 'react';
import { formatCurrency } from 'utils/format';
import PanelHelpTitle from '../PanelHelpTitle';
import { ENTITY_COLORS, formatShortRange, previousRange } from './compare';

const PAGE_SIZE = 8;

const CompareClients = ({ entities, clients, dateRange }) => {
    const [selectedId, setSelectedId] = useState(null);
    const [visible, setVisible] = useState(PAGE_SIZE);
    const entityIds = entities.map((entity) => entity.id).join('|');

    const weakerEntity = useMemo(
        () =>
            entities.reduce(
                (lowest, entity) =>
                    Number(entity.kpis?.sales || 0) < Number(lowest.kpis?.sales || 0) ? entity : lowest,
                entities[0],
            ),
        [entities],
    );
    const selectedEntity = entities.find((entity) => entity.id === selectedId) || weakerEntity;

    useEffect(() => {
        setSelectedId(null);
        setVisible(PAGE_SIZE);
    }, [entityIds]);

    const signals = useMemo(() => {
        if (!selectedEntity) return [];
        return (clients || [])
            .map((client) => {
                const current = client.current?.[selectedEntity.id] || { sales: 0, invoices: 0 };
                const previous = client.previous?.[selectedEntity.id] || { sales: 0, invoices: 0 };
                const currentSales = Number(current.sales) || 0;
                const previousSales = Number(previous.sales) || 0;
                const currentInvoices = Number(current.invoices) || 0;
                if (previousSales > 0 && currentSales <= 0)
                    return {
                        id: client.id,
                        name: client.name,
                        label: 'Dejó de comprar',
                        tone: 'lost',
                        before: previousSales,
                        now: currentSales,
                        opportunity: previousSales,
                    };
                if (previousSales > 0 && currentSales > 0 && currentSales < previousSales * 0.7)
                    return {
                        id: client.id,
                        name: client.name,
                        label: `Cayó ${Math.round((1 - currentSales / previousSales) * 100)}%`,
                        tone: 'warn',
                        before: previousSales,
                        now: currentSales,
                        opportunity: previousSales - currentSales,
                    };
                if (currentSales > 0 && currentInvoices === 1)
                    return {
                        id: client.id,
                        name: client.name,
                        label: 'Una sola factura',
                        tone: 'info',
                        before: previousSales,
                        now: currentSales,
                        opportunity: currentSales,
                    };
                return null;
            })
            .filter(Boolean)
            .sort(
                (first, second) =>
                    second.opportunity - first.opportunity || first.name.localeCompare(second.name, 'es'),
            );
    }, [clients, selectedEntity]);

    const counts = useMemo(
        () => ({
            lost: signals.filter((row) => row.tone === 'lost').length,
            warn: signals.filter((row) => row.tone === 'warn').length,
            info: signals.filter((row) => row.tone === 'info').length,
            total: signals.reduce((sum, row) => sum + row.opportunity, 0),
        }),
        [signals],
    );
    const shown = signals.slice(0, visible);
    const previous = previousRange(dateRange);

    return (
        <section className="compare-section">
            <div className="compare-section-head">
                <PanelHelpTitle
                    title="¿A quién llamar?"
                    help={{
                        que: 'Clientes de la ruta con señales de acción: dejaron de comprar, cayeron más de 30% frente al período anterior o compraron una sola vez.',
                        leer: 'La oportunidad es el monto en juego: ventas que se dejaron de facturar, la caída o la factura única. Se ordena de mayor a menor.',
                        servir: 'Priorizar a qué clientes llamar para recuperar o hacer crecer la ruta.',
                        accion: 'Llama primero a los que dejaron de comprar y a los que cayeron más del 30%.',
                    }}
                />
                <div className="compare-controls">
                    <fieldset className="compare-seg" aria-label="Ruta de la cartera a revisar">
                        {entities.map((entity, index) => (
                            <button
                                type="button"
                                key={entity.id}
                                aria-pressed={selectedEntity?.id === entity.id}
                                onClick={() => {
                                    setSelectedId(entity.id);
                                    setVisible(PAGE_SIZE);
                                }}
                            >
                                <span
                                    className="compare-entity-dot"
                                    style={{ background: ENTITY_COLORS[index % ENTITY_COLORS.length] }}
                                />
                                {entity.name}
                            </button>
                        ))}
                    </fieldset>
                </div>
            </div>
            {previous && (
                <div className="compare-caption">
                    Señales contra el período anterior ({formatShortRange(previous.from, previous.to)}).
                </div>
            )}
            <div className="compare-client-chips">
                <span className="compare-client-chip lost">
                    {counts.lost} {counts.lost === 1 ? 'dejó' : 'dejaron'} de comprar
                </span>
                <span className="compare-client-chip warn">
                    {counts.warn} {counts.warn === 1 ? 'cayó' : 'cayeron'} más de 30%
                </span>
                <span className="compare-client-chip info">{counts.info} con una sola factura</span>
                <span className="compare-client-chip total">Monto en juego: {formatCurrency(counts.total)}</span>
            </div>
            {signals.length === 0 ? (
                <div className="compare-empty">Sin señales para llamar en la cartera de esta ruta.</div>
            ) : (
                <>
                    <div className="compare-table-wrap">
                        <table className="compare-table compare-clients-table">
                            <thead>
                                <tr>
                                    <th scope="col">Cliente</th>
                                    <th scope="col">Situación</th>
                                    <th scope="col">Antes</th>
                                    <th scope="col">Ahora</th>
                                    <th scope="col">Oportunidad</th>
                                </tr>
                            </thead>
                            <tbody>
                                {shown.map((row) => (
                                    <tr key={row.id}>
                                        <td className="compare-table-name" title={row.name}>
                                            {row.name}
                                        </td>
                                        <td>
                                            <span className={`compare-signal ${row.tone}`}>{row.label}</span>
                                        </td>
                                        <td className="compare-table-number">
                                            {row.before > 0 ? formatCurrency(row.before) : '—'}
                                        </td>
                                        <td className="compare-table-number">{formatCurrency(row.now)}</td>
                                        <td className={`compare-table-number compare-signal-value ${row.tone}`}>
                                            {formatCurrency(row.opportunity)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="compare-table-footer">
                        <span>
                            Mostrando {shown.length} de {signals.length}
                        </span>
                        {signals.length > visible && (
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

export default CompareClients;
