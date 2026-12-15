import Modal from 'components/Modal';
import { useDashboardCompare } from 'hooks/useDashboard';
import { useEffect, useMemo, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import CompareClients from './CompareClients';
import CompareFactors from './CompareFactors';
import CompareSummary from './CompareSummary';
import CompareTable from './CompareTable';
import CompareTopEntities from './CompareTopEntities';
import CompareTrend from './CompareTrend';
import { DIMENSION_LABELS, ENTITY_COLORS, EXPLAIN_LABELS, explainOptions, METRIC_DEFS, metricOptions } from './compare';
import './compare.css';

const CompareModal = ({ show, onClose, comparison, dateRange, showNoe }) => {
    const dimension = comparison?.dimension;
    const items = comparison?.items || [];
    const ids = useMemo(() => items.map((item) => item.id), [items]);
    const [explainBy, setExplainBy] = useState(() => DIMENSION_LABELS[dimension]?.defaultExplainBy || 'producto');
    const [metric, setMetric] = useState('profit');
    const [compareId, setCompareId] = useState(null);
    const [detailOpen, setDetailOpen] = useState(false);
    const [previous, setPrevious] = useState(null);

    useEffect(() => {
        setExplainBy(DIMENSION_LABELS[dimension]?.defaultExplainBy || 'producto');
        setMetric('profit');
        setCompareId(null);
        setDetailOpen(false);
        setPrevious(null);
    }, [dimension]);

    const { data, error, isLoading, mutate } = useDashboardCompare({
        dateRange,
        showNoe,
        dimension,
        explainBy,
        ids,
        enabled: show && ids.length >= 2,
    });

    const cacheKey = [
        dimension || '',
        dateRange?.from || '',
        dateRange?.to || '',
        showNoe ? '1' : '0',
        ids.join(','),
    ].join('|');
    useEffect(() => {
        if (data) setPrevious({ key: cacheKey, data });
    }, [data, cacheKey]);
    const cachedData = previous?.key === cacheKey ? previous.data : null;
    const view = data || cachedData;

    const entities = view?.entities || [];
    const baseEntity = entities[0];
    const targetEntity = entities.find((entity) => entity.id === compareId) || entities[1];
    const targetIndex = entities.findIndex((entity) => entity.id === targetEntity?.id);
    const compareColor = ENTITY_COLORS[(targetIndex >= 0 ? targetIndex : 1) % ENTITY_COLORS.length];
    const financial = entities.some((entity) => Object.hasOwn(entity.kpis || {}, 'profit'));
    const metrics = metricOptions(financial);
    const selectedMetric = metrics.some((option) => option.key === metric) ? metric : metrics[0]?.key || 'sales';
    const metricLabel = METRIC_DEFS[selectedMetric]?.label || 'Ventas';
    const options = explainOptions(dimension);
    const activeExplainBy = options.includes(explainBy) ? explainBy : options[0];
    const breakdown = data && data.explainBy === activeExplainBy ? data.breakdown : null;
    const breakdownLoading = !data || (!!view && view.explainBy !== activeExplainBy);
    const title = entities.length
        ? entities.map((entity) => entity.name).join(' vs ')
        : items.map((item) => item.name).join(' vs ');

    return (
        <Modal show={show} size="xl" onHide={onClose} backdrop="static" scrollable className="compare-modal">
            <Modal.Header closeButton>
                <div>
                    <Modal.Title>{title}</Modal.Title>
                    <div className="modal-subtitle">
                        {dateRange.from} — {dateRange.to}
                        {baseEntity ? ` · Base: ${baseEntity.name}` : ''}
                    </div>
                </div>
            </Modal.Header>
            <Modal.Body>
                {error && (
                    <Alert variant="danger" className="compare-alert">
                        No se pudo cargar la comparación.
                        <button type="button" className="btn btn-link" onClick={() => mutate()}>
                            Reintentar
                        </button>
                    </Alert>
                )}
                {!view && isLoading && !error && (
                    <div className="compare-loading">
                        <span className="spinner-border" role="status" aria-hidden="true" />
                    </div>
                )}
                {view && (
                    <>
                        <CompareSummary entities={entities} financial={financial} dimension={dimension} />
                        <div className="compare-toolbar">
                            <span className="compare-toolbar-label">Métrica analizada</span>
                            <fieldset className="compare-seg" aria-label="Métrica analizada">
                                {metrics.map((option) => (
                                    <button
                                        type="button"
                                        key={option.key}
                                        aria-pressed={selectedMetric === option.key}
                                        onClick={() => setMetric(option.key)}
                                    >
                                        {option.label}
                                    </button>
                                ))}
                            </fieldset>
                            {entities.length > 2 && (
                                <>
                                    <span className="compare-toolbar-label">Comparar contra</span>
                                    <fieldset className="compare-seg" aria-label="Entidad comparada contra la base">
                                        {entities.slice(1).map((entity) => (
                                            <button
                                                type="button"
                                                key={entity.id}
                                                aria-pressed={targetEntity?.id === entity.id}
                                                onClick={() => setCompareId(entity.id)}
                                            >
                                                {entity.name}
                                            </button>
                                        ))}
                                    </fieldset>
                                </>
                            )}
                        </div>
                        {dimension === 'ruta' && (
                            <CompareFactors
                                baseEntity={baseEntity}
                                compareEntity={targetEntity}
                                compareColor={compareColor}
                            />
                        )}
                        <CompareTopEntities
                            entities={entities}
                            dimension={dimension}
                            breakdown={breakdown}
                            loading={breakdownLoading}
                            metric={selectedMetric}
                            metricLabel={metricLabel}
                            explainBy={activeExplainBy}
                            explainByOptions={options}
                            onExplainByChange={setExplainBy}
                        />
                        {dimension === 'ruta' && (
                            <CompareClients entities={entities} clients={view.clients || []} dateRange={dateRange} />
                        )}
                        <CompareTrend
                            entities={entities}
                            series={view.series}
                            metric={selectedMetric}
                            metricLabel={metricLabel}
                            dateRange={dateRange}
                        />
                        <section className="compare-section compare-detail">
                            <button
                                type="button"
                                className="compare-collapse-btn"
                                aria-expanded={detailOpen}
                                onClick={() => setDetailOpen((open) => !open)}
                            >
                                <span className="compare-collapse-arrow" aria-hidden="true">
                                    {detailOpen ? '▾' : '▸'}
                                </span>
                                <span className="compare-collapse-title">
                                    Detalle por {EXPLAIN_LABELS[activeExplainBy].toLowerCase()}
                                </span>
                                <span className="compare-collapse-hint">
                                    {detailOpen ? 'Ocultar tabla' : 'Ver tabla completa y ordenable'}
                                </span>
                            </button>
                            {detailOpen && (
                                <div className="compare-detail-body">
                                    <CompareTable
                                        entities={entities}
                                        breakdown={breakdown}
                                        loading={breakdownLoading}
                                        metric={selectedMetric}
                                        metricLabel={metricLabel}
                                        explainBy={activeExplainBy}
                                    />
                                </div>
                            )}
                        </section>
                    </>
                )}
            </Modal.Body>
        </Modal>
    );
};

export default CompareModal;
