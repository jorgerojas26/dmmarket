import { updateExpenseRecurrence } from 'api/expenses';
import Modal from 'components/Modal';
import Table from 'components/Table';
import { useExpenseRecurrences, useRefreshExpenses } from 'hooks/useExpenses';
import { useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import { amountLabel, dateLabel } from './format';

const baseAmount = (lineas = []) => lineas.reduce((sum, line) => sum + Number(line.montoBase), 0);

export default function RecurringManagerModal({ canManage, onClose, onEdit }) {
    const { data, error, mutate } = useExpenseRecurrences();
    const refresh = useRefreshExpenses();
    const [busyId, setBusyId] = useState(null);
    const [actionError, setActionError] = useState('');

    const templates = (data?.data || []).map((row) => ({ ...row, key: row.id }));

    const toggle = async (template) => {
        if (busyId !== null) return;
        setBusyId(template.id);
        setActionError('');
        try {
            await updateExpenseRecurrence(template.id, {
                nombre: template.nombre,
                idProveedor: template.proveedor?.id ?? null,
                descripcion: template.descripcion || null,
                moneda: template.moneda,
                diaDelMes: template.diaDelMes,
                desde: template.desde,
                hasta: template.hasta || null,
                activa: !template.activa,
                lineas: template.lineas.map((line) => ({ idCategoria: line.idCategoria, montoBase: line.montoBase })),
            });
            await mutate();
            refresh();
        } catch (failure) {
            setActionError(failure.message);
        } finally {
            setBusyId(null);
        }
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
            Header: 'Estado',
            id: 'estado',
            accessor: (row) => (row.activa ? 1 : 0),
            Cell: ({ row }) => (
                <span className={`exp-badge${row.original.activa ? ' exp-badge-done' : ''}`}>
                    {row.original.activa ? 'Activa' : 'Pausada'}
                </span>
            ),
        },
        ...(canManage
            ? [
                  {
                      Header: 'Acciones',
                      id: 'acciones',
                      disableSortBy: true,
                      Cell: ({ row }) => (
                          <span className="exp-status-actions">
                              <Button
                                  type="button"
                                  size="sm"
                                  variant="outline-secondary"
                                  disabled={busyId !== null}
                                  onClick={() => onEdit(row.original)}
                              >
                                  Editar
                              </Button>
                              <Button
                                  type="button"
                                  size="sm"
                                  variant="outline-secondary"
                                  disabled={busyId !== null}
                                  onClick={() => toggle(row.original)}
                              >
                                  {busyId === row.original.id
                                      ? 'Guardando…'
                                      : row.original.activa
                                        ? 'Pausar'
                                        : 'Reactivar'}
                              </Button>
                          </span>
                      ),
                  },
              ]
            : []),
    ];

    return (
        <Modal
            show
            onHide={busyId !== null ? undefined : onClose}
            centered
            size="lg"
            className="exp-modal exp-manager-modal"
            aria-labelledby="exp-manager-title"
        >
            <Modal.Header closeButton={busyId === null} closeLabel="Cerrar recurrentes">
                <Modal.Title id="exp-manager-title">Gastos recurrentes</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                {actionError && (
                    <Alert variant="danger" role="alert">
                        {actionError}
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
                <Table
                    data={error ? [] : templates}
                    columns={columns}
                    loading={!data && !error}
                    maxHeight={340}
                    sorting={{ enabled: true }}
                    emptyMessage="No hay gastos recurrentes"
                    emptySubtitle="Crea uno marcando «Se repite cada mes» al registrar un gasto."
                />
            </Modal.Body>
            <Modal.Footer>
                <Button variant="outline-secondary" disabled={busyId !== null} onClick={onClose}>
                    Cerrar
                </Button>
            </Modal.Footer>
        </Modal>
    );
}
