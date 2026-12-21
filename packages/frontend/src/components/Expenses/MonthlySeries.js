import { ResponsiveBar } from '@nivo/bar';
import ChartTooltip from 'components/ChartTooltip';
import PanelHelpTitle from 'components/Dashboard/PanelHelpTitle';
import { formatCurrency, getReportCurrency } from 'utils/format';
import { shortMonth } from './format';

const nivoTheme = {
    axis: {
        ticks: { text: { fill: '#adb5bd', fontSize: 11 }, line: { stroke: '#2f3338' } },
        domain: { line: { stroke: '#2f3338' } },
    },
    grid: { line: { stroke: '#2f3338', strokeDasharray: '4 4' } },
    legends: { text: { fill: '#adb5bd', fontSize: 11 } },
    tooltip: {
        container: {
            background: '#1a1d21',
            color: '#e9ecef',
            border: '1px solid #2f3338',
            borderRadius: '8px',
            fontSize: '13px',
        },
    },
};

const axisMoney = (value) =>
    Number(value) >= 1000 ? `${getReportCurrency()} ${(Number(value) / 1000).toFixed(0)}k` : formatCurrency(value);

export default function MonthlySeries({ serie }) {
    const data = serie.map((row) => ({
        mes: shortMonth(row.mes),
        Gastos: row.gastos,
        'Utilidad neta': row.utilidadNeta,
        detalle: row,
    }));
    const empty = serie.every((row) => Number(row.ventas) === 0 && Number(row.gastos) === 0);
    return (
        <div className="dashboard-panel exp-series">
            <PanelHelpTitle
                title="Evolución mensual"
                help={{
                    que: 'Gastos y utilidad neta de los últimos seis meses, hasta la fecha final del período.',
                    leer: 'Cada mes tiene dos barras: en ámbar lo que gastaste y en verde lo que te quedó.',
                    servir: 'Ver la tendencia: si los gastos crecen más que la utilidad, el margen se está achicando.',
                    accion: 'Cambia el rango de fechas para revisar otro cierre.',
                }}
            />
            {empty ? (
                <p className="exp-empty">Sin ventas ni gastos en los últimos seis meses.</p>
            ) : (
                <div style={{ height: 300 }}>
                    <ResponsiveBar
                        data={data}
                        keys={['Gastos', 'Utilidad neta']}
                        indexBy="mes"
                        theme={nivoTheme}
                        margin={{ top: 10, right: 20, bottom: 40, left: 65 }}
                        padding={0.3}
                        colors={['#f59e0b', '#22c55e']}
                        borderRadius={3}
                        valueScale={{ type: 'linear' }}
                        indexScale={{ type: 'band', round: true }}
                        axisBottom={{ tickSize: 5, tickPadding: 5 }}
                        axisLeft={{ tickSize: 5, tickPadding: 5, format: axisMoney }}
                        enableGridX={false}
                        enableLabel={false}
                        legends={[
                            {
                                dataFrom: 'keys',
                                anchor: 'bottom',
                                direction: 'row',
                                translateY: 34,
                                itemWidth: 100,
                                itemHeight: 16,
                                itemsSpacing: 8,
                                symbolSize: 10,
                                symbolShape: 'square',
                                itemTextColor: '#adb5bd',
                            },
                        ]}
                        tooltip={({ data: row }) => (
                            <ChartTooltip title={row.detalle.mes} description="Ventas, gastos y lo que queda del mes">
                                <span>Ventas</span>
                                <strong>{formatCurrency(row.detalle.ventas)}</strong>
                                <span>Utilidad bruta</span>
                                <strong>{formatCurrency(row.detalle.utilidadBruta)}</strong>
                                <span>Gastos</span>
                                <strong>{formatCurrency(row.detalle.gastos)}</strong>
                                <span>Utilidad neta</span>
                                <strong>{formatCurrency(row.detalle.utilidadNeta)}</strong>
                            </ChartTooltip>
                        )}
                    />
                </div>
            )}
        </div>
    );
}
