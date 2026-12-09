import { fetchReceivableExport } from 'api/receivables';
import { useAuth } from 'auth/context';
import { reportHeader, reportPdf } from 'branding/report';
import DateRangePicker from 'components/DateRangePicker';
import RouteFilter from 'components/RouteFilter';
import { darkSelectStyles } from 'components/selectStyles';
import Table from 'components/Table';
import { CurrencyRateContext } from 'context/currency_rate';
import { useConciliation, usePaymentSubmissions, useReceivables } from 'hooks/useReceivables';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Select from 'react-select';
import { useSWRConfig } from 'swr';
import { formatUsdMoney as formatMoney } from 'utils/format';
import { sortRows } from 'utils/sortRows';
import { useReceivablesAccess } from './access';
import ClientModal from './ClientModal';
import Conciliation from './Conciliation';
import { dateLabel, money, today } from './format';
import PaymentAvailability from './PaymentAvailability';
import PaymentDrawer from './PaymentDrawer';
import PaymentReview from './PaymentReview';
import Summary from './Summary';
import './styles.css';

const dueOptions = [
    { value: 'all', label: 'Todos los vencimientos' },
    { value: 'overdue', label: 'Con deuda vencida' },
    { value: 'upcoming', label: 'Sin deuda vencida' },
];

const stateOptions = [
    { value: 'all', label: 'Todos los estados' },
    { value: 'debt', label: 'Con deuda' },
    { value: 'settled', label: 'Sin deuda pendiente' },
];

const accountState = (client) => (Number(client.balance) > 0 ? 'Con deuda' : 'Sin deuda pendiente');

const reviewStates = [
    { value: 'pending', label: 'Pendientes' },
    { value: 'approved', label: 'Aprobados' },
    { value: 'rejected', label: 'Rechazados' },
    { value: 'all', label: 'Todos' },
];

const views = [
    ['debt', 'Con deuda actual', 'cxc-portfolio-panel'],
    ['history', 'Historial de clientes', 'cxc-portfolio-panel'],
    ['payments', 'Abonos', 'cxc-payments-panel'],
    ['conciliation', 'Conciliación', 'cxc-conciliation-panel'],
];

