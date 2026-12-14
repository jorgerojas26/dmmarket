import { fetchSalesExport } from 'api/sales';
import { useAuth } from 'auth/context';
import GroupSales from 'components/Cards/GroupSales';
import { useDashboardParetoRaw, useDashboardSalesRaw } from 'hooks/useDashboard';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { computeComparison, formatCurrency, formatNumber, formatPercent } from 'utils/format';
import CompareModal from './Compare/CompareModal';
import CompareTray from './Compare/CompareTray';
import { entityId, MAX_COMPARE_ENTITIES } from './Compare/compare';
import KpiCard from './KpiCard';
import PanelHelpTitle from './PanelHelpTitle';
import ParetoChart from './ParetoChart';
import RankedList from './RankedList';
import RouteSalesChart from './RouteSalesChart';

const SALES_PARETO_CONFIG = { inventoryValueKey: 'inventoryValue' };

// Config del Pareto para el modo "compras sin vender": productos comprados en el
// rango sin ninguna venta en el mismo rango, rankeados por inversión.
const PURCHASES_PARETO_CONFIG = {
    inventoryValueKey: 'inventoryValue',
    nameKey: 'product',
    valueKey: 'totalPurchased',
    quantityKey: 'quantity',
    entityLabel: 'Producto',
    valueLabel: 'Inversión',
    valueAxisLabel: 'Inversión en Compras',
    axisLegend: 'Productos comprados sin vender (ordenados por inversión)',
    summaryValueKey: 'purchasedPercent',
    summaryPctLabel: 'de inversión',
    summaryTotalKey: 'totalProducts',
    summaryTotalLabel: 'Total SKUs',
    summaryTotalUnit: 'productos',
    title: 'Análisis Pareto (ABC)',
    subtitle: 'Compras sin vender: 80% del capital atascado en el 20% de los productos',
    pdfTitle: 'Análisis Pareto (ABC) de Compras sin Vender',
    allFilterLabel: 'Todos los productos',
    emptyTableMessage: 'Sin productos en esta clase',
};

const NEW_PAGE_SIZE = 20;

const PARETO_MODES = [
    { key: 'ventas', label: 'Ventas' },
    { key: 'compras-sin-vender', label: 'Compras sin vender' },
];

