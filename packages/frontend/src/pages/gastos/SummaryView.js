import ChartTooltip from 'components/ChartTooltip';
import KpiCard from 'components/Dashboard/KpiCard';
import PanelHelpTitle from 'components/Dashboard/PanelHelpTitle';
import DateRangePicker from 'components/DateRangePicker';
import DonutOverview from 'components/DonutOverview';
import { useExpensesAccess } from 'components/Expenses/access';
import ExpenseDrawer from 'components/Expenses/ExpenseDrawer';
import { behaviorLabel, behaviorTone } from 'components/Expenses/format';
import MonthlySeries from 'components/Expenses/MonthlySeries';
import StatementPanel from 'components/Expenses/StatementPanel';
import Table from 'components/Table';
import { ShowNoeContext } from 'context/show_noe';
import { useExpenseSummary } from 'hooks/useExpenses';
import { useContext, useMemo, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Spinner from 'react-bootstrap/Spinner';
import { computeComparison, formatCurrency, formatPercent } from 'utils/format';

const kpiHelp = {
    neta: {
        que: 'Lo que queda después de restar todos los gastos a la utilidad bruta.',
        leer: 'Es la ganancia real de gestión del período: incluye sueldos, servicios, transporte, impuestos operativos y financieros.',
        servir: 'Saber si el negocio realmente deja plata.',
        accion: 'Si baja, revisa qué grupo de gasto creció en el estado de resultados.',
    },
    bruta: {
        que: 'Lo que queda de las ventas después de restar el costo de la mercancía.',
        leer: 'Es la misma cifra del dashboard de ventas; todavía no descuenta los gastos del negocio.',
        servir: 'Comparar el margen de la mercancía con la utilidad final.',
        accion: 'Si la utilidad bruta crece pero la neta no, los gastos se están comiendo el margen.',
    },
    gastos: {
        que: 'Todo lo que gastaste en el período, sin contar los gastos anulados.',
        leer: 'Incluye gastos fijos, variables y mixtos, por el total del comprobante.',
        servir: 'Medir cuánto cuesta operar el negocio.',
        accion: 'Compáralo con la utilidad neta: si los gastos crecen más rápido que las ventas, el margen cae.',
    },
    fijos: {
        que: 'Gastos que se pagan igual aunque vendas más o menos (alquiler, sueldos).',
        leer: 'Se calculan por el comportamiento de la categoría: fijo, variable o mixto.',
        servir: 'Saber cuánto cuesta mantener la estructura abierta.',
        accion: 'Revísalos primero: son los que más pesan cuando las ventas bajan.',
    },
    variables: {
        que: 'Gastos que crecen con la actividad (comisiones, fletes, combustible).',
        leer: 'Se calculan por el comportamiento de la categoría.',
        servir: 'Ver cuánto del gasto acompaña a las ventas.',
        accion: 'Si crecen más que las ventas, revisa precios y comisiones.',
    },
    equilibrio: {
        que: 'Las ventas que necesitabas en el período para cubrir los gastos fijos.',
        leer: 'Se calcula como gastos fijos divididos entre el porcentaje de margen de contribución. Aparece «—» si no hay ventas o el margen no es positivo.',
        servir: 'Saber cuánto necesitas vender para no perder.',
        accion: 'Compáralo con las ventas del período: si vendiste por debajo, el resultado operativo fue negativo.',
    },
};

const columns = [
    { Header: 'Grupo', accessor: 'grupo' },
    { Header: 'Categoría', accessor: 'categoria' },
    {
        Header: 'Tipo',
        accessor: 'comportamiento',
        disableSortBy: true,
        Cell: ({ value }) => (
            <span className={`exp-badge exp-badge-${behaviorTone(value)}`}>{behaviorLabel(value)}</span>
        ),
    },
    {
        Header: 'Monto',
        accessor: 'total',
        Cell: ({ value }) => (
            <span className="exp-numeric">
                <strong>{formatCurrency(value)}</strong>
            </span>
        ),
    },
    {
        Header: '% ventas',
        accessor: 'shareSales',
        disableSortBy: true,
        Cell: ({ value }) => <span className="exp-numeric">{value}</span>,
    },
    {
        Header: '% del gasto',
        accessor: 'shareTotal',
        disableSortBy: true,
        Cell: ({ value }) => <span className="exp-numeric">{value}</span>,
    },
];

export default function SummaryView({ range, onRangeChange }) {
    const { showNoe } = useContext(ShowNoeContext);
    const { canManageExpenses } = useExpensesAccess();
    const filters = { from: range.from, to: range.to, showNoe: showNoe ? 'true' : 'false' };
    const { data, error, isValidating, mutate } = useExpenseSummary(filters);
    const [drawer, setDrawer] = useState(null);

    const groups = data?.gastos?.grupos || [];
    const donutData = useMemo(
        () =>
            groups
                .filter((group) => Number(group.total) > 0)
                .map((group) => ({ id: group.key, label: group.nombre, value: group.total })),
        [groups],
    );
    const detailRows = useMemo(
        () =>
            groups.flatMap((group) =>
                group.categorias.map((category) => ({
                    id: `${group.key}-${category.id}`,
                    grupo: group.nombre,
                    categoria: category.nombre,
                    comportamiento: category.comportamiento,
                    total: category.total,
                    shareSales:
                        Number(data.ventas.total) > 0
                            ? formatPercent((Number(category.total) / Number(data.ventas.total)) * 100)
                            : '—',
                    shareTotal:
                        Number(data.gastos.total) > 0
                            ? formatPercent((Number(category.total) / Number(data.gastos.total)) * 100)
                            : '—',
                })),
            ),
        [groups, data],
    );

    const kpis = data
        ? [
              {
                  label: 'Utilidad neta',
                  value: formatCurrency(data.indicadores.utilidadNeta),
                  comparison: computeComparison(data.indicadores.utilidadNeta, data.anterior.utilidadNeta),
                  icon: 'chart',
                  accent: 'green',
                  help: kpiHelp.neta,
              },
              {
                  label: 'Utilidad bruta',
                  value: formatCurrency(data.ventas.utilidadBruta),
                  comparison: computeComparison(data.ventas.utilidadBruta, data.anterior.utilidadBruta),
                  icon: 'money',
                  accent: 'blue',
                  help: kpiHelp.bruta,
              },
              {
                  label: 'Gastos del período',
                  value: formatCurrency(data.gastos.total),
                  comparison: computeComparison(data.gastos.total, data.anterior.gastos),
                  invertTrend: true,
                  icon: 'receipt',
                  accent: 'amber',
                  help: kpiHelp.gastos,
              },
              {
                  label: 'Gastos fijos',
                  value: formatCurrency(data.gastos.fijos),
                  comparison: computeComparison(data.gastos.fijos, data.anterior.fijos),
                  invertTrend: true,
                  icon: 'package',
                  accent: 'orange',
                  help: kpiHelp.fijos,
              },
              {
                  label: 'Gastos variables',
                  value: formatCurrency(data.gastos.variables),
                  comparison: computeComparison(data.gastos.variables, data.anterior.variables),
                  invertTrend: true,
                  icon: 'ticket',
                  accent: 'pink',
                  help: kpiHelp.variables,
              },
              {
                  label: 'Punto de equilibrio',
                  value:
                      data.indicadores.puntoEquilibrio == null ? '—' : formatCurrency(data.indicadores.puntoEquilibrio),
                  icon: 'scale',
                  accent: 'cyan',
                  help: kpiHelp.equilibrio,
              },
          ]
        : [];

    return (
        <section className="d-flex flex-column gap-3 exp-view">
            <header className="clients-content-wrapper report-page-header">
                <h4 className="m-0 text-light">Utilidad</h4>
                <div className="report-page-filters">
                    <DateRangePicker initialFrom={range.from} initialTo={range.to} onChange={onRangeChange} />
                    {canManageExpenses && <Button onClick={() => setDrawer({ expense: null })}>Registrar gasto</Button>}
                </div>
            </header>
            {error && (
                <Alert variant="danger" role="alert">
                    {error.message}
                    <Button variant="link" onClick={() => mutate()}>
                        Reintentar
                    </Button>
                </Alert>
            )}
            {!data && !error && (
                <div className="exp-loading" role="status">
                    <Spinner animation="border" size="sm" /> Cargando utilidad…
                </div>
            )}
            {data && (
                <div className="d-flex flex-column gap-3" aria-busy={isValidating}>
                    <div className="dashboard-kpi-grid dashboard-kpi-grid-compact exp-kpis">
                        {kpis.map((kpi) => (
                            <div key={kpi.label}>
                                <KpiCard {...kpi} />
                            </div>
                        ))}
                    </div>
                    {Number(data.gastos.total) === 0 && (
                        <Alert variant="info" className="exp-callout" role="status">
                            <span>
                                Aún no hay gastos registrados en este período. La utilidad neta es igual a la utilidad
                                bruta.
                            </span>
                            {canManageExpenses && (
                                <Button size="sm" variant="primary" onClick={() => setDrawer({ expense: null })}>
                                    Registrar el primero
                                </Button>
                            )}
                        </Alert>
                    )}
                    <div className="row g-3">
                        <div className="col-12 col-lg-7">
                            <StatementPanel ventas={data.ventas} gastos={data.gastos} indicadores={data.indicadores} />
                        </div>
                        <div className="col-12 col-lg-5">
                            <div className="dashboard-panel exp-donut-panel">
                                <DonutOverview
                                    data={donutData}
                                    title="Gastos por grupo"
                                    help={{
                                        que: 'Reparte los gastos del período entre los grupos: personal, local, logística, comercialización, administración, impuestos y otros.',
                                        leer: 'Cada porción es un grupo; el porcentaje es su peso dentro del total de gastos.',
                                        servir: 'Ver de un vistazo dónde se concentra el gasto.',
                                        accion: 'Abre el detalle para revisar cada grupo completo.',
                                    }}
                                    ariaLabel="Distribución de gastos por grupo"
                                    centerLabel="grupos"
                                    remainingLabel={(count) => (count === 1 ? 'Otro grupo' : `Otros ${count} grupos`)}
                                    detailsLabel={(count) => (count === 1 ? 'Ver el grupo' : `Ver los ${count} grupos`)}
                                    detailsId="exp-group-details"
                                    detailsTitle="Gastos por grupo"
                                    detailsSubtitle="Monto y proporción de cada grupo en el período seleccionado."
                                    tooltip={({ datum }) => (
                                        <ChartTooltip title={datum.label} color={datum.color}>
                                            <span>Monto</span>
                                            <strong>{formatCurrency(datum.value)}</strong>
                                            <span>Del gasto</span>
                                            <strong>
                                                {Number(data.gastos.total) > 0
                                                    ? formatPercent(
                                                          (Number(datum.value) / Number(data.gastos.total)) * 100,
                                                      )
                                                    : '—'}
                                            </strong>
                                        </ChartTooltip>
                                    )}
                                    emptyMessage="Sin gastos registrados en este período"
                                />
                            </div>
                        </div>
                    </div>
                    <MonthlySeries serie={data.serie} />
                    <div className="dashboard-panel exp-detail-panel">
                        <PanelHelpTitle
                            title="Detalle por categoría"
                            help={{
                                que: 'Monto de cada categoría de gasto en el período, con su grupo y comportamiento.',
                                leer: '% ventas muestra el peso sobre las ventas; % del gasto, el peso sobre el total de gastos.',
                                servir: 'Encontrar la categoría que explica el gasto.',
                                accion: 'Ordena por monto y revisa las primeras: ahí suele estar la oportunidad de recorte.',
                            }}
                        />
                        <Table
                            data={detailRows}
                            columns={columns}
                            maxHeight={420}
                            showFooter
                            summaries={{ total: detailRows.length ? formatCurrency(data.gastos.total) : undefined }}
                            sorting={{ enabled: true, sortBy: [{ id: 'total', desc: true }] }}
                            emptyMessage="Sin gastos en el período"
                            emptySubtitle="Registra un gasto para ver el detalle por categoría."
                        />
                    </div>
                </div>
            )}
            {drawer && (
                <ExpenseDrawer
                    expense={drawer.expense}
                    onClose={() => setDrawer(null)}
                    onSaved={(_saved, { keepOpen }) => {
                        mutate();
                        if (!keepOpen) setDrawer(null);
                    }}
                />
            )}
        </section>
    );
}
