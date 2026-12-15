import { ResponsiveLine } from '@nivo/line';
import ChartTooltip from 'components/ChartTooltip';
import { Fragment, useMemo, useState } from 'react';
import PanelHelpTitle from '../PanelHelpTitle';
import {
    buildTrendBuckets,
    compareDelta,
    compareTheme,
    ENTITY_COLORS,
    formatAxisValue,
    formatMetricValue,
    formatSignedMetric,
    sampleTickValues,
    trendDateLabel,
} from './compare';

const CompareTrend = ({ entities, series, metric, metricLabel, dateRange }) => {
    const [mode, setMode] = useState('joint');
    const { rows, weekly } = useMemo(
        () => buildTrendBuckets({ series, entities, metric, from: dateRange.from, to: dateRange.to }),
        [series, entities, metric, dateRange.from, dateRange.to],
    );
    const keys = useMemo(() => rows.map((row) => row.key), [rows]);
    const tickValues = useMemo(() => sampleTickValues(keys, 6), [keys]);
    const hasData = useMemo(
        () => rows.some((row) => entities.some((entity) => Number(row.values[entity.id] || 0) !== 0)),
        [rows, entities],
    );
    const sharedMax = useMemo(() => {
        const max = Math.max(0, ...rows.flatMap((row) => entities.map((entity) => Number(row.values[entity.id] || 0))));
        return max > 0 ? max * 1.05 : 1;
    }, [rows, entities]);

    const baseEntity = entities[0];
    const lineData = useMemo(
        () =>
            entities.map((entity) => ({
                id: entity.id,
                data: rows.map((row) => ({ x: row.key, y: Number(row.values[entity.id] || 0) })),
            })),
        [entities, rows],
    );

    const renderTooltip = (key) => {
        const row = rows.find((item) => item.key === key);
        if (!row) return null;
        return (
            <ChartTooltip title={trendDateLabel(key, weekly)}>
                {entities.map((entity, index) => {
                    const value = Number(row.values[entity.id] || 0);
                    const { delta } = compareDelta(value, row.values[baseEntity.id] || 0);
                    return (
                        <Fragment key={entity.id}>
                            <span className="compare-tooltip-entity">
                                <span
                                    className="compare-entity-dot"
                                    style={{ background: ENTITY_COLORS[index % ENTITY_COLORS.length] }}
                                />
                                {entity.name}
                            </span>
                            <strong>
                                {formatMetricValue(metric, value)}
                                {index > 0 && (
                                    <span
                                        className={`compare-tooltip-delta ${delta > 0 ? 'up' : delta < 0 ? 'down' : ''}`}
                                    >
                                        {' '}
                                        ({formatSignedMetric(metric, delta)})
                                    </span>
                                )}
                            </strong>
                        </Fragment>
                    );
                })}
            </ChartTooltip>
        );
    };

    const axisBottom = {
        tickSize: 5,
        tickPadding: 5,
        tickValues,
        format: (value) => trendDateLabel(value, weekly),
    };
    const axisLeft = {
        tickSize: 5,
        tickPadding: 5,
        format: (value) => formatAxisValue(metric, value),
    };
    const sliceTooltip = ({ slice }) => renderTooltip(slice.points[0]?.data.x);

    return (
        <section className="compare-section">
            <div className="compare-section-head">
                <PanelHelpTitle
                    title="Evolución"
                    help={{
                        que: `Valor de ${metricLabel.toLowerCase()} por día para cada entidad (semanal si el rango supera 60 días).`,
                        leer: 'Cada línea es una entidad con su color; la escala vertical es la misma para todas. Pasa el cursor para ver los valores y la diferencia contra la base.',
                        servir: 'Ver si la diferencia es constante o se concentra en fechas puntuales.',
                    }}
                />
                <div className="compare-controls">
                    <fieldset className="compare-seg" aria-label="Disposición de la tendencia">
                        <button type="button" aria-pressed={mode === 'joint'} onClick={() => setMode('joint')}>
                            Juntas
                        </button>
                        <button type="button" aria-pressed={mode === 'split'} onClick={() => setMode('split')}>
                            Separadas
                        </button>
                    </fieldset>
                </div>
            </div>
            {!hasData ? (
                <div className="compare-empty">Sin movimientos de {metricLabel.toLowerCase()} en el período.</div>
            ) : (
                <>
                    {mode === 'joint' && (
                        <>
                            <div className="compare-legend">
                                {entities.map((entity, index) => (
                                    <span className="compare-legend-item" key={entity.id}>
                                        <span
                                            className="compare-entity-dot"
                                            style={{ background: ENTITY_COLORS[index % ENTITY_COLORS.length] }}
                                        />
                                        {entity.name}
                                    </span>
                                ))}
                            </div>
                            <div className="compare-trend-chart">
                                <ResponsiveLine
                                    data={lineData}
                                    colors={ENTITY_COLORS.slice(0, entities.length)}
                                    theme={compareTheme}
                                    margin={{ top: 12, right: 18, bottom: 34, left: 62 }}
                                    xScale={{ type: 'point' }}
                                    yScale={{ type: 'linear', min: 0, max: sharedMax, stacked: false }}
                                    curve="monotoneX"
                                    animate={false}
                                    enableGridX={false}
                                    axisTop={null}
                                    axisRight={null}
                                    axisBottom={axisBottom}
                                    axisLeft={axisLeft}
                                    pointSize={rows.length > 40 ? 0 : 4}
                                    pointBorderWidth={1}
                                    pointBorderColor="#1a1d21"
                                    enableSlices="x"
                                    sliceTooltip={sliceTooltip}
                                    role="img"
                                    ariaLabel={`Evolución de ${metricLabel.toLowerCase()} por entidad`}
                                />
                            </div>
                        </>
                    )}
                    {mode === 'split' && (
                        <div className="compare-trend-grid">
                            {entities.map((entity, index) => (
                                <div className="compare-trend-panel" key={entity.id}>
                                    <div className="compare-trend-panel-head">
                                        <span
                                            className="compare-entity-dot"
                                            style={{ background: ENTITY_COLORS[index % ENTITY_COLORS.length] }}
                                        />
                                        <span className="compare-trend-panel-name">{entity.name}</span>
                                        <strong>{formatMetricValue(metric, entity.kpis?.[metric] ?? 0)}</strong>
                                    </div>
                                    <div className="compare-trend-panel-chart">
                                        <ResponsiveLine
                                            data={[lineData[index]]}
                                            colors={[ENTITY_COLORS[index % ENTITY_COLORS.length]]}
                                            theme={compareTheme}
                                            margin={{ top: 8, right: 12, bottom: 26, left: 56 }}
                                            xScale={{ type: 'point' }}
                                            yScale={{ type: 'linear', min: 0, max: sharedMax, stacked: false }}
                                            curve="monotoneX"
                                            animate={false}
                                            enableGridX={false}
                                            axisTop={null}
                                            axisRight={null}
                                            axisBottom={axisBottom}
                                            axisLeft={axisLeft}
                                            pointSize={0}
                                            enableSlices="x"
                                            sliceTooltip={sliceTooltip}
                                            role="img"
                                            ariaLabel={`Evolución de ${metricLabel.toLowerCase()} de ${entity.name}`}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </>
            )}
        </section>
    );
};

export default CompareTrend;
