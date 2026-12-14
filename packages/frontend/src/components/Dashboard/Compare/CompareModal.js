import Modal from 'components/Modal';
import { useDashboardCompare } from 'hooks/useDashboard';
import { useEffect, useMemo, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import CompareDrivers from './CompareDrivers';
import CompareKpis from './CompareKpis';
import CompareTable from './CompareTable';
import CompareTrend from './CompareTrend';
import { DIMENSION_LABELS, explainOptions, METRIC_DEFS, metricOptions } from './compare';
import './compare.css';

const CompareModal = ({ show, onClose, comparison, dateRange, showNoe }) => {
    const dimension = comparison?.dimension;
    const items = comparison?.items || [];
    const ids = useMemo(() => items.map((item) => item.id), [items]);
    const [explainBy, setExplainBy] = useState(() => DIMENSION_LABELS[dimension]?.defaultExplainBy || 'cliente');
    const [metric, setMetric] = useState('sales');
    const [compareId, setCompareId] = useState(null);

    useEffect(() => {
        setExplainBy(DIMENSION_LABELS[dimension]?.defaultExplainBy || 'cliente');
        setMetric('sales');
        setCompareId(null);
    }, [dimension]);

    const { data, error, isLoading, mutate } = useDashboardCompare({
        dateRange,
        showNoe,
        dimension,
        explainBy,
        ids,
        enabled: show && ids.length >= 2,
    });

    const entities = data?.entities || [];
    const baseEntity = entities[0];
    const targetEntity = entities.find((entity) => entity.id === compareId) || entities[1];
    const financial = entities.some((entity) => Object.hasOwn(entity.kpis || {}, 'profit'));
    const metrics = metricOptions(financial);
    const selectedMetric = metrics.some((option) => option.key === metric) ? metric : 'sales';
    const metricLabel = METRIC_DEFS[selectedMetric]?.label || 'Ventas';
    const breakdown = data && data.explainBy === explainBy ? data.breakdown : null;
    const breakdownLoading = isLoading || (!!data && data.explainBy !== explainBy);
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
                {!data && isLoading && !error && (
                    <div className="compare-loading">
                        <span className="spinner-border" role="status" aria-hidden="true" />
                    </div>
                )}
                {data && (
                    <>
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
                        </div>
                        <CompareKpis entities={entities} financial={financial} />
                        <CompareTrend
                            entities={entities}
                            series={data.series}
                            metric={selectedMetric}
                            metricLabel={metricLabel}
                            dateRange={dateRange}
                        />
                        <CompareDrivers
                            entities={entities}
                            breakdown={breakdown}
                            loading={breakdownLoading}
                            metric={selectedMetric}
                            metricLabel={metricLabel}
                            explainBy={explainBy}
                            explainByOptions={explainOptions(dimension)}
                            onExplainByChange={setExplainBy}
                            compareId={targetEntity?.id}
                            onCompareIdChange={setCompareId}
                        />
                        <CompareTable
                            entities={entities}
                            breakdown={breakdown}
                            loading={breakdownLoading}
                            metric={selectedMetric}
                            metricLabel={metricLabel}
                            explainBy={explainBy}
                            baseId={baseEntity?.id}
                            compareId={targetEntity?.id}
                        />
                    </>
                )}
            </Modal.Body>
        </Modal>
    );
};

export default CompareModal;