const SalesDashboard = ({ dateRange, showNoe, ruta = null }) => {
    const { has } = useAuth();
    const { data, error, isLoading } = useDashboardSalesRaw(dateRange, showNoe, ruta);
    const [comparison, setComparison] = useState(null);
    const [compareOpen, setCompareOpen] = useState(false);
    const [paretoMode, setParetoMode] = useState('ventas');
    const [paretoSort, setParetoSort] = useState(null); // { id, desc } | null = default del modo
    const [newSearch, setNewSearch] = useState('');
    const [newPage, setNewPage] = useState(1);
    const [newSort, setNewSort] = useState({ id: 'firstPurchaseDate', desc: true });
    const financial = Object.hasOwn(data?.kpis || {}, 'totalNetProfit');
    const allowPareto =
        has(paretoMode === 'compras-sin-vender' ? 'sales.unsold.read' : 'sales.pareto.read') &&
        has(paretoMode === 'compras-sin-vender' ? 'sales.unsold.amounts' : 'sales.pareto.amounts');
    const inventoryValueKey = has(
        paretoMode === 'compras-sin-vender' ? 'sales.unsold.inventory' : 'sales.pareto.inventory',
    )
        ? 'inventoryValue'
        : null;
    const paretoMetric = paretoMode === 'compras-sin-vender' ? 'totalPurchased' : financial ? 'netProfit' : 'rawProfit';
    const paretoConfig = {
        ...(paretoMode === 'compras-sin-vender' ? PURCHASES_PARETO_CONFIG : SALES_PARETO_CONFIG),
        ...(paretoMetric === 'rawProfit'
            ? {
                  valueKey: 'rawProfit',
                  valueLabel: 'Ventas',
                  valueAxisLabel: 'Ventas brutas',
                  axisLegend: 'Productos ordenados por ventas',
                  summaryValueKey: 'revenuePercent',
                  summaryPctLabel: 'de ventas',
                  subtitle: 'Clasificación según ventas brutas',
                  pdfTitle: 'Análisis Pareto de ventas brutas',
              }
            : {}),
        inventoryValueKey,
    };
    const paretoDefaultSortId = paretoMetric;
    const paretoSortBy =
        paretoSort &&
        (!['rawProfit', 'netProfit', 'totalPurchased'].includes(paretoSort.id) || paretoSort.id === paretoMetric)
            ? paretoSort
            : { id: paretoDefaultSortId, desc: true };
    const {
        data: paretoData,
        error: paretoError,
        isLoading: paretoLoading,
        mutate: refreshPareto,
    } = useDashboardParetoRaw(
        dateRange,
        showNoe,
        paretoMode,
        paretoSortBy.id,
        paretoSortBy.desc ? 'desc' : 'asc',
        {
            metric: paretoMetric,
            search: newSearch,
            page: newPage,
            limit: NEW_PAGE_SIZE,
            sortBy: newSort.id,
            sortDir: newSort.desc ? 'desc' : 'asc',
        },
        allowPareto,
        ruta,
    );

    const handleNewSearch = useCallback((term) => {
        setNewSearch(term);
        setNewPage(1);
    }, []);
    const handleNewSort = useCallback((sortByList) => {
        const sort = sortByList?.[0];
        if (sort) {
            setNewSort(sort);
            setNewPage(1);
        }
    }, []);
    useEffect(() => setNewPage(1), [dateRange?.from, dateRange?.to, showNoe]);
    useEffect(() => {
        if (ruta) setParetoMode('ventas');
    }, [ruta]);

    const exportPareto = useCallback(
        async () =>
            (
                await fetchSalesExport({
                    ...dateRange,
                    showNoe,
                    ruta,
                    modo: paretoMode,
                    metric: paretoMetric,
                    kind: 'pareto',
                })
            ).data,
        [dateRange.from, dateRange.to, showNoe, paretoMode, paretoMetric, ruta],
    );
    const fetchAllNewProducts = useCallback(
        async (search = newSearch) =>
            (
                await fetchSalesExport({
                    ...dateRange,
                    showNoe,
                    ruta,
                    modo: paretoMode,
                    metric: paretoMetric,
                    kind: 'pareto',
                    newSearch: search,
                })
            ).data.filter((row) => row.isNew),
        [dateRange.from, dateRange.to, showNoe, paretoMode, paretoMetric, newSearch, ruta],
    );

    const handleParetoModeChange = (key) => {
        setParetoMode(key);
        setParetoSort(null); // volver al orden canónico del modo
        setNewSearch('');
        setNewPage(1);
        setNewSort({ id: 'firstPurchaseDate', desc: true });
    };

    const toggleCompare = useCallback((dimension, entity) => {
        const id = entityId(entity.id);
        setComparison((current) => {
            if (!current || current.dimension !== dimension) return { dimension, items: [{ id, name: entity.name }] };
            if (current.items.some((item) => item.id === id)) {
                const items = current.items.filter((item) => item.id !== id);
                return items.length ? { dimension, items } : null;
            }
            if (current.items.length >= MAX_COMPARE_ENTITIES) return current;
            return { dimension, items: [...current.items, { id, name: entity.name }] };
        });
    }, []);
    const addCompare = useCallback((entity) => {
        const id = entityId(entity.id);
        setComparison((current) => {
            if (
                !current ||
                current.items.length >= MAX_COMPARE_ENTITIES ||
                current.items.some((item) => item.id === id)
            )
                return current;
            return { ...current, items: [...current.items, { id, name: entity.name }] };
        });
    }, []);
    const removeCompare = useCallback((id) => {
        setComparison((current) => {
            if (!current) return null;
            const items = current.items.filter((item) => item.id !== id);
            return items.length ? { ...current, items } : null;
        });
    }, []);
    const clearCompare = useCallback(() => setComparison(null), []);
    const openCompare = useCallback(() => setCompareOpen(true), []);
    const closeCompare = useCallback(() => setCompareOpen(false), []);
    const toggleRouteCompare = useCallback((entity) => toggleCompare('ruta', entity), [toggleCompare]);
    const toggleProductCompare = useCallback(
        (item) => toggleCompare('producto', { id: item.productId, name: item.product }),
        [toggleCompare],
    );
    const toggleClientCompare = useCallback(
        (item) => toggleCompare('cliente', { id: item.clientId, name: item.client }),
        [toggleCompare],
    );
    const toggleCategoryCompare = useCallback(
        (item) => toggleCompare('categoria', { id: item.groupId, name: item.label }),
        [toggleCompare],
    );

    const chartData = useMemo(
        () =>
            (data?.groupSalesChart || []).some((row) => row.rawProfit == null || Number(row.rawProfit) < 0) ||
            !(data?.groupSalesChart || []).some((row) => Number(row.rawProfit) > 0)
                ? []
                : (data?.groupSalesChart || []).map((item) => ({
                      id: item.categoria,
                      label: item.categoria,
                      value: item.rawProfit,
                      groupId: item.groupId,
                      ...(Object.hasOwn(item, 'netProfit') ? { netProfit: item.netProfit } : {}),
                  })),
        [data?.groupSalesChart],
    );

    const kpis = data?.kpis;
    const bestEmployee = data?.bestEmployee;

    if (error) {
        return <div className="alert alert-danger">Error al cargar el dashboard: {error.message}</div>;
    }

    const paretoPanel = (
        <>
            {' '}
            {allowPareto && (
                <div className="row g-3 mb-4">
                    <div className="col-12">
                        <div
                            style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                gap: 8,
                                justifyContent: 'space-between',
                                marginBottom: 12,
                            }}
                        >
                            <PanelHelpTitle
                                title="Modos del Pareto"
                                help={{
                                    que: 'Ambos modos parten de productos comprados en el período. Ganancia (Ventas) incluye los que también se vendieron; Compras sin vender incluye los que no tuvieron ventas en ese período.',
                                    leer: 'Son grupos distintos: un producto no puede aparecer en ambos modos para el mismo rango. «Sin vender» no significa que nunca se haya vendido; pudo tener ventas antes del período.',
                                    servir: 'Separar la ganancia de los productos vendidos de la inversión en los que aún no se vendieron.',
                                }}
                            />
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                {PARETO_MODES.filter(
                                    (mode) =>
                                        (mode.key === 'ventas' || !ruta) &&
                                        has(mode.key === 'ventas' ? 'sales.pareto.amounts' : 'sales.unsold.amounts'),
                                ).map(({ key, label }) => (
                                    <button
                                        type="button"
                                        key={key}
                                        onClick={() => handleParetoModeChange(key)}
                                        style={{
                                            padding: '6px 16px',
                                            borderRadius: 6,
                                            border:
                                                paretoMode === key
                                                    ? '1.5px solid var(--brand-accent)'
                                                    : '1px solid rgba(255,255,255,0.1)',
                                            background:
                                                paretoMode === key
                                                    ? 'rgba(var(--brand-accent-rgb), 0.1)'
                                                    : 'transparent',
                                            color: paretoMode === key ? 'var(--brand-accent)' : '#9ca3af',
                                            fontSize: 12,
                                            fontWeight: paretoMode === key ? 600 : 400,
                                            cursor: 'pointer',
                                            transition: 'all 0.15s',
                                        }}
                                    >
                                        {key === 'ventas' && paretoMetric === 'rawProfit' ? 'Ventas' : label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        {paretoError ? (
                            <div className="alert alert-danger" role="alert">
                                No se pudo cargar el análisis Pareto.
                                <button type="button" className="btn btn-link" onClick={() => refreshPareto()}>
                                    Reintentar análisis
                                </button>
                            </div>
                        ) : (
                            <ParetoChart
                                compact
                                products={paretoData?.products || []}
                                newProducts={paretoData?.newProducts || []}
                                newProductsTable={{
                                    count: paretoData?.newProductsCount || 0,
                                    total: paretoData?.newProductsTotal || 0,
                                    inventoryTotal: paretoData ? paretoData.newProductsInventoryTotal : 0,
                                    page: newPage,
                                    pageSize: NEW_PAGE_SIZE,
                                    sort: newSort,
                                    onSearch: handleNewSearch,
                                    onSort: handleNewSort,
                                    onPageChange: setNewPage,
                                    fetchAll: fetchAllNewProducts,
                                    exportAllowed: paretoData?.exportAllowed === true,
                                    rangeLabel: `${dateRange?.from} — ${dateRange?.to}`,
                                }}
                                summary={paretoData?.summary || null}
                                loading={paretoLoading}
                                config={paretoConfig}
                                exportData={
                                    paretoData?.exportAllowed
                                        ? async () => (await exportPareto()).filter((row) => !row.isNew)
                                        : null
                                }
                                sorting={{
                                    enabled: true,
                                    sortBy: [paretoSortBy],
                                    onSort: (sortByList) => {
                                        const s = sortByList?.[0];
                                        if (s) setParetoSort({ id: s.id, desc: s.desc });
                                    },
                                }}
                            />
                        )}
                    </div>
                </div>
            )}{' '}
        </>
    );
    return (
        <div style={{ position: 'relative' }}>
            {isLoading && (
                <div
                    style={{
                        position: 'absolute',
                        inset: 0,
                        zIndex: 10,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backdropFilter: 'blur(4px)',
                        WebkitBackdropFilter: 'blur(4px)',
                        background: 'rgba(33,37,41,0.4)',
                        borderRadius: 8,
                    }}
                >
                    <span
                        className="spinner-border"
                        role="status"
                        style={{
                            width: '3rem',
                            height: '3rem',
                            color: '#e4e6ea',
                        }}
                    />
                </div>
            )}
            <div className="sales-dashboard-overview mb-4">
                <div className="sales-dashboard-summary">
                    <div className="dashboard-kpi-grid dashboard-kpi-grid-compact sales-dashboard-kpi-grid">
                        <div>
                            <KpiCard
                                label="Venta Bruta"
                                value={formatCurrency(kpis?.totalRawProfit)}
                                comparison={computeComparison(kpis?.totalRawProfit, kpis?.compareRawProfit)}
                                icon="money"
                                accent="blue"
                                help={{
                                    que: 'El total facturado en el periodo, sin descontar el costo de la mercancía.',
                                    leer: 'Es el tamaño bruto del negocio: lo que el cliente pagó. No es ganancia.',
                                    servir: 'Ver cuánto vende la empresa en el periodo.',
                                    accion: 'Compárala con Ganancia Neta: si la bruta crece pero la neta no, la rentabilidad se está perdiendo.',
                                }}
                            />
                        </div>
                        {financial && (
                            <div>
                                <KpiCard
                                    label="Ganancia Neta"
                                    value={formatCurrency(kpis?.totalNetProfit)}
                                    comparison={computeComparison(kpis?.totalNetProfit, kpis?.compareNetProfit)}
                                    icon="chart"
                                    accent="green"
                                    help={{
                                        que: 'Lo que queda de la venta después de restar el costo de la mercancía vendida.',
                                        leer: 'Es la ganancia real del periodo: la Venta Bruta menos el costo.',
                                        servir: 'Medir la rentabilidad de verdad, no solo la facturación.',
                                        accion: 'Si el margen baja, revisa los costos de compra y los precios de venta.',
                                    }}
                                />
                            </div>
                        )}
                        <div>
                            <KpiCard
                                label="Ticket Prom."
                                value={formatCurrency(kpis?.avgTicket)}
                                icon="ticket"
                                accent="purple"
                                help={{
                                    que: 'Cuánto vende en promedio cada factura (Venta Bruta ÷ número de facturas).',
                                    leer: 'Ticket alto = clientes que compran más por visita; ticket bajo = ventas pequeñas y frecuentes.',
                                    servir: 'Detectar si la venta se sostiene por volumen o por ticket.',
                                }}
                            />
                        </div>
                        {financial && (
                            <div>
                                <KpiCard
                                    label="Margen Prom."
                                    value={formatPercent(kpis?.avgMarginPercent)}
                                    icon="percent"
                                    accent="amber"
                                    help={{
                                        que: 'Porcentaje de la venta que queda como ganancia neta (Ganancia Neta ÷ Venta Bruta).',
                                        leer: '25% = por cada 100 unidades monetarias vendidas, 25 quedan como ganancia.',
                                        servir: 'Es la salud del negocio: margen bajo con venta alta = mucho movimiento, poca ganancia.',
                                    }}
                                />
                            </div>
                        )}
                        <div>
                            <KpiCard
                                label="Unidades"
                                value={formatNumber(kpis?.totalQuantity)}
                                comparison={computeComparison(kpis?.totalQuantity, kpis?.compareQuantity)}
                                icon="package"
                                accent="cyan"
                                help={{
                                    que: 'Total de unidades vendidas en el periodo.',
                                    leer: 'Complementa al dinero: muchas unidades con poco monto = productos baratos.',
                                    servir: 'Ver el volumen físico de la operación.',
                                }}
                            />
                        </div>
                        <div>
                            <KpiCard
                                label="Transacciones"
                                value={formatNumber(kpis?.totalInvoices)}
                                comparison={computeComparison(kpis?.totalInvoices, kpis?.compareInvoices)}
                                icon="receipt"
                                accent="pink"
                                help={{
                                    que: 'Número de facturas emitidas en el periodo.',
                                    leer: 'Cada factura es una venta cerrada; no cuenta unidades, cuenta operaciones.',
                                    servir: 'Medir cuántas ventas se concretan, independiente de su tamaño.',
                                }}
                            />
                        </div>
                    </div>
                    <div className="sales-dashboard-insights">
                        <div className="sales-dashboard-categories">
                            <GroupSales
                                chartData={chartData}
                                compact
                                onCompare={toggleCategoryCompare}
                                title="Categorías"
                                help={{
                                    que: 'Reparte la venta bruta del periodo según la categoría de producto.',
                                    leer: 'Cada porción es una categoría; mientras más grande, más aporta a las ventas.',
                                    servir: 'Ver qué categorías concentran las ventas del periodo.',
                                    accion: 'Profundiza en el Pareto para ver los productos exactos de cada categoría.',
                                }}
                            />
                        </div>
                        <div className="sales-dashboard-best-employee">
                            <div className="sales-dashboard-seller-label">
                                <svg
                                    width="14"
                                    height="14"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    aria-hidden="true"
                                >
                                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                                    <circle cx="12" cy="7" r="4" />
                                </svg>
                                Mejor Vendedor
                            </div>
                            <div className="dashboard-best-employee-body">
                                <div className="dashboard-best-employee-name">{bestEmployee?.name || '\u2014'}</div>
                                <div className="dashboard-best-employee-sales">
                                    {bestEmployee ? formatCurrency(bestEmployee.totalSales) : ''}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {paretoPanel}

            {financial && !ruta && (
                <RouteSalesChart
                    routes={data?.routeSalesChart}
                    compareIds={comparison?.dimension === 'ruta' ? comparison.items.map((item) => item.id) : []}
                    onToggleCompare={toggleRouteCompare}
                />
            )}

            {financial && (
                <div className="row g-3 mb-4">
                    <div className="col-12 col-lg-6">
                        <div className="dashboard-panel" style={{ padding: '16px 20px' }}>
                            <PanelHelpTitle
                                title="Top Productos"
                                help={{
                                    que: 'Los productos que más ganancia neta generan en el periodo, ordenados de mayor a menor.',
                                    leer: 'Incluye unidades vendidas y el margen promedio de cada producto.',
                                    servir: 'Identificar los productos que sostienen la rentabilidad.',
                                    accion: 'Revisa el Pareto para clasificarlos A/B/C y decidir el inventario.',
                                }}
                            />
                            <div style={{ height: 340, overflowY: 'auto' }}>
                                <RankedList
                                    data={data?.topProducts || []}
                                    nameKey="product"
                                    idKey="productId"
                                    valueKey="netProfit"
                                    valueFormat={formatCurrency}
                                    secondary={{
                                        render: (item) =>
                                            `${formatNumber(item.quantity)} un \u00B7 ${formatPercent(item.averageProfitPercent)}`,
                                    }}
                                    onCompare={toggleProductCompare}
                                    selectedIds={
                                        comparison?.dimension === 'producto'
                                            ? comparison.items.map((item) => item.id)
                                            : []
                                    }
                                    compareDisabled={
                                        comparison?.dimension === 'producto' &&
                                        comparison.items.length >= MAX_COMPARE_ENTITIES
                                    }
                                />
                            </div>
                        </div>
                    </div>
                    <div className="col-12 col-lg-6">
                        <div className="dashboard-panel" style={{ padding: '16px 20px' }}>
                            <PanelHelpTitle
                                title="Top Clientes"
                                help={{
                                    que: 'Los clientes que más ganancia neta generan en el periodo, ordenados de mayor a menor.',
                                    leer: 'Se ordena por ganancia, no por facturación: un cliente que compra mucho con margen bajo puede no aparecer aquí.',
                                    servir: 'Ver quiénes aportan la ganancia real de la empresa.',
                                    accion: 'Cruza con el dashboard de clientes para cuidar a los que más rentan.',
                                }}
                            />
                            <div style={{ height: 340, overflowY: 'auto' }}>
                                <RankedList
                                    data={data?.topClients || []}
                                    nameKey="client"
                                    idKey="clientId"
                                    valueKey="netProfit"
                                    valueFormat={formatCurrency}
                                    onCompare={toggleClientCompare}
                                    selectedIds={
                                        comparison?.dimension === 'cliente'
                                            ? comparison.items.map((item) => item.id)
                                            : []
                                    }
                                    compareDisabled={
                                        comparison?.dimension === 'cliente' &&
                                        comparison.items.length >= MAX_COMPARE_ENTITIES
                                    }
                                />
                            </div>
                        </div>
                    </div>
                </div>
            )}
            {comparison && <div className="compare-tray-spacer" aria-hidden="true" />}
            <CompareTray
                comparison={comparison}
                onAdd={addCompare}
                onRemove={removeCompare}
                onClear={clearCompare}
                onOpen={openCompare}
                dateRange={dateRange}
                showNoe={showNoe}
            />
            {comparison && comparison.items.length >= 2 && (
                <CompareModal
                    show={compareOpen}
                    onClose={closeCompare}
                    comparison={comparison}
                    dateRange={dateRange}
                    showNoe={showNoe}
                />
            )}
        </div>
    );
};

export default SalesDashboard;
