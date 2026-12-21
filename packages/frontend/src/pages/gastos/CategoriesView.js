import { useExpensesAccess } from 'components/Expenses/access';
import CategoryModal from 'components/Expenses/CategoryModal';
import { behaviorLabel, behaviorTone, groupNames } from 'components/Expenses/format';
import Table from 'components/Table';
import { useExpenseCategories } from 'hooks/useExpenses';
import { useMemo, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';

export default function CategoriesView() {
    const { canManageCategories } = useExpensesAccess();
    const { data: catalog, error, mutate } = useExpenseCategories();
    const [modal, setModal] = useState(null);
    const labels = useMemo(() => groupNames(catalog?.grupos || []), [catalog]);
    const rows = useMemo(
        () =>
            (catalog?.data || []).map((row) => ({
                ...row,
                grupoNombre: labels[row.grupo] || row.grupo,
            })),
        [catalog, labels],
    );
    const columns = useMemo(
        () => [
            { Header: 'Categoría', accessor: 'nombre' },
            { Header: 'Grupo', accessor: 'grupoNombre' },
            {
                Header: 'Comportamiento',
                accessor: 'comportamiento',
                Cell: ({ value }) => (
                    <span className={`exp-badge exp-badge-${behaviorTone(value)}`}>{behaviorLabel(value)}</span>
                ),
            },
            {
                Header: 'Estado',
                id: 'estado',
                accessor: (row) => (row.activa ? 1 : 0),
                Cell: ({ row }) => (
                    <span className={`exp-badge${row.original.activa ? ' exp-badge-done' : ''}`}>
                        {row.original.activa ? 'Activa' : 'Inactiva'}
                    </span>
                ),
            },
        ],
        [],
    );

    return (
        <section className="d-flex flex-column gap-3 exp-view">
            <header className="clients-content-wrapper report-page-header">
                <h4 className="m-0 text-light">Categorías</h4>
                <div className="report-page-filters">
                    {canManageCategories && (
                        <Button onClick={() => setModal({ category: null })}>Nueva categoría</Button>
                    )}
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
            <div className="report-tab-content exp-table-panel clients-content-wrapper">
                <Table
                    data={error ? [] : rows}
                    columns={columns}
                    loading={!catalog && !error}
                    onRowClick={canManageCategories ? (row) => setModal({ category: row }) : undefined}
                    maxHeight={560}
                    sorting={{ enabled: true }}
                    emptyMessage="Sin categorías"
                    emptySubtitle="Crea una categoría para clasificar los gastos."
                />
            </div>
            {modal && catalog && (
                <CategoryModal
                    category={modal.category}
                    catalog={catalog}
                    onClose={() => setModal(null)}
                    onSaved={() => {
                        mutate();
                        setModal(null);
                    }}
                />
            )}
        </section>
    );
}
