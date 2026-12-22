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

const baseAmount = (lineas = []) => lineas.reduce((sum, line) => sum + Number(line.montoBase), 0);

export default function RecurringView() {
    const { canList, canManageExpenses, canManageRecurring } = useExpensesAccess();
    const [mes, setMes] = useState(currentMonth());
    const [drawer, setDrawer] = useState(null);
    const [opening, setOpening] = useState(null);
    const [openError, setOpenError] = useState('');
    const refresh = useRefreshExpenses();
    const { data: checklist, error: checklistError, mutate: reloadChecklist } = useExpenseChecklist(mes);
    const { data: recurrences, error: recurrencesError, mutate: reloadRecurrences } = useExpenseRecurrences();

    const templates = useMemo(() => (recurrences?.data || []).map((row) => ({ ...row, key: row.id })), [recurrences]);
    const checklistById = useMemo(() => new Map((checklist?.items || []).map((item) => [item.id, item])), [checklist]);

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

    const monthState = (template) => {
        if (!template.activa) return <span className="exp-badge">Pausada</span>;
        if (!checklist && !checklistError) return <span className="exp-muted">…</span>;
        const item = checklistById.get(template.id);
        if (!item) return <span className="exp-muted">—</span>;
        if (item.gastoId) {
            return (
                <span className="exp-status-actions">
                    <span className="exp-badge exp-badge-done">Registrado</span>
                    {canList && (
                        <Button
                            type="button"
                            size="sm"
                            variant="outline-secondary"
                            disabled={opening === item.gastoId}
                            onClick={(event) => {
                                event.stopPropagation();
                                viewExpense(item.gastoId);
                            }}
                        >
                            {opening === item.gastoId ? 'Abriendo…' : 'Ver gasto'}
                        </Button>
                    )}
                </span>
            );
        }
        if (isScheduled(item.diaDelMes, mes)) {
            return (
                <span className="exp-badge" title={`Disponible el ${dateLabel(suggestedDate(item.diaDelMes, mes))}`}>
                    Programado · día {item.diaDelMes}
                </span>
            );
        }
        return (
            <span className="exp-status-actions">
                <span className="exp-badge exp-badge-pending">Pendiente</span>
                {canManageRecurring && canManageExpenses && (
                    <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        onClick={(event) => {
                            event.stopPropagation();
                            openRegister(item);
                        }}
                    >
                        Registrar
                    </Button>
                )}
            </span>
        );
    };

    const columns = [
        { Header: 'Nombre', accessor: 'nombre' },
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
            Header: 'Estado del mes',
            id: 'estadoMes',
            disableSortBy: true,
            Cell: ({ row }) => monthState(row.original),
        },
    ];

    return (
        <section className="d-flex flex-column gap-3 exp-view">
            <header className="clients-content-wrapper report-page-header">
                <h4 className="m-0 text-light">Recurrentes</h4>
                <div className="report-page-filters">
                    <MonthStepper mes={mes} onChange={setMes} />
                    {canManageRecurring && <Button onClick={() => openTemplate(null)}>Nueva recurrente</Button>}
                </div>
            </header>
            {openError && (
                <Alert variant="danger" role="alert">
                    {openError}
                </Alert>
            )}
            {checklistError && (
                <Alert variant="danger" role="alert">
                    {checklistError.message}
                    <Button variant="link" onClick={() => reloadChecklist()}>
                        Reintentar
                    </Button>
                </Alert>
            )}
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
                    maxHeight={560}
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
