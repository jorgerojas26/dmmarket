import DateRangePicker from 'components/DateRangePicker';
import { useExpensesAccess } from 'components/Expenses/access';
import ExpenseDrawer from 'components/Expenses/ExpenseDrawer';
import { amountLabel, dateLabel, groupNames } from 'components/Expenses/format';
import RecurrenceDrawer from 'components/Expenses/RecurrenceDrawer';
import RecurringManagerModal from 'components/Expenses/RecurringManagerModal';
import { darkSelectStyles } from 'components/selectStyles';
import Table from 'components/Table';
import {
    useExpenseCategories,
    useExpenseRecurrences,
    useExpenses,
    useExpenseVendors,
    useRefreshExpenses,
} from 'hooks/useExpenses';
import { useMemo, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Select from 'react-select';
import { formatCurrency } from 'utils/format';

const PAGE_SIZE = 20;

const stateOptions = [
    { value: 'vigente', label: 'Vigentes' },
    { value: 'anulado', label: 'Anulados' },
    { value: 'all', label: 'Todos' },
];

const baseAmount = (lineas = []) => lineas.reduce((sum, line) => sum + Number(line.montoBase), 0);

export default function ExpensesView({ range, onRangeChange }) {
    const { canManageExpenses, canManageRecurring, canReadRecurring } = useExpensesAccess();
    const [categoryId, setCategoryId] = useState('');
    const [vendorId, setVendorId] = useState('');
    const [estado, setEstado] = useState('vigente');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [sort, setSort] = useState({ sortBy: 'fecha', sortDir: 'desc' });
    const [drawer, setDrawer] = useState(null);
    const [managerOpen, setManagerOpen] = useState(false);
    const [openError, setOpenError] = useState('');
    const refresh = useRefreshExpenses();
    const { data: categoryCatalog } = useExpenseCategories();
    const { data: vendors } = useExpenseVendors();
    const { data: recurrences } = useExpenseRecurrences(canReadRecurring);
    const filters = {
        from: range.from,
        to: range.to,
        categoryId,
        vendorId,
        estado,
        search,
        page,
        sortBy: sort.sortBy === 'montoUsd' ? 'monto' : 'fecha',
        sortDir: sort.sortDir,
    };
    const { data, error, isValidating, mutate } = useExpenses(filters);

    const groupLabels = useMemo(() => groupNames(categoryCatalog?.grupos || []), [categoryCatalog]);
    const categoryOptions = useMemo(
        () => [
            { value: '', label: 'Todas las categorías' },
            ...(categoryCatalog?.data || []).map((category) => ({
                value: String(category.id),
                label: `${groupLabels[category.grupo] || category.grupo} · ${category.nombre}${
                    category.activa ? '' : ' (inactiva)'
                }`,
            })),
        ],
        [categoryCatalog, groupLabels],
    );
    const vendorOptions = useMemo(
        () => [
            { value: '', label: 'Todos los proveedores' },
            ...(vendors?.data || []).map((vendor) => ({ value: String(vendor.id), label: vendor.nombre })),
        ],
        [vendors],
    );

    const hasFilters = Boolean(categoryId || vendorId || estado !== 'vigente' || search);

    const openCreate = () => setDrawer({ kind: 'expense', key: `new-${Date.now()}`, expense: null });
    const openEdit = (expense) => setDrawer({ kind: 'expense', key: `edit-${expense.id}-${Date.now()}`, expense });
    const openDuplicate = (expense) =>
        setDrawer({
            kind: 'expense',
            key: `dup-${expense.id}-${Date.now()}`,
            expense: { ...expense, id: null, recurrencia: null, estado: 'vigente', motivoAnulacion: null },
        });
    const openRegister = (template) =>
        setDrawer({
            kind: 'expense',
            key: `register-${template.id}-${template.fecha}`,
            expense: null,
            recurrence: template,
            recurrenceDate: template.fecha,
        });
    const openRecurrenceEditor = (recurrenceId) => {
        const template = (recurrences?.data || []).find((row) => row.id === recurrenceId);
        if (!template) {
            setOpenError('No se encontró la recurrente. Vuelve a abrir el gasto.');
            return;
        }
        setOpenError('');
        setDrawer({ kind: 'recurrence', key: `recurrence-${template.id}-${Date.now()}`, template });
    };

    const columns = [
        {
            Header: 'Fecha',
            accessor: 'fecha',
            Cell: ({ value }) => dateLabel(value),
        },
        {
            Header: 'Categorías',
            id: 'categorias',
            disableSortBy: true,
            Cell: ({ row }) => {
                const lines = row.original.lineas || [];
                if (!lines.length) return <span className="exp-muted">—</span>;
                const names = lines.map((line) => line.categoria);
                return (
                    <span title={names.join(', ')}>
                        {names[0]}
                        {lines.length > 1 && <span className="exp-muted"> +{lines.length - 1}</span>}
                    </span>
                );
            },
        },
        {
            Header: 'Descripción',
            accessor: 'descripcion',
            disableSortBy: true,
            Cell: ({ row }) => {
                const { descripcion, proveedor, pendiente, nombre } = row.original;
                if (pendiente) {
                    const secondary = proveedor?.nombre || descripcion;
                    return (
                        <span className="exp-description-cell">
                            <span className="exp-clip" title={nombre}>
                                {nombre}
                            </span>
                            {secondary && <small>{secondary}</small>}
                        </span>
                    );
                }
                if (!descripcion && !proveedor) return <span className="exp-muted">—</span>;
                return (
                    <span className="exp-description-cell">
                        <span className="exp-clip" title={descripcion || proveedor.nombre}>
                            {descripcion || proveedor.nombre}
                        </span>
                        {descripcion && proveedor && <small>{proveedor.nombre}</small>}
                    </span>
                );
            },
        },
        {
            Header: 'Monto',
            accessor: 'montoUsd',
            Cell: ({ row }) => {
                if (row.original.pendiente) {
                    return (
                        <span className="exp-numeric exp-amount-cell">
                            <span className="exp-muted">
                                {amountLabel(baseAmount(row.original.lineas), row.original.moneda)}
                            </span>
                        </span>
                    );
                }
                return (
                    <span className="exp-numeric exp-amount-cell">
                        <strong>{formatCurrency(row.original.montoUsd)}</strong>
                        {row.original.moneda !== 'USD' && (
                            <small>{amountLabel(row.original.monto, row.original.moneda)}</small>
                        )}
                    </span>
                );
            },
        },
        {
            Header: 'Estado',
            id: 'estado',
            disableSortBy: true,
            Cell: ({ row }) => {
                const { recurrencia, estado, motivoAnulacion, pendiente } = row.original;
                if (pendiente) {
                    return (
                        <span className="exp-badges">
                            <span className="exp-badge exp-badge-recurring">
                                <span aria-hidden="true">↻</span> Recurrente
                            </span>
                            <span className="exp-badge exp-badge-pending">Pendiente</span>
                            {canManageRecurring && canManageExpenses && (
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="primary"
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        openRegister(row.original);
                                    }}
                                >
                                    Registrar
                                </Button>
                            )}
                        </span>
                    );
                }
                return (
                    <span className="exp-badges">
                        {recurrencia && (
                            <span
                                className="exp-badge exp-badge-recurring"
                                title={`Generado desde la recurrente «${recurrencia.nombre}»`}
                            >
                                <span aria-hidden="true">↻</span> Recurrente
                            </span>
                        )}
                        {estado === 'anulado' && (
                            <span className="exp-badge exp-badge-void" title={motivoAnulacion || undefined}>
                                Anulado
                            </span>
                        )}
                        {!recurrencia && estado !== 'anulado' && <span className="exp-muted">—</span>}
                    </span>
                );
            },
        },
    ];

    const pendingRows = page === 1 ? data?.pendientes || [] : [];
    const rows = error ? [] : [...pendingRows, ...(data?.data || [])];

    return (
        <section className="d-flex flex-column gap-3 exp-view">
            <header className="clients-content-wrapper report-page-header">
                <h4 className="m-0 text-light">Gastos</h4>
                <div className="report-page-filters">
                    <DateRangePicker
                        initialFrom={range.from}
                        initialTo={range.to}
                        onChange={(next) => {
                            setPage(1);
                            onRangeChange(next);
                        }}
                    />
                    {canManageExpenses && <Button onClick={openCreate}>Registrar gasto</Button>}
                </div>
            </header>
            <div className="exp-filters clients-content-wrapper">
                <div className="exp-filter">
                    <Select
                        inputId="exp-filter-category"
                        aria-label="Categoría"
                        options={categoryOptions}
                        value={categoryOptions.find((option) => option.value === categoryId) || categoryOptions[0]}
                        onChange={(option) => {
                            setCategoryId(option?.value ?? '');
                            setPage(1);
                        }}
                        styles={darkSelectStyles}
                        classNamePrefix="search-select"
                        menuPortalTarget={document.body}
                        menuPlacement="auto"
                    />
                </div>
                <div className="exp-filter">
                    <Select
                        inputId="exp-filter-vendor"
                        aria-label="Proveedor"
                        options={vendorOptions}
                        value={vendorOptions.find((option) => option.value === vendorId) || vendorOptions[0]}
                        onChange={(option) => {
                            setVendorId(option?.value ?? '');
                            setPage(1);
                        }}
                        styles={darkSelectStyles}
                        classNamePrefix="search-select"
                        menuPortalTarget={document.body}
                        menuPlacement="auto"
                    />
                </div>
                <div className="exp-filter exp-filter-state">
                    <Select
                        inputId="exp-filter-state"
                        aria-label="Estado del gasto"
                        options={stateOptions}
                        value={stateOptions.find((option) => option.value === estado) || stateOptions[0]}
                        onChange={(option) => {
                            setEstado(option?.value ?? 'vigente');
                            setPage(1);
                        }}
                        isSearchable={false}
                        styles={darkSelectStyles}
                        classNamePrefix="search-select"
                        menuPortalTarget={document.body}
                        menuPlacement="auto"
                    />
                </div>
                {canReadRecurring && (
                    <Button variant="link" size="sm" className="exp-manage-link" onClick={() => setManagerOpen(true)}>
                        Administrar recurrentes
                    </Button>
                )}
            </div>
            {openError && (
                <Alert variant="danger" role="alert">
                    {openError}
                </Alert>
            )}
            {error && (
                <Alert variant="danger" role="alert">
                    {error.message}
                    <Button variant="link" onClick={() => mutate()}>
                        Reintentar
                    </Button>
                </Alert>
            )}
            <div className="report-tab-content exp-table-panel clients-content-wrapper">
                <Table
                    data={rows}
                    columns={columns}
                    loading={!error && (!data || isValidating)}
                    onRowClick={(row) => (row.pendiente ? openRegister(row) : openEdit(row))}
                    maxHeight={520}
                    search={{
                        enabled: true,
                        placeholder: 'Buscar por descripción o proveedor…',
                        ariaLabel: 'Buscar gastos',
                        initialValue: search,
                        onSearch: (term) => {
                            setSearch(term);
                            setPage(1);
                        },
                    }}
                    emptyMessage={
                        error
                            ? 'No se pudo consultar los gastos'
                            : hasFilters
                              ? 'No hay gastos para estos filtros'
                              : 'Todavía no hay gastos en este período'
                    }
                    emptySubtitle={
                        error
                            ? 'Reintenta la consulta para ver los gastos.'
                            : hasFilters
                              ? 'Prueba con otro rango de fechas o quita filtros.'
                              : 'Registra el primero con el botón «Registrar gasto».'
                    }
                    sorting={{
                        enabled: true,
                        sortBy: [{ id: sort.sortBy, desc: sort.sortDir === 'desc' }],
                        resetOnDataChange: false,
                        onSort: (value) => {
                            if (value[0]) {
                                setSort({ sortBy: value[0].id, sortDir: value[0].desc ? 'desc' : 'asc' });
                                setPage(1);
                            }
                        },
                    }}
                    showFooter
                    summaries={{
                        montoUsd:
                            estado !== 'anulado' && data && data.total > 0 ? formatCurrency(data.totalUsd) : undefined,
                    }}
                    pagination={{
                        enabled: true,
                        page,
                        totalPages: Math.ceil((data?.total || 0) / PAGE_SIZE),
                        totalRows: data?.total || 0,
                        pageSize: PAGE_SIZE,
                        onPageChange: setPage,
                    }}
                />
            </div>
            {drawer?.kind === 'expense' && (
                <ExpenseDrawer
                    key={drawer.key}
                    expense={drawer.expense}
                    recurrence={drawer.recurrence}
                    recurrenceDate={drawer.recurrenceDate}
                    onClose={() => setDrawer(null)}
                    onDuplicate={openDuplicate}
                    onEditRecurrence={canManageRecurring && canReadRecurring ? openRecurrenceEditor : null}
                    onSaved={(saved, { keepOpen }) => {
                        mutate();
                        refresh();
                        if (!keepOpen) setDrawer(null);
                        else setDrawer((current) => (current ? { ...current, expense: saved } : current));
                    }}
                />
            )}
            {drawer?.kind === 'recurrence' && (
                <RecurrenceDrawer
                    key={drawer.key}
                    recurrence={drawer.template}
                    onClose={() => setDrawer(null)}
                    onSaved={() => {
                        refresh();
                        setDrawer(null);
                    }}
                />
            )}
            {managerOpen && (
                <RecurringManagerModal
                    canManage={canManageRecurring}
                    onClose={() => setManagerOpen(false)}
                    onEdit={(template) => {
                        setManagerOpen(false);
                        setDrawer({ kind: 'recurrence', key: `recurrence-${template.id}-${Date.now()}`, template });
                    }}
                />
            )}
        </section>
    );
}