export default function Receivables() {
    const { can } = useAuth();
    const { canOperate, canExport } = useReceivablesAccess();
    const [view, setView] = useState('debt');
    const [state, setState] = useState('all');
    const [search, setSearch] = useState('');
    const [payment, setPayment] = useState(null);
    const [ruta, setRuta] = useState('');
    const [due, setDue] = useState('all');
    const [page, setPage] = useState(1);
    const [sort, setSort] = useState({ sortBy: can('amounts') ? 'overdue' : 'name', sortDir: 'desc' });
    const [reviewState, setReviewState] = useState('pending');
    const [conciliationFilter, setConciliationFilter] = useState('decision');
    const [conciliationPage, setConciliationPage] = useState(1);
    const [reviewRange, setReviewRange] = useState({ from: '', to: '' });
    const [rangeKey, setRangeKey] = useState(0);
    const [selected, setSelected] = useState(null);
    const [lastSummary, setLastSummary] = useState(null);
    const pageElement = useRef(null);
    const paymentTrigger = useRef(null);
    const paymentOrigin = useRef(null);
    const currencyRate = useContext(CurrencyRateContext)?.currencyRate;
    const isHistory = view === 'history';
    const isReview = view === 'payments';
    const isConciliation = view === 'conciliation';
    const conciliation = useConciliation(
        { result: conciliationFilter, page: conciliationPage, limit: 30 },
        isConciliation,
    );
    const conciliationSummary = conciliation.data?.summary;
    const conciliationDecision = conciliationSummary
        ? conciliationSummary.verified + conciliationSummary.unconfirmed + conciliationSummary.unverified
        : 0;
    const conciliationOptions = [
        { value: 'decision', label: `Requieren decisión (${conciliationDecision})` },
        { value: 'verified', label: `Listos para aprobar (${conciliationSummary?.verified ?? 0})` },
        { value: 'unconfirmed', label: `Solo coincide el importe (${conciliationSummary?.unconfirmed ?? 0})` },
        { value: 'unverified', label: `Sin respaldo (${conciliationSummary?.unverified ?? 0})` },
        { value: 'uncovered', label: `Sin extracto (${conciliationSummary?.uncovered ?? 0})` },
        { value: 'unsupported', label: `Aprobados sin respaldo (${conciliationSummary?.unsupported ?? 0})` },
        { value: 'all', label: 'Todos los abonos' },
    ];
    const activeState = isHistory ? state : 'debt';
    const activeDue = isHistory ? 'all' : due;
    const { data, error, isValidating, mutate } = useReceivables({
        search,
        ruta,
        state: activeState,
        due: activeDue,
        page,
        ...sort,
    });
    const todayDate = today();
    const pending = usePaymentSubmissions({ state: 'pending', limit: 1 });
    const pendingCount = pending.data?.summary?.pending || 0;
    const { mutate: globalMutate } = useSWRConfig();
    const refreshReview = useCallback(
        () =>
            Promise.all([
                pending.mutate(),
                globalMutate((key) => Array.isArray(key) && key[0] === 'payment-submissions'),
            ]),
        [pending, globalMutate],
    );
    useEffect(() => {
        if (data?.summary && !error) setLastSummary(data.summary);
    }, [data?.summary, error]);
    const summary = error ? null : data?.summary || lastSummary;
    const summaryLoading = !error && (!data || isValidating);
    const handleSearch = useCallback((term) => {
        setSearch(term);
        setPage(1);
    }, []);
    const openAccount = useCallback((client) => {
        setSelected(client);
    }, []);
    const openPayment = useCallback((client, trigger) => {
        paymentOrigin.current = trigger;
        setPayment({ client });
    }, []);
    const openCorrection = useCallback((submission) => {
        paymentOrigin.current = null;
        setPayment({ client: { id: submission.client.id, name: submission.client.name }, correction: submission });
    }, []);
    const columns = useMemo(
        () =>
            [
                {
                    Header: 'Cliente',
                    accessor: 'name',
                    Cell: ({ row }) => (
                        <Button
                            variant="link"
                            className="cxc-client-link"
                            id={`cxc-client-${encodeURIComponent(row.original.id)}`}
                            title={row.original.name || row.original.id}
                            onClick={(event) => {
                                event.stopPropagation();
                                openAccount(row.original);
                            }}
                        >
                            {row.original.name || row.original.id}
                        </Button>
                    ),
                },
                ...(isHistory
                    ? [
                          {
                              Header: 'Estado',
                              accessor: 'accountState',
                              disableSortBy: true,
                              Cell: ({ row }) => (
                                  <span
                                      className={`cxc-badge${Number(row.original.balance) > 0 ? ' cxc-badge-pending' : ''}`}
                                  >
                                      {accountState(row.original)}
                                  </span>
                              ),
                          },
                      ]
                    : []),
                {
                    Header: isHistory ? 'Saldo actual' : 'Saldo pendiente',
                    accessor: 'balance',
                    Cell: ({ value }) => money(value),
                },
                ...(!isHistory
                    ? [
                          {
                              Header: 'Vencido',
                              accessor: 'overdue',
                              Cell: ({ value }) => (
                                  <span className={Number(value) > 0 ? 'cxc-overdue' : ''}>{money(value)}</span>
                              ),
                          },
                          { Header: 'Facturas pendientes', accessor: 'pendingCount' },
                      ]
                    : []),
                { Header: 'Último abono', accessor: 'lastPayment', Cell: ({ value }) => dateLabel(value) },
                {
                    Header: 'Acciones',
                    id: 'actions',
                    disableSortBy: true,
                    Cell: ({ row }) =>
                        isHistory ? (
                            <Button
                                size="sm"
                                variant="outline-secondary"
                                aria-label={`Ver historial de ${row.original.name || row.original.id}`}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    openAccount(row.original);
                                }}
                            >
                                Ver historial
                            </Button>
                        ) : (
                            <Button
                                size="sm"
                                variant="outline-primary"
                                id={`cxc-pay-${encodeURIComponent(row.original.id)}`}
                                aria-label={`Abonar a ${row.original.name || row.original.id}`}
                                disabled={
                                    !canOperate('payment') ||
                                    !data ||
                                    !!error ||
                                    isValidating ||
                                    Number(row.original.balance) <= 0
                                }
                                onClick={(event) => {
                                    event.stopPropagation();
                                    openPayment(row.original, event.currentTarget.id);
                                }}
                            >
                                Abonar
                            </Button>
                        ),
                },
            ].filter(({ id }) => id !== 'actions' || isHistory || can('receivables.payment')),
        [isHistory, openAccount, openPayment, data, error, isValidating, canOperate, can],
    );
    const handlePrint = useCallback(
        async (config) => {
            try {
                const filters = {
                    search,
                    ruta,
                    state: activeState,
                    due: activeDue,
                    sortBy: sort.sortBy,
                    sortDir: sort.sortDir,
                    limit: 100,
                };
                delete filters.limit;
                filters.search = config.search ?? search;
                const report = await fetchReceivableExport(filters);
                const rows = report.data;
                const columnsByAccessor = {
                    name: { width: '*', render: (row) => row.name || row.id },
                    accountState: { width: 110, render: accountState },
                    balance: {
                        width: 100,
                        render: (row) => formatMoney(row.balance, config.currency, currencyRate?.Cambio),
                    },
                    overdue: {
                        width: 100,
                        render: (row) => formatMoney(row.overdue, config.currency, currencyRate?.Cambio),
                    },
                    pendingCount: { width: 90, render: (row) => row.pendingCount },
                    lastPayment: { width: 90, render: (row) => dateLabel(row.lastPayment) },
                };
                const selectedColumns = config.columns.map((column) => columnsByAccessor[column.accessor]);
                const orderedRows = sortRows(rows, config.sortBy, { accountState }).map((row) =>
                    selectedColumns.map((column) => column.render(row)),
                );
                const filtersLabel = [
                    search && `Búsqueda: ${search}`,
                    ruta && `Ruta: ${ruta}`,
                    isHistory && `Estado: ${stateOptions.find((option) => option.value === activeState).label}`,
                    activeDue !== 'all' && `Vencimiento: ${activeDue === 'overdue' ? 'Vencido' : 'Por vencer'}`,
                ]
                    .filter(Boolean)
                    .join(' · ');
                const docDef = {
                    content: [
                        ...reportHeader(),
                        {
                            text: isHistory ? 'Historial de clientes · Cuentas por cobrar' : 'Cuentas por cobrar',
                            style: 'title',
                        },
                        ...(filtersLabel ? [{ text: filtersLabel, style: 'subtitle' }] : []),
                        {
                            text: `Resumen de cartera${ruta ? ` · Ruta: ${ruta}` : ''}: Saldo pendiente: ${formatMoney(report.summary.balance, config.currency, currencyRate?.Cambio)}  |  Saldo vencido: ${formatMoney(report.summary.overdue, config.currency, currencyRate?.Cambio)}`,
                            style: 'summary',
                        },
                        { text: `Clientes en la consulta: ${report.total}`, style: 'summary' },
                        {
                            style: 'table',
                            table: {
                                headerRows: 1,
                                widths: selectedColumns.map((column) => column.width),
                                body: [config.columns.map((column) => column.Header), ...orderedRows],
                            },
                            layout: 'lightHorizontalLines',
                        },
                    ],
                    styles: {
                        header: { alignment: 'center', fontSize: 9 },
                        title: { alignment: 'center', fontSize: 14, bold: true, margin: [0, 5, 0, 3] },
                        subtitle: { alignment: 'center', fontSize: 8, margin: [0, 0, 0, 8] },
                        summary: { fontSize: 9, bold: true, margin: [0, 4, 0, 8] },
                        table: { fontSize: 8 },
                    },
                    pageMargins: 30,
                    pageSize: 'LETTER',
                    pageOrientation: config.orientation || 'landscape',
                };
                reportPdf(docDef).open();
            } catch (printError) {
                console.error('No se pudo imprimir la cartera de cuentas por cobrar:', printError);
            }
        },
        [search, ruta, activeState, activeDue, isHistory, sort, currencyRate],
    );
    const changeFilter = (setter, fallback) => (option) => {
        setter(option?.value ?? fallback);
        setPage(1);
    };
    const rangeFiltered = Boolean(reviewRange.from || reviewRange.to);
    const hasFilters = isConciliation
        ? conciliationFilter !== 'decision'
        : isReview
          ? reviewState !== 'pending' || rangeFiltered
          : !!ruta || (isHistory ? state !== 'all' : due !== 'all');
    const changeView = (next) => {
        if (!next || next === view) return;
        setView(next);
        setPage(1);
        setSort(
            next === 'history' || !can('amounts')
                ? { sortBy: 'name', sortDir: 'asc' }
                : { sortBy: 'overdue', sortDir: 'desc' },
        );
    };
    if (error?.code === 'CXC_SCHEMA_UNAVAILABLE') {
        return (
            <section className="cxc-page cxc-page-unavailable" ref={pageElement}>
                <header className="clients-content-wrapper report-page-header">
                    <h4 className="m-0 text-light">Cuentas por cobrar</h4>
                </header>
                <div className="cxc-unavailable" role="status">
                    <div className="cxc-unavailable__icon" aria-hidden="true">
                        <svg
                            aria-hidden="true"
                            width="28"
                            height="28"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <title>Cobranza pendiente de habilitación</title>
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <path d="M14 2v6h6M8 12h8M8 16h4" />
                        </svg>
                    </div>
                    <h2>Cobranza no habilitada</h2>
                    <p>La cartera de este negocio necesita prepararse antes de gestionar deudas y abonos.</p>
                    <span className="cxc-unavailable__note">Puedes seguir usando el resto del sistema.</span>
                </div>
            </section>
        );
    }
    return (
        <section className="cxc-page" ref={pageElement}>
            <header className="clients-content-wrapper report-page-header">
                <div>
                    <h4 className="m-0 text-light">Cuentas por cobrar</h4>
                </div>
                {can('receivables.payment') && (
                    <div className="cxc-payment-actions">
                        <PaymentAvailability />
                        <Button
                            ref={paymentTrigger}
                            disabled={!canOperate('payment') || !data || !!error}
                            onClick={() => openPayment(null, null)}
                        >
                            Registrar abono
                        </Button>
                    </div>
                )}
            </header>
            {error && !isReview && !isConciliation && (
                <Alert variant="danger" role="alert">
                    {error.message}
                    <Button variant="link" onClick={() => mutate()}>
                        Reintentar
                    </Button>
                </Alert>
            )}
            <div>
                <Summary summary={summary} portfolio loading={summaryLoading} />
            </div>
            <div className="cxc-filters clients-content-wrapper">
                {isConciliation ? (
                    <Form.Group className="cxc-filter">
                        <Select
                            inputId="cxc-conciliation-filter"
                            aria-label="Qué abonos mostrar"
                            options={conciliationOptions}
                            value={conciliationOptions.find((option) => option.value === conciliationFilter)}
                            onChange={(option) => {
                                setConciliationFilter(option?.value ?? 'decision');
                                setConciliationPage(1);
                            }}
                            isSearchable={false}
                            styles={darkSelectStyles}
                            classNamePrefix="search-select"
                            menuPortalTarget={document.body}
                            menuPlacement="auto"
                        />
                    </Form.Group>
                ) : isReview ? (
                    <>
                        <DateRangePicker
                            key={rangeKey}
                            align="left"
                            placeholder="Todas las fechas"
                            initialActive={rangeFiltered}
                            initialFrom={reviewRange.from || todayDate}
                            initialTo={reviewRange.to || todayDate}
                            onChange={(range) => {
                                setReviewRange(range);
                                setPage(1);
                            }}
                        />
                        <Form.Group className="cxc-filter cxc-filter-review-state">
                            <Select
                                inputId="cxc-review-state"
                                aria-label="Estado del abono"
                                options={reviewStates}
                                value={reviewStates.find((option) => option.value === reviewState)}
                                onChange={(option) => setReviewState(option?.value ?? 'pending')}
                                isSearchable={false}
                                styles={darkSelectStyles}
                                classNamePrefix="search-select"
                                menuPortalTarget={document.body}
                                menuPlacement="auto"
                            />
                        </Form.Group>
                    </>
                ) : (
                    <>
                        <Form.Group className="cxc-filter cxc-route-filter">
                            <RouteFilter
                                enabled={can('clients.read')}
                                inputId="cxc-route"
                                value={ruta ? { value: ruta, label: ruta } : null}
                                onChange={changeFilter(setRuta, '')}
                            />
                        </Form.Group>
                        <Form.Group className="cxc-filter">
                            <Select
                                inputId={isHistory ? 'cxc-state' : 'cxc-due'}
                                aria-label={isHistory ? 'Estado' : 'Vencimiento'}
                                options={isHistory ? stateOptions : dueOptions}
                                value={
                                    isHistory
                                        ? stateOptions.find((option) => option.value === state)
                                        : dueOptions.find((option) => option.value === due)
                                }
                                onChange={changeFilter(isHistory ? setState : setDue, 'all')}
                                isSearchable={false}
                                styles={darkSelectStyles}
                                classNamePrefix="search-select"
                                menuPortalTarget={document.body}
                                menuPlacement="auto"
                            />
                        </Form.Group>
                    </>
                )}
                {hasFilters && (
                    <Button
                        variant="link"
                        className="cxc-reset-filters"
                        onClick={() => {
                            if (isConciliation) {
                                setConciliationFilter('decision');
                                setConciliationPage(1);
                            } else if (isReview) {
                                setReviewState('pending');
                                setReviewRange({ from: '', to: '' });
                                setRangeKey((value) => value + 1);
                            } else {
                                setRuta('');
                                setDue('all');
                                setState('all');
                            }
                            setPage(1);
                            if (!isReview && !isConciliation) document.getElementById('cxc-route')?.focus();
                        }}
                    >
                        Restablecer filtros
                    </Button>
                )}
            </div>
            <div className="report-tabs">
                <div className="report-tab-nav" role="tablist" aria-label="Vistas de cuentas por cobrar">
                    {views.map(([key, label, panel]) => (
                        <button
                            key={key}
                            type="button"
                            role="tab"
                            id={`cxc-view-${key}`}
                            aria-selected={view === key}
                            aria-controls={panel}
                            tabIndex={view === key ? 0 : -1}
                            className={`report-tab-button${view === key ? ' active' : ''}`}
                            onClick={() => changeView(key)}
                            onKeyDown={(event) => {
                                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                                event.preventDefault();
                                const index = views.findIndex(([item]) => item === view);
                                const next =
                                    event.key === 'Home'
                                        ? 0
                                        : event.key === 'End'
                                          ? views.length - 1
                                          : event.key === 'ArrowRight'
                                            ? (index + 1) % views.length
                                            : (index - 1 + views.length) % views.length;
                                changeView(views[next][0]);
                                document.getElementById(`cxc-view-${views[next][0]}`)?.focus();
                            }}
                        >
                            {label}
                            {key === 'payments' && pendingCount > 0 && (
                                <span className="cxc-tab-count">
                                    {pendingCount}
                                    <span className="visually-hidden"> pendientes</span>
                                </span>
                            )}
                        </button>
                    ))}
                </div>
                {isConciliation ? (
                    <Conciliation
                        filter={conciliationFilter}
                        page={conciliationPage}
                        onPage={setConciliationPage}
                        onFilter={(value) => {
                            setConciliationFilter(value);
                            setConciliationPage(1);
                        }}
                    />
                ) : isReview ? (
                    <PaymentReview
                        from={reviewRange.from}
                        to={reviewRange.to}
                        state={reviewState}
                        onChanged={() => Promise.all([mutate(), refreshReview()])}
                        onCorrect={openCorrection}
                    />
                ) : (
                    <div
                        className="report-tab-content"
                        id="cxc-portfolio-panel"
                        role="tabpanel"
                        aria-labelledby={`cxc-view-${view}`}
                    >
                        <Table
                            key={view}
                            data={error ? [] : data?.data || []}
                            columns={columns}
                            loading={!error && (!data || isValidating)}
                            onRowClick={openAccount}
                            maxHeight={520}
                            search={{
                                enabled: true,
                                placeholder: 'Buscar por nombre, identificación o RIF…',
                                ariaLabel: 'Buscar cliente',
                                initialValue: search,
                                onSearch: handleSearch,
                            }}
                            emptyMessage={
                                error
                                    ? 'No se pudo consultar la cartera'
                                    : !search && !hasFilters
                                      ? isHistory
                                          ? 'No hay clientes con historial de deuda en esta cartera'
                                          : 'No hay clientes con deuda en esta cartera'
                                      : 'No hay clientes para estos filtros'
                            }
                            emptySubtitle={
                                error
                                    ? 'Reintenta la consulta para ver los saldos.'
                                    : isHistory
                                      ? 'Solo se incluyen clientes con documentos por cobrar registrados. Prueba otra búsqueda o restablece los filtros.'
                                      : 'Solo se muestran clientes con deuda. Prueba otra búsqueda o restablece los filtros.'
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
                            print={{
                                enabled: canExport && Boolean(data) && !error,
                                onGlobalPrint: handlePrint,
                                currencyConversion: true,
                                baseCurrency: 'USD',
                                columns: columns.filter((column) => column.id !== 'actions'),
                                storageKey: isHistory ? 'cuentas-por-cobrar-historial' : 'cuentas-por-cobrar',
                                defaultOrientation: 'landscape',
                            }}
                            pagination={{
                                enabled: true,
                                page,
                                totalPages: Math.ceil((data?.total || 0) / 20),
                                totalRows: data?.total || 0,
                                pageSize: 20,
                                onPageChange: setPage,
                            }}
                        />
                    </div>
                )}
            </div>
            {payment && (
                <PaymentDrawer
                    client={payment.client}
                    correction={payment.correction}
                    onClose={() => {
                        setPayment(null);
                        setTimeout(() => {
                            const trigger = paymentOrigin.current
                                ? document.getElementById(paymentOrigin.current)
                                : paymentTrigger.current;
                            (trigger || pageElement.current?.querySelector('.table-search-input'))?.focus();
                        }, 0);
                    }}
                    onChanged={() => Promise.all([mutate(), refreshReview()])}
                />
            )}
            {selected && (
                <ClientModal
                    key={selected.id}
                    client={selected}
                    initialDocuments={isHistory ? 'all' : 'pending'}
                    onClose={() => {
                        const id = selected.id;
                        setSelected(null);
                        setTimeout(() => {
                            const trigger = document.getElementById(`cxc-client-${encodeURIComponent(id)}`);
                            (trigger || pageElement.current?.querySelector('.table-search-input'))?.focus();
                        }, 0);
                    }}
                    onChanged={() => mutate()}
                />
            )}
        </section>
    );
}
