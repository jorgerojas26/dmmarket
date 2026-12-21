import { fetchExpense } from 'api/expenses';
import { useExpensesAccess } from 'components/Expenses/access';
import ExpenseDrawer from 'components/Expenses/ExpenseDrawer';
import { amountLabel, currentMonth, dateLabel, isScheduled, suggestedDate } from 'components/Expenses/format';
import MonthStepper from 'components/Expenses/MonthStepper';
import RecurrenceDrawer from 'components/Expenses/RecurrenceDrawer';
import Table from 'components/Table';
import { useExpenseChecklist, useExpenseRecurrences, useRefreshExpenses } from 'hooks/useExpenses';
import { useMemo, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Spinner from 'react-bootstrap/Spinner';

const baseAmount = (lineas = []) => lineas.reduce((sum, line) => sum + Number(line.montoBase), 0);

const columns = [
    {
        Header: 'Nombre',
        accessor: 'nombre',
    },
    {
        Header: 'Proveedor',
        id: 'proveedor',
        accessor: (row) => row.proveedor?.nombre || '',
        Cell: ({ value }) => value || <span className="exp-muted">—</span>,
    },
    {
        Header: 'Categorías',
        id: 'categorias',
        disableSortBy: true,
        Cell: ({ row }) => {
            const names = row.original.lineas.map((line) => line.categoria);
            return (
                <span title={names.join(', ')}>
                    {names[0]}
                    {names.length > 1 && <span className="exp-muted"> +{names.length - 1}</span>}
                </span>
            );
        },
    },
    {
        Header: 'Monto base',
        id: 'montoBase',
        accessor: (row) => baseAmount(row.lineas),
        Cell: ({ row }) => (
            <span className="exp-numeric">{amountLabel(baseAmount(row.original.lineas), row.original.moneda)}</span>
        ),
    },
    {
        Header: 'Día',
        accessor: 'diaDelMes',
        Cell: ({ value }) => <span className="exp-numeric">{value}</span>,
    },
    {
        Header: 'Vigencia',
        id: 'vigencia',
        accessor: (row) => row.desde,
        Cell: ({ row }) =>
            row.original.hasta
                ? `${dateLabel(row.original.desde)} — ${dateLabel(row.original.hasta)}`
                : `Desde ${dateLabel(row.original.desde)}`,
    },
    {
        Header: 'Estado',
        id: 'activa',
        accessor: (row) => (row.activa ? 1 : 0),
        Cell: ({ row }) => (
            <span className={`exp-badge${row.original.activa ? ' exp-badge-done' : ''}`}>
                {row.original.activa ? 'Activa' : 'Pausada'}
            </span>
        ),
    },
];

export default function RecurringView() {
    const { canList, canManageExpenses, canManageRecurring } = useExpensesAccess();
    const [mes, setMes] = useState(currentMonth());
    const [drawer, setDrawer] = useState(null);
    const [opening, setOpening] = useState(null);
    const [openError, setOpenError] = useState('');
    const refresh = useRefreshExpenses();
    const { data: checklist, error: checklistError, mutate: reloadChecklist } = useExpenseChecklist(mes);
    const { data: recurrences, error: recurrencesError, mutate: reloadRecurrences } = useExpenseRecurrences();

    const openRegister = (item) =>
        setDrawer({
            kind: 'expense',
            key: `recurrence-${item.id}-${mes}`,
            expense: null,
            recurrence: item,
            recurrenceDate: suggestedDate(item.diaDelMes, mes),
        });
    const openTemplate = (template) =>
        setDrawer({ kind: 'recurrence', key: `template-${template?.id || 'new'}-${Date.now()}`, template });
    const openExpense = (expense) =>
        setDrawer({ kind: 'expense', key: `expense-${expense.id}-${Date.now()}`, expense });

    const viewExpense = async (id) => {
        if (opening) return;
        setOpening(id);
        setOpenError('');
        try {
            openExpense(await fetchExpense(id));
        } catch (failure) {
            setOpenError(failure.message);
        } finally {
            setOpening(null);
        }
    };

    const items = checklist?.items || [];
    const templates = useMemo(() => (recurrences?.data || []).map((row) => ({ ...row, key: row.id })), [recurrences]);

    return (
        <section className="d-flex flex-column gap-3 exp-view">
            <header className="clients-content-wrapper report-page-header">
                <h4 className="m-0 text-light">Recurrentes</h4>
                <div className="report-page-filters">
                    {canManageRecurring && <Button onClick={() => openTemplate(null)}>Nueva recurrente</Button>}
                </div>
            </header>
            {openError && (
                <Alert variant="danger" role="alert">
                    {openError}
                </Alert>
            )}
            <div className="dashboard-panel clients-content-wrapper exp-checklist">
                <div className="dashboard-panel-header exp-checklist-header">
                    <h3>Gastos recurrentes del mes</h3>
                    <MonthStepper mes={mes} onChange={setMes} />
                </div>
                <div className="exp-checklist-body">
                    {checklistError && (
                        <Alert variant="danger" role="alert">
                            {checklistError.message}
                            <Button variant="link" onClick={() => reloadChecklist()}>
                                Reintentar
                            </Button>
                        </Alert>
                    )}
                    {!checklist && !checklistError && (
                        <div className="exp-loading" role="status">
                            <Spinner animation="border" size="sm" /> Cargando recurrentes…
                        </div>
                    )}
                    {checklist && items.length === 0 && (
                        <p className="exp-empty">
                            No hay gastos recurrentes activos para este mes. Crea una plantilla para el alquiler, la
                            nómina o internet y regístrala cada mes en un clic.
                        </p>
                    )}
                    {checklist && items.length > 0 && (
                        <ul className="exp-checklist-list">
                            {items.map((item) => {
                                const scheduled = isScheduled(item.diaDelMes, mes);
                                const categories = item.lineas.map((line) => line.categoria).join(', ');
                                const details = [item.proveedor?.nombre, categories].filter(Boolean).join(' · ');
                                return (
                                    <li key={item.id} className="exp-checklist-item">
                                        <div className="exp-checklist-info">
                                            <strong>{item.nombre}</strong>
                                            <span className="exp-muted">{details || '—'}</span>
                                        </div>
                                        <span className="exp-checklist-amount">
                                            {amountLabel(baseAmount(item.lineas), item.moneda)}
                                        </span>
                                        <div className="exp-checklist-status">
                                            {item.gastoId ? (
                                                <>
                                                    <span className="exp-badge exp-badge-done">Registrado</span>
                                                    {canList && (
                                                        <Button
                                                            size="sm"
                                                            variant="outline-secondary"
                                                            disabled={opening === item.gastoId}
                                                            onClick={() => viewExpense(item.gastoId)}
                                                        >
                                                            {opening === item.gastoId ? 'Abriendo…' : 'Ver gasto'}
                                                        </Button>
                                                    )}
                                                </>
                                            ) : scheduled ? (
                                                <span
                                                    className="exp-badge"
                                                    title={`Disponible el ${dateLabel(
                                                        suggestedDate(item.diaDelMes, mes),
                                                    )}`}
                                                >
                                                    Programado · día {item.diaDelMes}
                                                </span>
                                            ) : (
                                                <>
                                                    <span className="exp-badge exp-badge-pending">Pendiente</span>
                                                    {canManageRecurring && canManageExpenses && (
                                                        <Button
                                                            size="sm"
                                                            variant="primary"
                                                            onClick={() => openRegister(item)}
                                                        >
                                                            Registrar
                                                        </Button>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
            </div>
            {recurrencesError && (
                <Alert variant="danger" role="alert">
                    {recurrencesError.message}
                    <Button variant="link" onClick={() => reloadRecurrences()}>
                        Reintentar
                    </Button>
                </Alert>
            )}
            <div className="report-tab-content exp-table-panel clients-content-wrapper">
                <Table
                    data={templates}
                    columns={columns}
                    loading={!recurrences && !recurrencesError}
                    onRowClick={openTemplate}
                    maxHeight={380}
                    sorting={{ enabled: true }}
                    emptyMessage="Todavía no hay gastos recurrentes"
                    emptySubtitle="Crea una plantilla para el alquiler, la nómina o internet y regístrala cada mes en un clic."
                />
            </div>
            {drawer?.kind === 'expense' && (
                <ExpenseDrawer
                    key={drawer.key}
                    expense={drawer.expense}
                    recurrence={drawer.recurrence}
                    recurrenceDate={drawer.recurrenceDate}
                    onClose={() => setDrawer(null)}
                    onDuplicate={(expense) =>
                        setDrawer({
                            kind: 'expense',
                            key: `dup-${expense.id}-${Date.now()}`,
                            expense: {
                                ...expense,
                                id: null,
                                recurrencia: null,
                                estado: 'vigente',
                                motivoAnulacion: null,
                            },
                        })
                    }
                    onSaved={(saved, { keepOpen }) => {
                        reloadChecklist();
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
                        reloadRecurrences();
                        reloadChecklist();
                        refresh();
                        setDrawer(null);
                    }}
                />
            )}
        </section>
    );
}
